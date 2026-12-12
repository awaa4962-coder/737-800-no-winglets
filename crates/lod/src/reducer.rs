//! Counterpart of dist/workers/batch-lod.js. Positions remain f32 on the
//! wire. All geometric decisions use f64, in the same order as JS numbers.

const PITCH: f64 = 0.31;
const PITCH2: f64 = PITCH * PITCH;
const TOLERANCE: f64 = 0.013;
const NONE: u32 = u32::MAX;
const REPEATED: u32 = 1 << 31;

pub struct Mesh<'a> {
    pub positions: &'a [u32],
    pub normal: &'a [u32],
    pub uv: &'a [u32],
    pub color: &'a [u32],
    pub color_size: usize,
    pub indices: &'a [u32],
}

pub struct Output {
    pub error: f64,
    pub indices: Vec<u32>,
    pub bounds: Vec<u32>,
    pub ranges: Vec<u32>,
}

fn number(bits: u32) -> f64 {
    f32::from_bits(bits) as f64
}

#[derive(Clone, Copy)]
struct Point(f64, f64, f64);
impl Point {
    fn at(data: &[u32], v: u32) -> Self {
        let i = v as usize * 3;
        Self(number(data[i]), number(data[i + 1]), number(data[i + 2]))
    }
    fn sub(self, other: Self) -> Self {
        Self(self.0 - other.0, self.1 - other.1, self.2 - other.2)
    }
    fn dot(self, b: Self) -> f64 {
        self.0 * b.0 + self.1 * b.1 + self.2 * b.2
    }
    fn cross(self, b: Self) -> Self {
        Self(
            self.1 * b.2 - self.2 * b.1,
            self.2 * b.0 - self.0 * b.2,
            self.0 * b.1 - self.1 * b.0,
        )
    }
    fn unit(self) -> Self {
        // Scaled, compensated three-argument hypot avoids loss from large
        // aspect ratios between the rim edge and the opposite vertex.
        let scale = self.0.abs().max(self.1.abs()).max(self.2.abs());
        if scale == 0. {
            return self;
        }
        let (x, y, z) = (self.0 / scale, self.1 / scale, self.2 / scale);
        let sum = x * x + y * y;
        let residual = (x * x - sum) + y * y;
        let len = (sum + (z * z + residual)).sqrt() * scale;
        Self(self.0 / len, self.1 / len, self.2 / len)
    }
    fn cell(self) -> u64 {
        let k = (self.0 / PITCH).floor()
            + 32768. * (self.1 / PITCH).floor()
            + 1073741824. * (self.2 / PITCH).floor();
        if k == 0. {
            0
        } else {
            k.to_bits()
        }
    }
}

// Open-addressed index table. Values refer back to the original arrays, so
// collisions never alias keys. No allocator calls per edge or per cell.
#[derive(Default)]
struct Table(Vec<u32>);
impl Table {
    fn reset(&mut self, max_items: usize) {
        self.0.clear();
        self.0
            .resize((max_items + max_items / 2 + 1).next_power_of_two(), NONE);
    }
    fn find(&self, mut hash: u32, matches: impl Fn(u32) -> bool) -> usize {
        hash ^= hash >> 16;
        hash = hash.wrapping_mul(0x7feb352d);
        hash ^= hash >> 15;
        hash = hash.wrapping_mul(0x846ca68b);
        let mask = self.0.len() - 1;
        let mut i = (hash ^ (hash >> 16)) as usize & mask;
        while self.0[i] != NONE && !matches(self.0[i]) {
            i = (i + 1) & mask;
        }
        i
    }
}

fn root(parents: &mut [u32], mut i: u32) -> u32 {
    while parents[i as usize] != i {
        let next = parents[parents[i as usize] as usize];
        parents[i as usize] = next;
        i = next;
    }
    i
}

