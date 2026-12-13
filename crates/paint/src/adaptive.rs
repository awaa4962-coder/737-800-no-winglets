//! One camera-local paint tile. Its address is the actual cylindrical
//! 4096x1024 paint chart, so the full and detail layers share the same poles,
//! handedness, stencil positions, and angle-dependent shell distortion.
use super::*;
use contracts::station;
use std::fmt::Write;

const STEPS: [f32; 8] = [36., 54., 81., 120., 180., 240., 320., 420.];
const PIXELS_PER_IN: f32 = 4096. / 1552.;
const GUARD_MS: f64 = 140.;
const STANDARD: (u32, u32) = (1536, 2048);
const EXTREME: (u32, u32) = (2048, 4096);
pub(super) const DETAIL: u32 = 1 << 31;
type Probe = Option<[f32; 3]>;
#[derive(Clone, Copy, Debug, PartialEq)]
struct Crop {
    side: bool,
    width: f32,
    left: f32,
    top: f32,
    pixels: u32,
}
impl Crop {
    // Matching a low-res tile inside the motion guard does not mean the
    // camera is settled. Keep rAF alive until the quality upgrade is queued.
    fn reuse(self, next: Self, settled: u32) -> Option<bool> {
        (self.width == next.width && self.contains(next) && self.pixels >= next.pixels)
            .then_some(self.pixels < settled)
    }
    fn w(self) -> f32 {
        self.width * PIXELS_PER_IN
    }
    fn h(self) -> f32 {
        (self.w() * 2. / 3.).min(511.)
    }
    fn dimensions(self) -> (u32, u32) {
        (self.pixels, (self.pixels * 2 + 1) / 3)
    }
    fn region(self) -> [f32; 4] {
        [
            self.left / 4096.,
            1. - (self.top + self.h()) / 1024.,
            4096. / self.w(),
            1024. / self.h(),
        ]
    }
    fn contains(self, next: Self) -> bool {
        next.side == self.side
            && next.left >= self.left
            && next.top >= self.top
            && next.left + next.w() <= self.left + self.w()
            && next.top + next.h() <= self.top + self.h()
    }
}
fn sample(
    bounds: Bounds,
    mut hit: impl FnMut(f32, f32) -> Probe,
    old: Option<Crop>,
) -> Option<Crop> {
    let mut x0 = 4096f32;
    let mut x1 = 0f32;
    let mut y0 = 1024f32;
    let mut y1 = 0f32;
    let mut count = 0;
    let mut side = false;
    for u in [0.025, 0.5, 0.975] {
        for v in [0.025, 0.5, 0.975] {
            let Some(xyz) = hit(u, v) else { continue };
            let [a, b, c] = station(xyz.map(f64::from));
            // Exclude pole samples and do not combine opposite paint sheets.
            let (lo, hi) = bounds(a as f32);
            if c.abs() < 0.23 * f64::from(hi - lo) * 0.5 || hi - lo < 2. {
                continue;
            }
            if count != 0 && (c < 0.) != side {
                return None;
            }
            side = c < 0.;
            count += 1;
            let (x, y) = artwork::coords(a as f32, b as f32, side, bounds);
            (x0, x1, y0, y1) = (x0.min(x), x1.max(x), y0.min(y), y1.max(y));
        }
    }
    if count < 2 {
        return None;
    }
    let span = (x1 - x0).max(1.5 * (y1 - y0)) / PIXELS_PER_IN;
    if span > 420. {
        return None;
    }
    let mut width = STEPS.into_iter().find(|w| span <= w * 0.8).unwrap_or(420.);
    if let Some(prev) = old.filter(|c| c.side == side) {
        // Hysteresis prevents flicker around a scale boundary.
        if prev.width > width && span > width * 0.65 {
            width = prev.width;
        }
        let dx = prev.w() * 0.1;
        let dy = prev.h() * 0.1;
        if prev.width == width
            && x0 >= prev.left + dx
            && x1 <= prev.left + prev.w() - dx
            && y0 >= prev.top + dy
            && y1 <= prev.top + prev.h() - dy
        {
            return Some(prev);
        }
    }
    let mut c = Crop {
        width,
        side,
        left: 0.,
        top: 0.,
        pixels: STANDARD.0,
    };
    let grid = c.w() / 32.;
    let snap = |v: f32| (v / grid).round() * grid;
    c.left = (snap((x0 + x1) * 0.5) - c.w() * 0.5).clamp(0., 4096. - c.w());
    let min = if side { 512. } else { 0. };
    c.top = (snap((y0 + y1) * 0.5) - c.h() * 0.5).clamp(min, min + 512. - c.h());
    Some(c)
}

