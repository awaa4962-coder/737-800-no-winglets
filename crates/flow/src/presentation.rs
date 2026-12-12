use crate::{Branch, Streams};
use contracts::{Mat4, Side};
use gfx::{Draw, Primitive, Renderer, Shading};

pub struct Presentation {
    streams: Streams,
    draws: Vec<Draw>,
    last: [f64; 2],
    pub filter: Branch,
}
impl Presentation {
    pub fn new(
        side: Side,
        q: u8,
        ground: bool,
        reverse: bool,
        r: &mut Renderer,
    ) -> Result<Self, String> {
        let streams = Streams::new(side, q, ground, reverse);
        let mut draws: Vec<Draw> = Vec::with_capacity(4);
        for (i, part) in streams.parts.iter().enumerate() {
            let key = match r.upload_streams(&part.mesh, &[], &[], Primitive::Triangles, i >= 2) {
                Ok(k) => k,
                Err(e) => {
                    for d in draws {
                        r.remove(d.mesh)
                    }
                    return Err(e);
                }
            };
            let mut d = Draw::from_part(key, part);
            d.cast_shadow = false;
            d.receive_shadow = false;
            d.material.shading = Shading::Unlit;
            draws.push(d)
        }
        Ok(Self {
            streams,
            draws,
            last: [0.; 2],
            filter: Branch::Common,
        })
    }
    pub fn draw(
        &mut self,
        clock: f64,
        r: &mut Renderer,
        list: &mut Vec<Draw>,
        install: Mat4,
    ) -> Result<(), String> {
        for (idx, draw) in self.draws.iter_mut().enumerate() {
            if self.filter != Branch::Common && ((idx % 2 == 0) != (self.filter == Branch::Bypass))
            {
                continue;
            }
            // Branch-local clocks avoid uploading the hidden stream and let
            // it catch up when the filter changes while playback is paused.
            if idx >= 2 && self.last[idx - 2] != clock {
                let mesh = self.streams.tick_branch(idx - 2, clock);
                r.update_vertices(draw.mesh, &mesh.positions, &mesh.normals)?;
                self.last[idx - 2] = clock;
            }
            draw.model = install;
            list.push(*draw)
        }
        Ok(())
    }
    pub fn dispose(self, r: &mut Renderer) {
        for d in self.draws {
            r.remove(d.mesh)
        }
    }
}
