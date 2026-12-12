//! Worker transport. All fields have fixed widths and LE order, never Rust's native ABI.
//! A transfer owns a copy of the input. GPU-owned buffers are never detached.
use std::collections::{BTreeMap, VecDeque};

pub const VERSION: u16 = 1;
pub const HEADER_LEN: usize = 36;
pub const MAX_PAYLOAD: usize = 64 * 1024 * 1024;
const MAGIC: [u8; 4] = *b"NGJB";
pub const BATCH_LOD: u16 = 1;
pub const LOD_UNCHANGED: u32 = 1;
pub const LOD_REJECTED: u32 = 2;
pub const LOD_TOLERANCE: f64 = 0.013;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Error {
    InvalidHeader,
    UnsupportedVersion,
    InvalidLength,
    Busy,
    Obsolete,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub struct Key {
    pub kind: u16,
    pub object: u32,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Ticket {
    pub key: Key,
    pub id: u32,
    pub generation: u32,
    pub request: u32,
    pub revision: u32,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Packet<'a> {
    pub ticket: Ticket,
    pub status: u32,
    pub payload: &'a [u8],
}

impl Packet<'_> {
    /// Fixed header for transports where the payload is written in place.
    pub fn header(ticket: Ticket, status: u32, len: usize) -> Result<[u8; HEADER_LEN], Error> {
        if len > MAX_PAYLOAD {
            return Err(Error::InvalidLength);
        }
        let mut head = [0; HEADER_LEN];
        head[..4].copy_from_slice(&MAGIC);
        head[4..6].copy_from_slice(&VERSION.to_le_bytes());
        head[6..8].copy_from_slice(&ticket.key.kind.to_le_bytes());
        for (dst, word) in head[8..].as_chunks_mut::<4>().0.iter_mut().zip([
            ticket.id,
            ticket.key.object,
            ticket.generation,
            ticket.request,
            ticket.revision,
            status,
            len as u32,
        ]) {
            *dst = word.to_le_bytes();
        }
        Ok(head)
    }

    pub fn encode_into(&self, dst: &mut Vec<u8>) -> Result<(), Error> {
        if self.payload.len() > MAX_PAYLOAD {
            return Err(Error::InvalidLength);
        }
        dst.clear();
        dst.reserve(HEADER_LEN + self.payload.len());
        dst.extend(Self::header(self.ticket, self.status, self.payload.len())?);
        dst.extend(self.payload);
        Ok(())
    }
}

impl<'a> Packet<'a> {
    pub fn parse(bytes: &'a [u8]) -> Result<Self, Error> {
        if bytes.len() < HEADER_LEN || bytes[0..4] != MAGIC {
            return Err(Error::InvalidHeader);
        }
        if u16::from_le_bytes([bytes[4], bytes[5]]) != VERSION {
            return Err(Error::UnsupportedVersion);
        }
        let word =
            |i: usize| u32::from_le_bytes([bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]);
        let payload = &bytes[HEADER_LEN..];
        if payload.len() > MAX_PAYLOAD || word(32) as usize != payload.len() {
            return Err(Error::InvalidLength);
        }
        Ok(Packet {
            ticket: Ticket {
                key: Key {
                    kind: u16::from_le_bytes([bytes[6], bytes[7]]),
                    object: word(12),
                },
                id: word(8),
                generation: word(16),
                request: word(20),
                revision: word(24),
            },
            status: word(28),
            payload,
        })
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Priority {
    Interactive,
    Idle,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Route {
    Worker,
    LocalSlice,
}

pub struct Job<T> {
    pub ticket: Ticket,
    pub input: T,
    pub route: Route,
}

struct Live {
    ticket: Ticket,
    running: bool,
}

/// Tracks the latest complete input for each task/object pair. Superseded
/// messages may still arrive, but they can never consume the newer ticket.
pub struct Queue<T> {
    current: BTreeMap<Key, Live>,
    foreground: VecDeque<Job<T>>,
    idle: VecDeque<Job<T>>,
    sequence: u32,
    limit: usize,
}

impl<T> Queue<T> {
    pub fn new(limit: usize) -> Self {
        Self {
            current: BTreeMap::new(),
            foreground: VecDeque::new(),
            idle: VecDeque::new(),
            sequence: 0,
            limit,
        }
    }

    pub fn len(&self) -> usize {
        self.current.len()
    }

    pub fn is_empty(&self) -> bool {
        self.current.is_empty()
    }

    pub fn cancel(&mut self, key: Key) {
        if self.current.remove(&key).is_some() {
            self.foreground.retain(|job| job.ticket.key != key);
            self.idle.retain(|job| job.ticket.key != key);
        }
    }

    pub fn submit(
        &mut self,
        key: Key,
        generation: u32,
        request: u32,
        revision: u32,
        priority: Priority,
        input: T,
    ) -> Result<Ticket, Error> {
        if let Some(old) = self.current.get(&key) {
            let t = old.ticket;
            if (generation, request, revision) == (t.generation, t.request, t.revision) {
                if priority == Priority::Interactive {
                    if let Some(index) = self.idle.iter().position(|j| j.ticket == t) {
                        self.foreground.push_back(self.idle.remove(index).unwrap());
                    }
                }
                return Ok(t);
            }
            self.cancel(key);
        } else if self.len() >= self.limit {
            return Err(Error::Busy);
        }
        self.sequence = self.sequence.wrapping_add(1);
        let ticket = Ticket {
            key,
            id: self.sequence,
            generation,
            request,
            revision,
        };
        self.current.insert(
            key,
            Live {
                ticket,
                running: false,
            },
        );
        let queue = match priority {
            Priority::Interactive => &mut self.foreground,
            Priority::Idle => &mut self.idle,
        };
        queue.push_back(Job {
            ticket,
            input,
            route: Route::Worker,
        });
        Ok(ticket)
    }

    pub fn take(&mut self, allow_idle: bool, workers_available: bool) -> Option<Job<T>> {
        let mut job = if let Some(job) = self.foreground.pop_front() {
            job
        } else if allow_idle {
            self.idle.pop_front()?
        } else {
            return None;
        };
        self.current.get_mut(&job.ticket.key)?.running = true;
        if !workers_available {
            job.route = Route::LocalSlice;
        }
        Some(job)
    }

    pub fn accepts(&self, ticket: Ticket) -> bool {
        self.current
            .get(&ticket.key)
            .is_some_and(|live| live.ticket == ticket && live.running)
    }

    /// On worker failure retry with the same Rust kernel on the main thread.
    /// Yielded local continuations go to the back, not ahead of user input.
    pub fn requeue_local(&mut self, mut job: Job<T>, priority: Priority) -> Result<(), Error> {
        if !self.accepts(job.ticket) {
            return Err(Error::Obsolete);
        }
        self.current.get_mut(&job.ticket.key).unwrap().running = false;
        job.route = Route::LocalSlice;
        match priority {
            Priority::Interactive => self.foreground.push_back(job),
            Priority::Idle => self.idle.push_back(job),
        }
        Ok(())
    }

    pub fn finish(&mut self, ticket: Ticket) -> Result<(), Error> {
        if !self.accepts(ticket) {
            return Err(Error::Obsolete);
        }
        self.current.remove(&ticket.key);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const KEY: Key = Key { kind: 1, object: 9 };

    #[test]
    fn binary_abi_checks_version_and_bounds() {
        let mut buf = vec![0xff; 300];
        let p = Packet {
            ticket: Ticket {
                key: KEY,
                id: 42,
                generation: 12,
                request: 9,
                revision: 23,
            },
            status: 0,
            payload: b"geometry",
        };
        p.encode_into(&mut buf).unwrap();
        assert_eq!(Packet::parse(&buf), Ok(p));
        for i in 0..buf.len() {
            assert!(Packet::parse(&buf[..i]).is_err());
        }
        buf[4] = 0;
        assert_eq!(Packet::parse(&buf), Err(Error::UnsupportedVersion));
        buf[4] = VERSION as u8;
        buf[32..36].fill(255);
        assert_eq!(Packet::parse(&buf), Err(Error::InvalidLength));
    }

    #[test]
    fn promotion_cancellation_and_retry() {
        let mut q = Queue::new(1);
        let old = q.submit(KEY, 2, 1, 1, Priority::Idle, 10).unwrap();
        assert!(q.take(false, true).is_none());
        assert_eq!(q.submit(KEY, 2, 1, 1, Priority::Interactive, 99), Ok(old));
        let task = q.take(false, true).unwrap();
        assert_eq!(task.input, 10);
        let new = q.submit(KEY, 3, 1, 1, Priority::Interactive, 20).unwrap();
        assert_eq!(q.requeue_local(task, Priority::Idle), Err(Error::Obsolete));
        assert_eq!(q.finish(old), Err(Error::Obsolete));
        let task = q.take(false, true).unwrap();
        q.requeue_local(task, Priority::Interactive).unwrap();
        assert_eq!(q.take(false, true).unwrap().route, Route::LocalSlice);
        q.finish(new).unwrap();
        assert_eq!(q.finish(new), Err(Error::Obsolete));
        q.submit(KEY, 4, 2, 1, Priority::Interactive, 20).unwrap();
        assert_eq!(q.take(false, false).unwrap().route, Route::LocalSlice);
        q.cancel(KEY);
        assert!(q.is_empty());
    }
}