struct Rim {
    inward: Point,
    next: [u32; 2],
}
struct Surface {
    parent: Vec<u32>,
    heads: Vec<u32>,
    edges: Vec<Rim>,
}
impl Surface {
    fn new(mesh: &Mesh, n: usize) -> Self {
        let src = mesh.indices;
        let mut parent = (0..n as u32).collect::<Vec<_>>();
        let mut edges = Table::default();
        edges.reset(src.len());
        // Each directed edge is represented by its first offset in a triangle.
        let advance = |i: usize| if i % 3 == 2 { i - 2 } else { i + 1 };
        for i in (0..src.len()).step_by(3) {
            let h = root(&mut parent, src[i]);
            for &v in &src[i + 1..i + 3] {
                let r = root(&mut parent, v);
                parent[r as usize] = h;
            }
            for k in i..i + 3 {
                let a = src[k];
                let b = src[advance(k)];
                let key = a.min(b).wrapping_mul(0x9e3779b1) ^ a.max(b);
                let j = edges.find(key, |word| {
                    let off = (word & !REPEATED) as usize;
                    let (x, y) = (src[off], src[advance(off)]);
                    (x == a && y == b) || (x == b && y == a)
                });
                let found = &mut edges.0[j];
                *found = if *found == NONE {
                    k as u32
                } else {
                    *found | REPEATED
                };
            }
        }
        for i in 0..n {
            let r = root(&mut parent, i as u32);
            parent[i] = r;
        }
        let mut out = Self {
            parent,
            heads: vec![NONE; n],
            edges: Vec::new(),
        };
        for entry in edges.0 {
            if entry & REPEATED != 0 {
                continue;
            }
            let i = entry as usize;
            let (a, j, k) = (src[i], src[advance(i)], src[advance(advance(i))]);
            let start = mesh.pos(a);
            let e = mesh.pos(j).sub(start);
            let s = mesh.pos(k).sub(start);
            let d2 = e.dot(e);
            let along = e.dot(s) / if d2 == 0. { 1. } else { d2 };
            let inward = s.sub(Point(e.0 * along, e.1 * along, e.2 * along)).unit();
            let id = 2 * out.edges.len() as u32;
            let first = std::mem::replace(&mut out.heads[a as usize], id);
            let second = std::mem::replace(&mut out.heads[j as usize], id + 1);
            out.edges.push(Rim {
                inward,
                next: [first, second],
            });
        }
        out
    }
    fn boundary(&self, i: u32) -> bool {
        self.heads[i as usize] != NONE
    }
    fn edge_error(&self, i: u32, delta: Point) -> f64 {
        let mut h = self.heads[i as usize];
        let mut loss: f64 = 0.;
        while h != NONE {
            let e = &self.edges[(h >> 1) as usize];
            loss = loss.max(e.inward.dot(delta).abs());
            h = e.next[(h & 1) as usize];
        }
        loss
    }
}

// Boundary duplicates on distinct UV charts are one physical seam. Group IDs
// are assigned on the second encounter, just as in the JS insertion order.
struct Seams {
    group: Vec<u32>,
    next: Vec<u32>,
    groups: Vec<Group>,
}
struct Group {
    first: u32,
    last: u32,
    count: u32,
}
impl Seams {
    fn new(n: usize) -> Self {
        Self {
            group: vec![NONE; n],
            next: vec![NONE; n],
            groups: Vec::new(),
        }
    }
    fn duplicate(&mut self, first: u32, v: u32) {
        let id = &mut self.group[first as usize];
        if *id == NONE {
            *id = self.groups.len() as u32;
            self.groups.push(Group {
                first,
                last: first,
                count: 1,
            });
        }
        let g = &mut self.groups[*id as usize];
        self.next[g.last as usize] = v;
        g.last = v;
        g.count += 1;
        self.group[v as usize] = *id;
    }
    fn members(&self, first: u32) -> impl Iterator<Item = u32> + '_ {
        let mut v = first;
        std::iter::from_fn(move || {
            if v == NONE {
                return None;
            }
            let current = v;
            v = self.next[v as usize];
            Some(current)
        })
    }
    fn restore(&self, h: u32, remap: &mut [u32]) {
        let group = self.group[h as usize];
        if group == NONE {
            remap[h as usize] = h;
        } else {
            for i in self.members(self.groups[group as usize].first) {
                remap[i as usize] = i;
            }
        }
    }
}

