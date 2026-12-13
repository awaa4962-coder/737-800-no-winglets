// Build-only filter. Keep the same gzip wire format for both entry points.
'use strict';
const {spawnSync} = require('node:child_process');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {gzipSync, gunzipSync} = require('node:zlib');

const input = readFileSync(0);
let packed = gzipSync(input, {level: 9});
// Apply the same lossless deflate search to large text assets.
if (input.length >= 8192 || input.subarray(0, 8).equals(Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))) {
  const tools = ['7zz', '7z'];
  if (process.platform === 'win32' && process.env.ProgramFiles) {
    tools.unshift(join(process.env.ProgramFiles, '7-Zip', '7z.exe'));
  }
  for (const tool of tools) {
    // -an disables archive names. Both input and output stay on pipes.
    const result = spawnSync(tool, ['a', '-tgzip', '-an', '-si', '-so', '-mx=9', '-mmt=1'], {
      input, windowsHide: true, maxBuffer: input.length * 2 + 65536,
    });
    if (result.error?.code === 'ENOENT') continue;
    if (result.error || result.status !== 0) throw Error('7-Zip gzip compression failed');
    const candidate = result.stdout;
    if (candidate[3] !== 0 || !gunzipSync(candidate).equals(input))
      throw Error('Invalid Wasm gzip stream');
    if (candidate.length < packed.length) packed = candidate;
    break;
  }
}
// The encoder may put the wall clock and host OS in the gzip header.
packed.fill(0, 4, 8);
packed[9] = 255;
process.stdout.write(packed);
