//! Static draw ranges for mechanically latched parts. Picking continues to
//! use the original individually posed meshes even when these are submitted.
use contracts::{MeshRange, Part};
use geometry::Builder;
use gfx::{Draw, Renderer};
fn category(id: &str) -> Option<&'static str> {
    if id.starts_with("casing/blocker/") {
        return Some("casing/blocker/");
    }
    if id.starts_with("casing/link/") {
        return Some("casing/link/");
    }
    match id.split_once('/')?.0 {
        "wing" | "aileron" | "krueger" | "flap-in" | "flap-out" | "flap-in-aft"
        | "flap-out-aft" | "track-0" | "track-1" | "track-2" | "spoiler-0" | "spoiler-1"
        | "spoiler-2" | "spoiler-3" | "spoiler-4" | "spoiler-5" => Some("wing/"),
        "slat" | "leading" => Some("leading/"),
        _ => None,
    }
}
pub fn member(id: &str) -> bool {
    category(id).is_some()
}
pub fn groups(parts: &[Part]) -> Result<Vec<Part>, String> {
    let mut groups = vec![];
    for prefix in ["casing/blocker/", "casing/link/", "wing/", "leading/"] {
        let mut b = Builder::new();
        let mut ranges = vec![];
        let mut appearance = None;
        for p in parts.iter().filter(|p| category(&p.id) == Some(prefix)) {
            let style = (p.rgb, p.roughness, p.metalness);
            if let Some(ref s) = appearance {
                if *s != style {
                    return Err("moving batch material mismatch".into());
                }
            }
            appearance = Some(style);
            let r = b
                .append_transformed(&p.mesh, p.model)
                .map_err(|e| format!("batch {prefix}: {e:?}"))?;
            ranges.push(MeshRange {
                inspect_id: p.id.clone(),
                start: r.start,
                count: r.len() as u32,
            });
        }
        if let Some((rgb, rough, metal)) = appearance {
            let mut p = Part::new(format!("{prefix}latched"), b.finish(), rgb).finish(rough, metal);
            p.ranges = ranges;
            groups.push(p);
        }
    }
    Ok(groups)
}
pub fn upload(r: &mut Renderer, parts: &[Part]) -> Result<Vec<Draw>, String> {
    groups(parts)?
        .iter()
        .map(|p| {
            let mut d = Draw::from_part(r.upload(&p.mesh)?, p);
            d.material.face = gfx::Face::Both;
            Ok(d)
        })
        .collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_visible_triangle_survives() {
        for side in [contracts::Side::Left, contracts::Side::Right] {
            let parts = powerplant::build(side, false);
            let batches = groups(&parts).unwrap();
            assert_eq!(batches.len(), 2);
            for merged in batches {
                assert_eq!(merged.ranges.len(), 10);
                for range in &merged.ranges {
                    let p = parts.iter().find(|p| p.id == range.inspect_id).unwrap();
                    assert_eq!(range.count as usize, p.mesh.indices.len());
                    for i in 0..range.count as usize {
                        let a = merged.mesh.positions
                            [merged.mesh.indices[range.start as usize + i] as usize];
                        let b = p.mesh.positions[p.mesh.indices[i] as usize];
                        assert_eq!(a, b);
                    }
                }
            }
        }
    }
}
