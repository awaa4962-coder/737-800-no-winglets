use super::*;
use contracts::{Mat4, IDENTITY};

impl Builder {
    /// Append a static mesh, returning its exact element interval for picking.
    pub fn append(&mut self, mesh: &MeshData) -> Result<Range<u32>, Error> {
        self.append_transformed(mesh, IDENTITY)
    }

    /// Column-major affine transform, inverse-transpose normals. Reject
    /// reflections rather than silently changing the hand of an assembly.
    pub fn append_transformed(
        &mut self,
        mesh: &MeshData,
        matrix: Mat4,
    ) -> Result<Range<u32>, Error> {
        validate(mesh)?;
        if matrix.iter().any(|x| !x.is_finite()) {
            return Err(Error::NonFinite);
        }
        if [matrix[3], matrix[7], matrix[11], matrix[15]] != [0., 0., 0., 1.] {
            return Err(Error::BadAttribute);
        }
        let [a, b, c] = [0, 4, 8].map(|k| std::array::from_fn(|j| matrix[k + j] as f64));
        let cot = [cross(b, c), cross(c, a), cross(a, b)];
        if dot(a, cot[0]) <= 0. {
            return Err(Error::Degenerate);
        }
        let count = self.mesh.positions.len();
        let begin = self.mesh.indices.len();
        if count > u32::MAX as usize - mesh.positions.len()
            || begin > u32::MAX as usize - mesh.indices.len()
        {
            return Err(Error::TooLarge);
        }
        self.mesh.positions.reserve(mesh.positions.len());
        self.mesh.normals.reserve(mesh.normals.len());
        for (&p, &n) in mesh.positions.iter().zip(&mesh.normals) {
            let q = contracts::transform(matrix, p.map(f64::from));
            if !point_ok(q) {
                self.mesh.positions.truncate(count);
                self.mesh.normals.truncate(count);
                return Err(Error::NonFinite);
            }
            let normal = unit(std::array::from_fn(|i| {
                (0..3).map(|j| n[j] as f64 * cot[j][i]).sum()
            }));
            self.mesh.positions.push(q.map(|x| x as f32));
            self.mesh.normals.push(normal.map(|x| x as f32));
        }
        self.mesh.uvs.extend_from_slice(&mesh.uvs);
        self.mesh
            .indices
            .extend(mesh.indices.iter().map(|v| *v + count as u32));
        Ok(begin as u32..self.mesh.indices.len() as u32)
    }

    /// Quad patches can omit cells for openings. First row/column map to 0;
    /// the callback supplies the surface normal and the host's UV, even on
    /// omitted faces. Winding is d(row) cross d(column).
    pub fn patch(
        &mut self,
        rows: usize,
        cols: usize,
        mut sample: impl FnMut(f64, f64) -> (Point, Point, [f64; 2]),
        mut omit: impl FnMut(usize, usize) -> bool,
    ) -> Result<(), Error> {
        if rows == 0 || cols == 0 {
            return Err(Error::Degenerate);
        }
        let count = rows
            .checked_add(1)
            .and_then(|r| r.checked_mul(cols.checked_add(1)?))
            .ok_or(Error::TooLarge)?;
        if count > u32::MAX as usize - self.mesh.positions.len() {
            return Err(Error::TooLarge);
        }
        let stride = (cols + 1) as u32;
        for i in 0..=rows {
            for j in 0..=cols {
                let (p, n, uv) = sample(i as f64 / rows as f64, j as f64 / cols as f64);
                let d = self.vertex(p, n, uv);
                if i > 0 && j > 0 && !omit(i - 1, j - 1) {
                    self.face(d - stride - 1, d - 1, d);
                    self.face(d - stride - 1, d, d - stride);
                }
            }
        }
        Ok(())
    }
}
