// node rust/geometry-kernel/tests/differential.cjs [path/to/geometry_kernel.wasm]
// Uses the shipped JS reducer as the oracle. No browser, native linker,
// third-party test runner or installed npm packages are needed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const file = process.argv[2] || path.join(__dirname, '../target/wasm32-unknown-unknown/release/geometry_kernel.wasm');
const reference = path.join(__dirname, '../../../dist/workers/batch-lod.js');
const moduleBytes = fs.readFileSync(file);
const compiled = new WebAssembly.Module(moduleBytes);
assert.deepEqual(WebAssembly.Module.imports(compiled), []);
const {reserve, reduce, memory} = new WebAssembly.Instance(compiled).exports;

function run({positions, normals, uv, color, colorSize, indices, slots, segments}) {
  const n = positions.length / 3;
  const flags = Number(!!normals) | Number(!!uv) << 1 | Number(!!color) << 2;
  const attrs = [positions, normals, uv, color].filter(Boolean);
  const floats = attrs.reduce((n, a) => n + a.length, 0);
  const words = Math.max(floats + indices.length + 2 * slots.length + segments.length,
                         1 + indices.length + 4 * segments.length);
  const base = reserve(words);
  assert(base > 0);
  const f = new Float32Array(memory.buffer, base, floats);
  let i = 0;
  for (const a of attrs) {
    f.set(a, i);
    i += a.length;
  }
  const u = new Uint32Array(memory.buffer, base, words);
  u.set(indices, i);
  i += indices.length;
  for (const s of slots) {
    u[i++] = s.start;
    u[i++] = s.end;
  }
  u.set(segments, i);
  const error = reduce(n, indices.length, slots.length, segments.length / 2, flags, colorSize || 0);
  if (error === -1) return {};
  assert(error >= 0 && Number.isFinite(error), 'valid input was rejected');
  const out = new Uint32Array(memory.buffer, base, words);
  const count = out[0];
  assert(count <= indices.length && count % 3 === 0);
  const bounds = new Float32Array(memory.buffer, base + 4 * (1 + count), 3 * segments.length);
  const start = 1 + count + bounds.length;
  return {
    error,
    indices: new indices.constructor(out.subarray(1, 1 + count)),
    bounds: bounds.slice(),
    ranges: out.slice(start, start + segments.length)
  };
}

// Two independent charts share coincident edge coordinates within a slot,
// including +/-0. Vary their local curvature, index order, UV and hard rims.
function fixture(seed, flags) {
  const p = [], nor = [], uv = [], color = [], idx = [], slots = [], ranges = [];
  const side = 5 + seed % 14, pitch = seed % 3 === 0 ? 0.005 : 0.037;
  const colorSize = seed % 2 === 0 ? 3 : 4;
  const prefix = seed === 0 && flags === 7 ? 65536 : 0;
  if (prefix) {
    for (const [arr, width] of [[p,3],[nor,3],[uv,2],[color,colorSize]]) {
      arr.length = prefix * width;
      arr.fill(0);
    }
    // Exercise >16-bit source indices without putting all unused vertices
    // in a single cell, which would cause quadratic nearest-anchor searches.
    for (let i = 0; i < prefix; i++) p[i*3] = i;
    slots.push({start: 0, end: prefix});
  }
  for (let slot = 0; slot < 1 + seed % 3; slot++) {
    const start = p.length / 3;
    for (const sign of [-1, 1]) {
      const offset = p.length / 3;
      for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
          const z = 0.003 * Math.sin(y * seed) + 0.001 * Math.sin(x * seed) * y;
          p.push(sign * x * pitch, y * pitch - slot, z);
          nor.push(0, 0, x === 0 && sign === -1 && seed % 2 === 0 ? -1 : 1);
          uv.push(x / side, y / side);
          color.push(x % 4 === 0 ? 0.2 : 0.7, y / 1000, 0.5);
          if (colorSize === 4) color.push(y % 2);
          if (x && y) {
            const k = offset + x + y * side;
            if ((x + y + seed) % 2) idx.push(k-side-1, k-1, k, k, k-side, k-side-1);
            else idx.push(k-1, k, k-side, k-side, k-side-1, k-1);
          }
        }
      }
      if (seed % 5 === 0) idx.push(offset, offset, offset + 1);
    }
    slots.push({start, end: p.length / 3});
  }
  // Preserve output segment order and include completely collapsed spans.
  const step = 3 * (seed % 9 + 1);
  for (let i = 0; i < idx.length; i += step) ranges.push([i, Math.min(idx.length-i, step)]);
  if (seed % 7 === 0) ranges.reverse();
  if (seed % 11 === 0) ranges.splice(1, 1);
  ranges.push([0, 0]);
  return {
    positions: Float32Array.from(p),
    normals: flags & 1 ? Float32Array.from(nor) : undefined,
    uv: flags & 2 ? Float32Array.from(uv) : undefined,
    color: flags & 4 ? Float32Array.from(color) : undefined,
    colorSize: flags & 4 ? colorSize : undefined,
    indices: (prefix || seed % 2 === 0 ? Uint32Array : Uint16Array).from(idx),
    slots, segments: Uint32Array.from(ranges.flat())
  };
}

async function main() {
  const {reduceBucket} = await import('data:text/javascript;base64,' + fs.readFileSync(reference).toString('base64'));
  assert.equal(reserve(0), 0);
  assert.equal(reserve(8388609), 0);
  assert.equal(reduce(5, 3, 1, 1, 0, 0), -2);
  assert.equal(reduce(5, 4, 1, 1, 0, 0), -2);
  assert.equal(reduce(5, 3, 1, 1, 4, 2), -2);
  let reduced = 0, retained = 0, maxErrorDelta = 0;
  for (let seed = 0; seed < 28; seed++) {
    for (let flags = 0; flags < 8; flags++) {
      const input = fixture(seed, flags);
      const expected = reduceBucket(input), actual = run(input);
      const label = 'seed ' + seed + ', flags ' + flags;
      if (!expected.indices) {
        assert.deepEqual(actual, {}, label);
        retained++;
        continue;
      }
      for (const field of ['indices', 'bounds', 'ranges']) {
        assert.deepEqual(actual[field], expected[field], label + ' ' + field);
      }
      const delta = Math.abs(actual.error - expected.error);
      assert(delta < 1e-14, label + ' error ' + delta);
      maxErrorDelta = Math.max(maxErrorDelta, delta);
      reduced++;
    }
  }
  assert(reduced && retained);
  console.log(JSON.stringify({cases: reduced+retained, reduced, retained, maxErrorDelta, wasmBytes: moduleBytes.length}));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
