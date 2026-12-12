//! CFM56-7B geometry shared by both pages. The input station tables retain
//! their original inches along X. All generated positions are in engine-study
//! metres, before the caller applies a positive-scale installation transform.
#![forbid(unsafe_code)]
use contracts::{Part, Point, Side, INCH};
use geometry::{add, cross, dot, length, sample, scale, sub, unit, Builder};
use std::f64::consts::{FRAC_PI_2, PI, TAU};
pub mod accessories;
mod nacelle;
mod reverser;
mod stages;

pub use nacelle::{duct_point, exhaust_axis_y, hot_stream_radius, outer};
pub use reverser::{actuate, blocker_poses, BlockerPose};
/// Paint the *actual* skins. Each fish crosses one joint, so a separate decal
/// would either float in midair or slice through the opened door.
pub fn goldfish(side: Side, id: &str) -> Option<&'static str> {
    match (side, id) {
        (Side::Left, "casing/fixed-crown" | "casing/fan-cowl/-1" | "reverse/sleeve/-1") => {
            Some("goldfish/l")
        }
        (Side::Right, "casing/fixed-crown" | "casing/fan-cowl/1" | "reverse/sleeve/1") => {
            Some("goldfish/r")
        }
        _ => None,
    }
}
pub const FAN_X: f64 = 496.4;
pub const COLD_EXIT: f64 = study_x(609.3);
pub const HOT_EXIT: f64 = study_x(642.4);
pub const PLUG_END: f64 = study_x(651.45);
pub const STROKE: f64 = 19. * INCH;
pub const fn study_x(station: f64) -> f64 {
    (station - FAN_X) * INCH - 1.42
}
pub const fn cad_x(x: f64) -> f64 {
    (x + 1.42) / INCH + FAN_X
}
pub fn polar(x: f64, r: f64, a: f64) -> Point {
    [x, r * a.sin(), r * a.cos()]
}
fn mix(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}
fn lerp(a: Point, b: Point, t: f64) -> Point {
    add(a, scale(sub(b, a), t))
}
fn smooth(t: f64) -> f64 {
    let t = t.clamp(0., 1.);
    t * t * (3. - 2. * t)
}

/// Build a surface sampled from a parameter chart with area-weighted normals.
/// The duplicated chart edge shares a normal without welding UV coordinates.
fn grid(
    b: &mut Builder,
    rows: usize,
    cols: usize,
    flip: bool,
    closed: bool,
    mut eval: impl FnMut(usize, f64) -> Point,
) {
    let base = b.mesh.positions.len() as u32;
    let stride = cols + 1;
    let mut p = Vec::with_capacity((rows + 1) * stride);
    for i in 0..=rows {
        for j in 0..=cols {
            let v = j as f64 / cols as f64;
            let q = if closed && j == cols {
                p[i * stride]
            } else {
                eval(i, v)
            };
            p.push(q);
            b.vertex(q, [0.; 3], [i as f64 / rows as f64, v]);
        }
    }
    let mut ns = vec![[0.; 3]; p.len()];
    for i in 0..rows {
        for j in 0..cols {
            let k = i * stride + j;
            for [a, mut c, mut d] in [[k, k + stride, k + stride + 1], [k, k + stride + 1, k + 1]] {
                if flip {
                    std::mem::swap(&mut c, &mut d)
                }
                let n = cross(sub(p[c], p[a]), sub(p[d], p[a]));
                if dot(n, n) < 1e-30 {
                    continue;
                }
                b.face(base + a as u32, base + c as u32, base + d as u32);
                for v in [a, c, d] {
                    ns[v] = add(ns[v], n);
                }
            }
        }
    }
    if closed {
        for i in 0..=rows {
            let k = i * stride;
            let n = add(ns[k], ns[k + cols]);
            ns[k] = n;
            ns[k + cols] = n;
        }
    }
    for (i, n) in ns.into_iter().enumerate() {
        b.mesh.normals[base as usize + i] = unit(n).map(|x| x as f32);
    }
}
fn sweep(b: &mut Builder, profile: &[[f64; 2]], n: usize) {
    grid(b, profile.len() - 1, n, false, true, |i, t| {
        polar(profile[i][0], profile[i][1], t * TAU)
    });
}
fn push(out: &mut Vec<Part>, name: &str, b: Builder, rgb: u32, rough: f32, metal: f32) {
    let mesh = b.finish();
    debug_assert!(mesh.validate().is_ok(), "{name}");
    out.push(Part::new(name, mesh, rgb).finish(rough, metal));
}

/// Use the same fan, hub, nozzle and OGV on both pages. Detail adds the
/// hidden shaft train, discs, combustion system and interior turbomachinery.
pub fn build(side: Side, detail: bool) -> Vec<Part> {
    let mut parts = Vec::new();
    nacelle::housing(&mut parts, side, detail);
    stages::fan(&mut parts, detail);
    stages::shaft_train(&mut parts, detail);
    reverser::hardware(&mut parts, side, detail);
    parts
}
