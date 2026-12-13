//! Little-endian wire format shared with apps/bays. No native pointers cross
//! module boundaries; reject malformed counts before allocating a mesh.
use contracts::{MeshData, Part};
pub(super) fn decode(mut data: &[u8]) -> Option<Vec<Part>> {
    fn word(data: &mut &[u8]) -> Option<u32> {
        let (a, rest) = data.split_at_checked(4)?;
        *data = rest;
        Some(u32::from_le_bytes(a.try_into().ok()?))
    }
    let mut out = Vec::new();
    for _ in 0..word(&mut data)? {
        let n = word(&mut data)? as usize;
        let color = word(&mut data)?;
        let r = f32::from_bits(word(&mut data)?);
        let metal = f32::from_bits(word(&mut data)?);
        let nv = word(&mut data)? as usize;
        let ni = word(&mut data)? as usize;
        let (name, rest) = data.split_at_checked(n)?;
        data = rest;
        if nv > data.len() / 32 || ni > (data.len() - nv * 32) / 4 {
            return None;
        }
        let mut m = MeshData::default();
        let mut scalar = || f32::from_bits(word(&mut data).unwrap());
        m.positions = (0..nv).map(|_| std::array::from_fn(|_| scalar())).collect();
        m.normals = (0..nv).map(|_| std::array::from_fn(|_| scalar())).collect();
        m.uvs = (0..nv).map(|_| std::array::from_fn(|_| scalar())).collect();
        m.indices = (0..ni).map(|_| word(&mut data).unwrap()).collect();
        m.validate().ok()?;
        out.push(Part::new(std::str::from_utf8(name).ok()?, m, color).finish(r, metal));
    }
    data.is_empty().then_some(out)
}