#[derive(Default)]
pub(super) struct Adaptive {
    previous: Option<[f32; 16]>,
    moved: f64,
    extreme: bool,
    limited: bool,
    sequence: u32,
    desired: Option<Crop>,
    pending: Option<(u32, Crop)>,
    committed: Option<(TextureId, Crop)>,
    commands: String,
}
impl Adaptive {
    fn sizes(&self) -> (u32, u32) {
        if self.extreme && !self.limited {
            EXTREME
        } else {
            STANDARD
        }
    }
    // Do not rewind sequence or change the user's setting when replacing a
    // livery or rebuilding the WebGL context. Old replies can arrive late.
    fn invalidate(&mut self) -> Option<TextureId> {
        self.desired = None;
        self.pending = None;
        self.previous = None;
        self.limited = false;
        self.committed.take().map(|(id, _)| id)
    }
    pub fn reset(&mut self, renderer: &mut Renderer) {
        if let Some(id) = self.invalidate() {
            renderer.remove_texture(id);
        }
        self.commands.clear();
    }
    pub fn apply(&self, material: &mut Material, side: bool) {
        if let (Some(next), Some((id, c))) = (self.desired, self.committed) {
            if c.side == side && c.contains(next) {
                material.inspection = Some(id);
                material.inspection_region = c.region();
            }
        }
    }
    pub fn finish(
        &mut self,
        ticket: u32,
        handle: u32,
        size: (u32, u32),
        renderer: &mut Renderer,
    ) -> Result<(), String> {
        let Some((token, crop)) = self.pending else {
            return Ok(());
        };
        if token != ticket {
            return Ok(());
        }
        self.pending = None;
        if Some(crop) != self.desired {
            return Ok(());
        }
        if handle == 0 && crop.pixels == EXTREME.1 {
            // Some mobile canvas backends reject the 11 MP raster. Keep the
            // existing preview and request standard detail on the host wake.
            self.limited = true;
            return Ok(());
        }
        if handle == 0 || crop.dimensions() != size {
            self.desired = None;
            return Err("近景涂装图层生成失败".into());
        }
        if let Some((id, prev)) = self.committed {
            if prev.dimensions() == size {
                renderer.update_bitmap(id, handle)?;
                self.committed = Some((id, crop));
                return Ok(());
            }
            // Release immutable storage *before* promoting the small tile.
            self.committed = None;
            renderer.remove_texture(id);
        }
        let tex = renderer.upload_bitmap(size.0, size.1, handle, TextureOptions::default())?;
        self.committed = Some((tex, crop));
        Ok(())
    }
}
impl Atlas {
    /// Change only the local inspection raster. Keep the base livery and
    /// cached vector commands, and drop the obsolete tile before any upload.
    pub fn set_extreme(&mut self, enabled: bool, renderer: &mut Renderer) {
        let d = &mut self.detail;
        if d.extreme != enabled {
            d.extreme = enabled;
            if let Some(id) = d.invalidate() {
                renderer.remove_texture(id);
            }
        }
    }
    /// Return true only while coalescing camera motion or delaying disposal.
    /// The host wakes us separately on worker completion. Rays are fractions
    /// of the canvas width / height. The callback returns world metres.
    pub fn adapt(
        &mut self,
        renderer: &mut Renderer,
        clip: [f32; 16],
        ms: f64,
        hit: impl FnMut(f32, f32) -> Probe,
    ) -> bool {
        let Some(bounds) = self.bounds else {
            return false;
        };
        let livery = self.current();
        if self.body.is_none() || self.busy() {
            return false;
        }
        let d = &mut self.detail;
        let changed = d.previous != Some(clip);
        if changed {
            let first = d.previous.is_none();
            d.previous = Some(clip);
            d.moved = if first { ms - GUARD_MS } else { ms };
            d.desired = sample(bounds, hit, d.desired);
        }
        let age = ms - d.moved;
        let Some(mut crop) = d.desired else {
            if d.committed.is_some() {
                if age < 220. {
                    return true;
                }
                if let Some((id, _)) = d.committed.take() {
                    renderer.remove_texture(id);
                }
            }
            return false;
        };
        let moving = age < GUARD_MS;
        let (preview, settled) = d.sizes();
        crop.pixels = if moving { preview } else { settled };
        // Never replace a matching full-size tile just because the camera moved.
        if let Some((_, old)) = d.committed {
            if let Some(wake) = old.reuse(crop, settled) {
                d.desired = Some(old);
                return wake;
            }
        }
        d.desired = Some(crop);
        if d.pending.is_some() {
            return moving;
        }
        let (w, h) = crop.dimensions();
        let source = super::source(livery);
        if d.commands.is_empty() {
            d.commands = artwork::body(livery, bounds);
        }
        let mut commands = String::with_capacity(d.commands.len() + 100);
        let _ = writeln!(
            commands,
            "crop\t{}\t{}\t{}\t{}",
            crop.left,
            crop.top,
            crop.w(),
            crop.h()
        );
        commands.push_str(&d.commands);
        d.sequence = d.sequence.wrapping_add(1);
        let ticket = d.sequence | DETAIL;
        d.pending = Some((ticket, crop));
        host::request_bitmap(source, &commands, w, h, ticket);
        moving
    }
    pub fn detail_dimensions(&self) -> Option<(u32, u32)> {
        self.detail.committed.map(|(_, r)| r.dimensions())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use contracts::world;
    fn bounds(_: f32) -> (f32, f32) {
        (740., 900.)
    }
    fn point(u: f32, v: f32, side: f64) -> Probe {
        Some(
            world([
                401. + 20. * f64::from(u),
                844. - f64::from(v) * 12.,
                side * 69.,
            ])
            .map(|x| x as f32),
        )
    }
    #[test]
    fn chart_side_level_region_and_budget() {
        for side in [1., -1.] {
            let mut crop = sample(bounds, |u, v| point(u, v, side), None).unwrap();
            assert_eq!(crop.dimensions(), (1536, 1024));
            assert_eq!(crop.side, side < 0.);
            assert_eq!(
                sample(bounds, |u, v| point(u + 0.001, v, side), Some(crop)),
                Some(crop)
            );
            let [x, y, sx, sy] = crop.region();
            let (u, v) = artwork::coords(411., 838., side < 0., bounds);
            assert!(((u / 4096. - x) * sx - 0.5).abs() < 0.06);
            assert!(((1. - v / 1024. - y) * sy - 0.5).abs() < 0.06);
            let preview = crop;
            assert_eq!(preview.reuse(preview, STANDARD.1), Some(true));
            crop.pixels = 2048;
            assert_eq!(preview.reuse(crop, STANDARD.1), None);
            assert_eq!(crop.reuse(preview, STANDARD.1), Some(false));
            assert_eq!(crop.reuse(crop, STANDARD.1), Some(false));
            assert_eq!(crop.dimensions(), (2048, 1365));
            let bytes =
                4 * (4096 * 1024 + 1024 * 1024 + 1024 * 128 + 2048 * 1365 + 1024 * 480 + 1024);
            assert!(std::hint::black_box(bytes) < 52 * 1024 * 1024);
        }
    }
    #[test]
    fn extreme_preview_must_still_schedule_the_full_vector_raster() {
        let mut d = Adaptive {
            extreme: true,
            sequence: 23,
            ..Default::default()
        };
        let (preview, full) = d.sizes();
        let mut crop = sample(bounds, |u, v| point(u, v, 1.), None).unwrap();
        crop.pixels = preview;
        let settled = Crop {
            pixels: full,
            ..crop
        };
        assert_eq!(crop.dimensions(), (2048, 1365));
        assert_eq!(settled.dimensions(), (4096, 2731));
        assert_eq!(crop.region(), settled.region());
        assert_eq!(crop.reuse(crop, full), Some(true));
        assert_eq!(crop.reuse(settled, full), None);
        assert_eq!(settled.reuse(crop, full), Some(false));
        d.previous = Some([0.; 16]);
        d.pending = Some((DETAIL | d.sequence, settled));
        d.desired = Some(settled);
        d.limited = true;
        assert_eq!(d.sizes(), STANDARD);
        assert!(d.invalidate().is_none());
        assert!(d.pending.is_none() && d.previous.is_none() && d.desired.is_none());
        assert_eq!(d.sequence, 23);
        assert_eq!(d.sizes(), EXTREME);
        d.extreme = false;
        assert_eq!(d.sizes(), STANDARD);
    }

    #[test]
    fn no_wide_or_mixed_crops() {
        assert!(sample(
            bounds,
            |u, v| point(u, v, if u > 0.5 { 1. } else { -1. }),
            None
        )
        .is_none());
        assert!(sample(bounds, |u, v| point(40. * u, v, 1.), None).is_none());
        assert!(sample(bounds, |_, _| None, None).is_none());
    }
}
