// Browser front end for the SO-101 crawler drive sim: loads MuJoCo (WebAssembly) + the exported
// model and policy, runs the sim at 50 Hz, draws it with three.js, handles keys and touch.
import loadMujoco from '@mujoco/mujoco';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CrawlSim } from './crawlsim.js';

const BASE = '/play/so101-drive/assets/';
const $ = (id) => document.getElementById(id);
const status = (t) => ($('loading').textContent = t);

async function loadFiles() {
  const xml = await (await fetch(BASE + 'model.xml')).text();
  const names = [...new Set([...xml.matchAll(/file="([^"]+)"/g)].map((m) => m[1]))];
  const files = { 'model.xml': xml };
  await Promise.all(names.map(async (n) => (files[n] = new Uint8Array(await (await fetch(BASE + n)).arrayBuffer()))));
  const [cfg, pol] = await Promise.all(['config.json', 'policy.json'].map(async (f) => (await fetch(BASE + f)).json()));
  return { files, cfg, pol };
}

// ------------------------------------------------------------------ three.js scene from the MuJoCo model
function buildScene(sim) {
  const m = sim.model;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xfaf9f6);
  scene.fog = new THREE.Fog(0xfaf9f6, 3, 9);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d4cc, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(1.5, -1, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -1, right: 1, top: 1, bottom: -1, near: 0.1, far: 10 });
  scene.add(sun, sun.target);

  // floor: light checker, 10 cm squares
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ece8e0'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#e2ddd3'; g.fillRect(0, 0, 64, 64); g.fillRect(64, 64, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(200, 200);
  tex.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshLambertMaterial({ map: tex }));
  floor.receiveShadow = true;
  scene.add(floor);

  const T = { PLANE: 0, SPHERE: 2, CAPSULE: 3, CYLINDER: 5, BOX: 6, MESH: 7 };
  const type = m.geom_type, size = m.geom_size, group = m.geom_group, rgba = m.geom_rgba, matid = m.geom_matid;
  const geoms = [];
  for (let i = 0; i < m.ngeom; i++) {
    if (type[i] === T.PLANE || group[i] === 3) continue;  // floor drawn above; group 3 = collision capsules
    const s = [size[3 * i], size[3 * i + 1], size[3 * i + 2]];
    let geo;
    if (type[i] === T.SPHERE) geo = new THREE.SphereGeometry(s[0], 20, 14);
    else if (type[i] === T.BOX) geo = new THREE.BoxGeometry(2 * s[0], 2 * s[1], 2 * s[2]);
    else if (type[i] === T.CAPSULE) geo = new THREE.CapsuleGeometry(s[0], 2 * s[1], 6, 12).rotateX(Math.PI / 2);
    else if (type[i] === T.CYLINDER) geo = new THREE.CylinderGeometry(s[0], s[0], 2 * s[1], 20).rotateX(Math.PI / 2);
    else if (type[i] === T.MESH) {
      const id = m.geom_dataid[i];
      const va = m.mesh_vertadr[id], vn = m.mesh_vertnum[id], fa = m.mesh_faceadr[id], fn = m.mesh_facenum[id];
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(m.mesh_vert.slice(3 * va, 3 * (va + vn))), 3));
      geo.setIndex(Array.from(m.mesh_face.slice(3 * fa, 3 * (fa + fn))));
      geo.computeVertexNormals();
    } else continue;
    let col = [rgba[4 * i], rgba[4 * i + 1], rgba[4 * i + 2], rgba[4 * i + 3]];
    if (matid[i] >= 0) col = Array.from(m.mat_rgba.slice(4 * matid[i], 4 * matid[i] + 4));
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(col[0], col[1], col[2]), roughness: 0.6, metalness: 0.05,
      transparent: col[3] < 1, opacity: col[3], flatShading: type[i] === T.MESH,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    geoms.push([i, mesh]);
  }
  const update = () => {
    const p = sim.data.geom_xpos, R = sim.data.geom_xmat;
    for (const [i, mesh] of geoms) {
      const r = R.subarray(9 * i, 9 * i + 9);
      mesh.matrix.set(r[0], r[1], r[2], p[3 * i], r[3], r[4], r[5], p[3 * i + 1], r[6], r[7], r[8], p[3 * i + 2], 0, 0, 0, 1);
    }
  };
  return { scene, sun, update };
}

