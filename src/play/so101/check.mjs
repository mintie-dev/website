// Node check: run the JS port on the reference key script and compare with the Python sim.
//   node src/play/so101/check.mjs <dir with model.xml, *.stl, policy.json, config.json, reference.json>
import fs from 'node:fs';
import path from 'node:path';
import loadMujoco from '@mujoco/mujoco';
import { CrawlSim } from './crawlsim.js';

const dir = process.argv[2] ?? 'public/play/so101-drive/assets';
const mujoco = await loadMujoco();
const files = {};
for (const f of fs.readdirSync(dir)) {
  if (f.endsWith('.stl')) files[f] = new Uint8Array(fs.readFileSync(path.join(dir, f)));
}
files['model.xml'] = fs.readFileSync(path.join(dir, 'model.xml'), 'utf8');
const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'config.json')));
const pol = JSON.parse(fs.readFileSync(path.join(dir, 'policy.json')));
const ref = JSON.parse(fs.readFileSync(path.join(dir, 'reference.json')));
const sim = new CrawlSim(mujoco, files, cfg, pol);
const t0 = performance.now();
let i = 0, maxPos = 0, maxYaw = 0;
const rows = [];
for (const [secs, k] of ref.keys) {
  for (let n = 0; n < Math.round(secs * 50); n++, i++) {
    sim.tick(k.map(Boolean));
    const [x, y] = sim.pos(), yaw = sim.yaw(), r = ref.traj[i];
    const dp = Math.hypot(x - r[0], y - r[1]), dy = Math.abs(Math.atan2(Math.sin(yaw - r[2]), Math.cos(yaw - r[2])));
    maxPos = Math.max(maxPos, dp); maxYaw = Math.max(maxYaw, dy);
    if (i % 50 === 49) rows.push(`t=${((i + 1) / 50).toFixed(0)}s keys=${k.join('')} js (${x.toFixed(3)}, ${y.toFixed(3)}, ${(yaw * 57.3).toFixed(1)}°) py (${r[0].toFixed(3)}, ${r[1].toFixed(3)}, ${(r[2] * 57.3).toFixed(1)}°)`);
  }
}
console.log(rows.join('\n'));
console.log(`steps ${i}, ${((performance.now() - t0) / i).toFixed(2)} ms per 20 ms tick; max |pos diff| ${(maxPos * 100).toFixed(2)} cm, max |yaw diff| ${(maxYaw * 57.3).toFixed(2)}°`);