// FIFO chains preserve both tie breaks: first matching chart group and
// last equally close individual anchor.
struct Grid {
    bins: Table,
    cells: Vec<u64>,
    next: Vec<u32>,
}
impl Grid {
    fn bin(&self, v: u32) -> usize {
        let key = self.cells[v as usize];
        self.bins.find((key as u32) ^ (key >> 32) as u32, |i| {
            self.cells[i as usize] == key
        })
    }
    fn add(&mut self, bin: usize, v: u32) {
        let tail = &mut self.bins.0[bin];
        self.next[v as usize] = if *tail == NONE {
            v
        } else {
            std::mem::replace(&mut self.next[*tail as usize], v)
        };
        *tail = v;
    }
    fn anchors(&self, bin: usize) -> impl Iterator<Item = u32> + '_ {
        let tail = self.bins.0[bin];
        let mut current = tail;
        std::iter::from_fn(move || {
            if current == NONE {
                return None;
            }
            let v = self.next[current as usize];
            current = if v == tail { NONE } else { v };
            Some(v)
        })
    }
}

fn hash_number(bits: u32) -> u32 {
    if bits << 1 == 0 {
        0
    } else {
        bits
    }
}

impl Mesh<'_> {
    fn pos(&self, i: u32) -> Point {
        Point::at(self.positions, i)
    }
    fn loss(&self, s: &Surface, v: u32, h: u32, d: Point, d2: f64) -> f64 {
        if s.parent[v as usize] != s.parent[h as usize] || s.boundary(v) != s.boundary(h) {
            return f64::INFINITY;
        }
        if !self.uv.is_empty() {
            let (a, b) = (v as usize * 2, h as usize * 2);
            if (number(self.uv[a]) - number(self.uv[b])).abs() > 0.38
                || (number(self.uv[a + 1]) - number(self.uv[b + 1])).abs() > 0.38
            {
                return f64::INFINITY;
            }
        }
        if self.color_size != 0 {
            let (a, b) = (v as usize * self.color_size, h as usize * self.color_size);
            for i in 0..3 {
                if (number(self.color[a + i]) - number(self.color[b + i])).abs() > 0.03 {
                    return f64::INFINITY;
                }
            }
        }
        if self.normal.is_empty() {
            return d2.sqrt();
        }
        let a = Point::at(self.normal, v);
        let b = Point::at(self.normal, h);
        if a.dot(b) < 0.72 {
            return f64::INFINITY;
        }
        a.dot(d)
            .abs()
            .max(b.dot(d).abs())
            .max(s.edge_error(v, d))
            .max(s.edge_error(h, d))
    }

    pub fn reduce(&self, slots: &[u32], segments: &[u32]) -> Option<Output> {
        let n = self.positions.len() / 3;
        let surface = Surface::new(self, n);
        let mut seams = Seams::new(n);
        let mut grid = Grid {
            bins: Table::default(),
            cells: (0..n as u32).map(|i| self.pos(i).cell()).collect(),
            next: vec![NONE; n],
        };
        let mut picked = Vec::new();
        let mut remap = vec![0; n];
        let mut worst: f64 = 0.;
        for slot in slots.as_chunks::<2>().0 {
            let first_group = seams.groups.len();
            let size = (slot[1] - slot[0]) as usize;
            grid.bins.reset(size);
            for i in slot[0]..slot[1] {
                if !surface.boundary(i) {
                    continue;
                }
                let k = i as usize * 3;
                let p = self.positions;
                let hash = hash_number(p[k])
                    ^ hash_number(p[k + 1]).rotate_left(11)
                    ^ hash_number(p[k + 2]).rotate_left(23);
                let bin = grid.bins.find(hash, |prev| {
                    let j = prev as usize * 3;
                    (0..3).all(|a| hash_number(p[j + a]) == hash_number(p[k + a]))
                });
                let prev = &mut grid.bins.0[bin];
                if *prev == NONE {
                    *prev = i;
                } else {
                    seams.duplicate(*prev, i);
                }
            }
            let groups = &seams.groups[first_group..];
            grid.bins.reset(groups.len());
            for group in groups {
                let bin = grid.bin(group.first);
                let mut matched = false;
                for prior in grid.anchors(bin) {
                    if group.count != seams.groups[seams.group[prior as usize] as usize].count {
                        continue;
                    }
                    let d = self.pos(group.first).sub(self.pos(prior));
                    let d2 = d.dot(d);
                    if d2 > PITCH2 {
                        continue;
                    }
                    picked.clear();
                    let mut error: f64 = 0.;
                    for v in seams.members(group.first) {
                        let (mut best, mut anchor) = (f64::INFINITY, NONE);
                        for h in seams.members(prior) {
                            if picked.contains(&h) {
                                continue;
                            }
                            let loss = self.loss(&surface, v, h, d, d2);
                            if loss < best {
                                best = loss;
                                anchor = h;
                            }
                        }
                        if best > TOLERANCE {
                            break;
                        }
                        picked.push(anchor);
                        error = error.max(best);
                    }
                    if picked.len() == group.count as usize {
                        for (v, &h) in seams.members(group.first).zip(&picked) {
                            remap[v as usize] = h;
                        }
                        worst = worst.max(error);
                        matched = true;
                        break;
                    }
                }
                if !matched {
                    grid.add(bin, group.first);
                    for v in seams.members(group.first) {
                        remap[v as usize] = v;
                    }
                }
            }
            grid.bins.reset(size);
            for v in slot[0]..slot[1] {
                if seams.group[v as usize] != NONE {
                    continue;
                }
                let bin = grid.bin(v);
                let (mut found, mut best, mut loss) = (NONE, PITCH2, 0.);
                let p = self.pos(v);
                for h in grid.anchors(bin) {
                    let d = p.sub(self.pos(h));
                    let d2 = d.dot(d);
                    if d2 > best {
                        continue;
                    }
                    let e = self.loss(&surface, v, h, d, d2);
                    if e > TOLERANCE {
                        continue;
                    }
                    best = d2;
                    found = h;
                    loss = e;
                }
                if found == NONE {
                    grid.add(bin, v);
                    remap[v as usize] = v;
                } else {
                    remap[v as usize] = found;
                    worst = worst.max(loss);
                }
            }
        }
        self.repair(&seams, &mut remap);
        self.output(segments, &remap, worst)
    }

    fn face(&self, a: u32, b: u32, c: u32) -> Point {
        let p = self.pos(a);
        self.pos(b).sub(p).cross(self.pos(c).sub(p))
    }
    fn repair(&self, seams: &Seams, remap: &mut [u32]) {
        // Undo an inverted triangle in all its charts. The next pass may
        // need to restore an earlier triangle sharing a newly reset vertex.
        loop {
            let mut changed = false;
            for tri in self.indices.as_chunks::<3>().0 {
                let (a, b, c) = (tri[0], tri[1], tri[2]);
                let (v, w, u) = (remap[a as usize], remap[b as usize], remap[c as usize]);
                if v == w || w == u || u == v || (a == v && b == w && c == u) {
                    continue;
                }
                if self.face(a, b, c).dot(self.face(v, w, u)) < -1e-18 {
                    for &h in tri {
                        seams.restore(h, remap);
                    }
                    changed = true;
                }
            }
            if !changed {
                break;
            }
        }
    }
    fn output(&self, segments: &[u32], remap: &[u32], error: f64) -> Option<Output> {
        let mut indices = Vec::with_capacity(self.indices.len());
        let mut ranges = Vec::with_capacity(segments.len());
        let mut bounds = Vec::with_capacity(segments.len() * 3);
        for seg in segments.as_chunks::<2>().0 {
            let off = seg[0] as usize;
            let start = indices.len() as u32;
            let mut lo = [f32::INFINITY; 3];
            let mut hi = [f32::NEG_INFINITY; 3];
            for tri in self.indices[off..off + seg[1] as usize].as_chunks::<3>().0 {
                let a = remap[tri[0] as usize];
                let b = remap[tri[1] as usize];
                let c = remap[tri[2] as usize];
                if a == b || a == c || b == c {
                    continue;
                }
                // Include the representative even if it came from a
                // different visibility segment of the same mesh.
                for h in [a, b, c] {
                    indices.push(h);
                    for k in 0..3 {
                        let x = f32::from_bits(self.positions[h as usize * 3 + k]);
                        if x < lo[k] || (x == 0. && lo[k] == 0. && x.is_sign_negative()) {
                            lo[k] = x;
                        }
                        if x > hi[k] || (x == 0. && hi[k] == 0. && x.is_sign_positive()) {
                            hi[k] = x;
                        }
                    }
                }
            }
            ranges.extend([start, indices.len() as u32 - start]);
            bounds.extend(lo.map(f32::to_bits));
            bounds.extend(hi.map(f32::to_bits));
        }
        if indices.len() * 10 >= self.indices.len() * 9 {
            return None;
        }
        Some(Output {
            error,
            indices,
            bounds,
            ranges,
        })
    }
}