// fading snail trail on the floor: a 12 mm wide ribbon, older parts fade into the floor colour
function makeTrail(scene, max = 3000, half = 0.006) {
  const pos = new Float32Array(max * 6), col = new Float32Array(max * 6);
  const idx = [];
  for (let k = 0; k < max - 1; k++) { const a = 2 * k; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  mesh.receiveShadow = false;
  scene.add(mesh);
  let pts = [];
  return {
    add(x, y) {
      const last = pts[pts.length - 1];
      if (last && Math.hypot(x - last[0], y - last[1]) < 0.006) return;
      pts.push([x, y]);
      if (pts.length > max) pts = pts.slice(-max);
      const n = pts.length, a = [0.24, 0.66, 0.4], bg = [0.93, 0.91, 0.88];
      for (let k = 0; k < n; k++) {
        const p0 = pts[Math.max(0, k - 1)], p1 = pts[Math.min(n - 1, k + 1)];
        let dx = p1[0] - p0[0], dy = p1[1] - p0[1];
        const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
        const f = 0.2 + 0.8 * (k / n);
        const c = [0, 1, 2].map((i) => bg[i] + (a[i] - bg[i]) * f);
        pos.set([pts[k][0] - dy * half, pts[k][1] + dx * half, 0.0012, pts[k][0] + dy * half, pts[k][1] - dx * half, 0.0012], 6 * k);
        col.set([...c, ...c], 6 * k);
      }
      geo.setDrawRange(0, Math.max(0, (n - 1) * 6));
      geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
    },
    clear() { pts = []; geo.setDrawRange(0, 0); },
    points: () => pts,
  };
}

function drawMap(cv, pts, yaw, aim) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, s = 40 * (W / 180);  // px per metre
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(250,249,246,0.85)'; g.fillRect(0, 0, W, H);
  if (!pts.length) return;
  const [cx, cy] = pts[pts.length - 1];
  g.strokeStyle = '#5a9bd8'; g.lineWidth = 2 * (W / 180); g.beginPath();
  pts.forEach(([x, y], k) => (k ? g.lineTo : g.moveTo).call(g, W / 2 + (x - cx) * s, H / 2 - (y - cy) * s));
  g.stroke();
  for (const [a, c] of [[yaw, '#111'], [aim, '#e0a800']]) {
    g.strokeStyle = c; g.lineWidth = 3 * (W / 180); g.beginPath(); g.moveTo(W / 2, H / 2);
    g.lineTo(W / 2 + 0.75 * s * Math.cos(a), H / 2 - 0.75 * s * Math.sin(a)); g.stroke();
  }
}

// ------------------------------------------------------------------ input: arrows / WASD / on-screen buttons
const keys = { up: false, left: false, right: false };
const held = { up: new Set(), left: new Set(), right: new Set() };
const KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
function setKey(k, src, on) {
  on ? held[k].add(src) : held[k].delete(src);
  keys[k] = held[k].size > 0;
  $('btn-' + k).classList.toggle('on', keys[k]);
}

async function main() {
  if (new URLSearchParams(location.search).has('embed')) document.body.classList.add('embed');
  status('Loading MuJoCo (WebAssembly)…');
  const [mujoco, assets] = await Promise.all([loadMujoco(), loadFiles()]);
  status('Building the robot…');
  const sim = new CrawlSim(mujoco, assets.files, assets.cfg, assets.pol);
  const { scene, sun, update } = buildScene(sim);
  const trail = makeTrail(scene);

  const canvas = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const camera = new THREE.PerspectiveCamera(45, 1, 0.02, 50);
  camera.up.set(0, 0, 1);
  camera.position.set(-0.75, -0.75, 0.55);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.minDistance = 0.3; controls.maxDistance = 4;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.target.set(0.1, 0, 0.05);

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  addEventListener('keydown', (e) => {
    if (KEYMAP[e.code]) { setKey(KEYMAP[e.code], e.code, true); e.preventDefault(); }
    if (e.code === 'KeyR') reset();
  });
  addEventListener('keyup', (e) => KEYMAP[e.code] && setKey(KEYMAP[e.code], e.code, false));
  addEventListener('blur', () => Object.keys(held).forEach((k) => { held[k].clear(); setKey(k, '', false); }));
  for (const k of ['up', 'left', 'right']) {
    const b = $('btn-' + k);
    b.addEventListener('pointerdown', (e) => { setKey(k, 'p' + e.pointerId, true); try { b.setPointerCapture(e.pointerId); } catch {} });
    for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, (e) => setKey(k, 'p' + e.pointerId, false));
  }
  $('btn-reset').addEventListener('click', () => reset());

  let lastPos = sim.pos();
  function reset() {
    sim.reset();
    trail.clear();
    const [x, y] = sim.pos();
    controls.target.set(x + 0.1, y, 0.05);
    camera.position.set(x - 0.75, y - 0.75, 0.55);
    lastPos = [x, y];
  }

  $('loading').remove();
  let acc = 0, prev = performance.now();
  const loop = (now) => {
    acc = Math.min(acc + (now - prev) / 1000, 0.1);  // after a hiccup, slow down instead of jumping
    prev = now;
    while (acc >= 0.02) {
      sim.tick(sim.fallen ? [false, false, false] : [keys.up, keys.left, keys.right]);
      const [x, y] = sim.pos();
      trail.add(x, y);
      acc -= 0.02;
    }
    // camera follows the sled; you can still orbit around it with the mouse / a finger
    const [x, y] = sim.pos(), dx = x - lastPos[0], dy = y - lastPos[1];
    camera.position.x += dx; camera.position.y += dy;
    controls.target.x += dx; controls.target.y += dy;
    lastPos = [x, y];
    sun.position.set(x + 1.5, y - 1, 3); sun.target.position.set(x, y, 0);
    controls.update();
    update();
    renderer.render(scene, camera);

    const yaw = sim.yaw(), deg = (a) => Math.round((a * 180) / Math.PI);
    drawMap($('map'), trail.points(), yaw, sim.state === 'crawl' ? sim.yawTarget : yaw);
    const mode = sim.fallen ? 'tipped over' : sim.state === 'parked' ? 'parked'
      : keys.left !== keys.right ? (keys.up ? 'curving' : 'spinning') : 'crawling';
    $('hud').textContent = `${mode} · heading ${deg(yaw)}° · ${(Math.hypot(x, y) * 100).toFixed(0)} cm from start`;
    $('hint').hidden = keys.up || keys.left || keys.right || sim.state === 'crawl';
    $('btn-reset').hidden = !sim.fallen;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

main().catch((e) => { status('Could not start the sim: ' + e.message); console.error(e); });
