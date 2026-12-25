// 3D stage: scroll-driven explode, camera choreography, labels, Explore mode.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s) => document.querySelector(s);
const canvas = $('#stage'), labelsEl = $('#labels'), leaders = $('#leaders'), scrolly = $('#scrolly');
const loader = $('#loader'), loadpct = $('#loadpct'), loadbar = $('#loadbar');
const ready = () => { loader.classList.add('done'); document.body.classList.add('ready'); };
const fail = (msg) => {
  loader.querySelector('.loader-title').textContent = msg;
  document.body.classList.add('no-webgl');
  canvas.hidden = true;
  setTimeout(ready, 1400);
};

/* ---------------------------------------------------------- quality tier */
const qp = new URLSearchParams(location.search).get('tier');
const coarse = matchMedia('(pointer: coarse)').matches;
const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 8;
let tier = qp !== null ? +qp : (coarse || innerWidth < 800 || cores <= 4 || mem <= 4) ? (coarse && cores <= 4 ? 0 : 1) : 2;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: tier < 2, powerPreference: 'high-performance' });
} catch (e) {
  fail('3D is unavailable in this browser');
  throw e;
}
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.02, 60);

// backdrop: soft radial sea-dark gradient
{
  const c = document.createElement('canvas');
  c.width = 32; c.height = 512;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#102a3c'); gr.addColorStop(0.55, '#0a1b27'); gr.addColorStop(1, '#040b11');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  scene.background = t;
}
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
scene.environmentIntensity = 0.7;
scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x0d1a22, 0.55));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.1);
sun.position.set(1.6, 3.2, 1.4);
sun.shadow.camera.left = sun.shadow.camera.bottom = -1.3;
sun.shadow.camera.right = sun.shadow.camera.top = 1.3;
sun.shadow.camera.near = 0.5; sun.shadow.camera.far = 8;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.01;
scene.add(sun);
const rim = new THREE.DirectionalLight(0x8fc0ff, 1.4);
rim.position.set(-2.5, 1.4, -2.2);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xffd6a8, 0.35);
fill.position.set(-1, 0.4, 2.5);
scene.add(fill);

/* ---------------------------------------------------------- water + contact shadow */
const radial = (stops) => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
};
function waterNormals() {
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N);
  const h = (x, y) => {
    let v = 0;
    for (let k = 1; k <= 5; k++) {
      const f = k * 2, a = 1 / k;
      v += a * Math.sin((x * f + y * (k % 3)) * Math.PI * 2 / N + k) + a * Math.cos((y * f - x * (k % 2)) * Math.PI * 2 / N + k * 1.7);
    }
    return v;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
    const len = Math.hypot(dx, dy, 6);
    const i = (y * N + x) * 4;
    img.data[i] = (dx / len * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / len * 0.5 + 0.5) * 255; img.data[i + 2] = (6 / len * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 5);
  return t;
}
const water = new THREE.Mesh(
  new THREE.CircleGeometry(3.4, 96),
  new THREE.MeshPhysicalMaterial({
    color: 0x0f3a4c, roughness: 0.16, metalness: 0, transparent: true, opacity: 0.72, depthWrite: false,
    alphaMap: radial([[0, '#fff'], [0.5, '#ccc'], [1, '#000']]), normalMap: waterNormals(), normalScale: new THREE.Vector2(0.35, 0.35),
    clearcoat: 0, envMapIntensity: 0.35, specularIntensity: 0.25,
  })
);
water.rotation.x = -Math.PI / 2;
water.renderOrder = 2;
scene.add(water);
const contact = new THREE.Mesh(
  new THREE.PlaneGeometry(2.2, 0.9),
  new THREE.MeshBasicMaterial({ map: radial([[0, 'rgba(0,0,0,.85)'], [0.45, 'rgba(0,0,0,.4)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false, opacity: 0 })
);
contact.rotation.x = -Math.PI / 2;
scene.add(contact);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: 0.0, transparent: true }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

/* ---------------------------------------------------------- explode plan */
// direction (glTF units), scroll window [start, end], optional fade-to opacity
const PLAN = {
  sails:   { d: [0, 1.25, 0], s: [0.10, 0.24], fade: 0 },
  rig:     { d: [0, 1.05, 0], s: [0.12, 0.27], fade: 0 },
  spar:    { d: [0, 0.36, 0], s: [0.30, 0.42] },
  hullfit: { d: [0, 0, 0],    s: [0.44, 0.52], fade: 0 },
  gundeck: { d: [0, 0.18, 0], s: [0.46, 0.56], fade: 0.2 },
  hullP:   { d: [0, 0, -0.44], s: [0.46, 0.60], fade2: { s: [0.63, 0.71], to: 0.1 } },
  hullS:   { d: [0, 0, 0.44],  s: [0.46, 0.60], fade2: { s: [0.63, 0.71], to: 0.1 } },
  gunsP:   { d: [0, 0, -0.27], s: [0.62, 0.72] },
  gunsS:   { d: [0, 0, 0.27],  s: [0.62, 0.72] },
  fireP:   { d: [0, 0.02, -0.11], s: [0.66, 0.76] },
  fireS:   { d: [0, 0.02, 0.11],  s: [0.66, 0.76] },
  drive:   { d: [-0.22, -0.07, 0], s: [0.84, 0.93] },
  core:    { d: [0, 0, 0], s: [0, 1] },
};
const XRAY = new Set(['hullP', 'hullS', 'spar', 'gundeck', 'hullfit']);
const B = (x, y, z) => new THREE.Vector3(x, z, -y); // Blender -> glTF
const LABELS = [
  { t: 'Copper sheathing', s: '8 × 27 mm plates', g: 'hullS', p: B(-0.15, -0.11, -0.08), r: [0.0, 0.08] },
  { t: 'Fighting sails', s: 'cosmetic, lift off', g: 'sails', p: B(0.02, 0, 0.62), r: [0.0, 0.08] },
  { t: 'Spar deck', s: '12 magnets', g: 'spar', p: B(0.12, 0.05, 0.09), r: [0.36, 0.46] },
  { t: 'Brass loading caps', s: 'flush, magnet-held', g: 'spar', p: B(-0.05, 0.12, 0.09), r: [0.36, 0.46] },
  { t: 'Scale gun', s: 'printed shell', g: 'gunsS', p: B(0.189, -0.1361, 0.0656), r: [0.64, 0.82] },
  { t: 'Gravity magazine', s: '12 × 3/16 in balls', g: 'fireS', p: B(0.0003, -0.0702, 0.072), r: [0.64, 0.82] },
  { t: 'Drop chamber', s: '6061 block', g: 'fireS', p: B(0.0003, -0.0702, 0.0255), r: [0.64, 0.82] },
  { t: 'Solenoid ×30', s: '12 V · 2 mm orifice', g: 'fireS', p: B(-0.1884, -0.0668, 0.0102), r: [0.64, 0.82] },
  { t: 'Manifold rail', s: '3/16 in brass · 15 stubs', g: 'fireS', p: B(-0.3142, -0.0581, -0.0047), r: [0.64, 0.82] },
  { t: 'CO2 · 9 oz', s: 'regulated to 80 psi', g: 'core', p: B(0.22, 0, -0.03), r: [0.52, 0.64] },
  { t: 'Regulator + PRV', s: '40–120 psi · 150 psi relief', g: 'core', p: B(-0.03, 0, 0.026), r: [0.52, 0.64] },
  { t: 'ESP32 fire control', s: '30 MOSFET channels', g: 'core', p: B(-0.165, 0, -0.004), r: [0.52, 0.64] },
  { t: 'Lead ballast', s: '12.7 kg in the keel', g: 'core', p: B(0.33, 0, -0.117), r: [0.52, 0.64] },
  { t: 'LiPo 3S ×2', s: '5000 mAh', g: 'core', p: B(-0.09, -0.035, -0.088), r: [0.86, 1] },
  { t: 'Brushless motors', s: 'water-cooled', g: 'core', p: B(-0.39, -0.03, -0.08), r: [0.86, 1] },
  { t: 'Hidden props', s: '35 mm counter-rotating', g: 'drive', p: B(-0.546, -0.032, -0.121), r: [0.86, 1] },
  { t: 'Rudder', s: 'servo + tiller', g: 'drive', p: B(-0.60, 0, -0.03), r: [0.86, 1] },
];
// camera keyframes: progress -> azimuth, elevation, radius, target
const KEYS = [
  { p: 0.00, az: -0.78, el: 0.15, r: 4.1, t: [0.0, 0.5, 0] },
  { p: 0.22, az: -0.40, el: 0.30, r: 3.35, t: [0.0, 0.50, 0] },
  { p: 0.40, az: 0.05, el: 0.52, r: 2.9, t: [-0.05, 0.22, 0] },
  { p: 0.58, az: 0.50, el: 0.66, r: 2.45, t: [0.0, 0.04, 0] },
  { p: 0.75, az: 0.62, el: 0.98, r: 1.75, t: [0.02, 0.0, 0.04] },
  { p: 0.92, az: 2.3, el: 0.22, r: 1.55, t: [-0.62, -0.05, 0] },
  { p: 1.00, az: 2.45, el: 0.25, r: 1.65, t: [-0.62, -0.05, 0] },
];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const smooth = (x) => x * x * (3 - 2 * x);
const win = (p, a, b) => ease(clamp01((p - a) / (b - a)));
const groups = {};

/* ---------------------------------------------------------- post-processing */
let composer = null, gtao = null, bloom = null;
function configure() {
  const dpr = Math.min(devicePixelRatio, [1, 1.5, 2][tier]);
  renderer.setPixelRatio(dpr);
  renderer.shadowMap.enabled = tier > 0;
  sun.castShadow = tier > 0;
  sun.shadow.mapSize.set(tier === 2 ? 2048 : 1024, tier === 2 ? 2048 : 1024);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => (m.needsUpdate = true)); });
  if (composer) { composer.dispose(); composer = null; gtao = null; bloom = null; }
  if (tier > 0) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    if (tier === 2) {
      gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
      gtao.updateGtaoMaterial({ radius: 0.09, distanceExponent: 1.5, thickness: 0.4, scale: 1.1, samples: 12 });
      gtao.updatePdMaterial({ samples: 12, radius: 6 });
      gtao.blendIntensity = 0.9;
      composer.addPass(gtao);
    }
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.18, 0.45, 1.35);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }
  resize();
}

/* ---------------------------------------------------------- load */
let shipBox = null;
new GLTFLoader().load('assets/ship.glb', (gltf) => {
  const root = gltf.scene;
  root.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    if (!o.name || !o.name.startsWith('GRP_')) return;
    const key = o.name.slice(4).split('.')[0];
    const mats = [];
    o.traverse((m) => {
      if (!m.isMesh) return;
      m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
      [].concat(m.material).forEach((x) => { x.side = THREE.DoubleSide; x.envMapIntensity = 1; mats.push({ m: x, o: x.opacity, t: x.transparent }); });
    });
    groups[key] = { obj: o, base: o.position.clone(), mats, plan: PLAN[key] || PLAN.spar };
  });
  scene.add(root);
  shipBox = new THREE.Box3().setFromObject(root);
  const keel = shipBox.min.y;
  contact.position.y = keel + 0.002;
  ground.position.y = keel;
  for (const l of LABELS) {
    const d = document.createElement('div');
    d.className = 'lbl';
    d.innerHTML = '<span></span><small></small>';
    d.firstChild.textContent = l.t;
    d.lastChild.textContent = l.s;
    labelsEl.appendChild(d);
    l.el = d;
    l.line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    l.dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    l.dot.setAttribute('r', 3);
    leaders.append(l.line, l.dot);
  }
  configure();
  for (const b of document.querySelectorAll('#exploreBtn, #exploreBtn2')) b.disabled = false;
  ready();
  requestAnimationFrame(tick);
}, (e) => {
  // e.total is the compressed size but e.loaded counts unpacked bytes, so use the real file size
  const k = Math.min(1, e.loaded / 7619296);
  loadpct.textContent = Math.round(k * 100);
  loadbar.style.transform = `scaleX(${k})`;
}, (err) => { console.error(err); fail('The 3D model could not be loaded'); });

/* ---------------------------------------------------------- layout */
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  if (composer) composer.setSize(w, h);
  camera.aspect = w / h;
  if (w > 1000 && !exploring) camera.setViewOffset(w, h, -Math.round(w * heroShift()), 0, w, h);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  leaders.setAttribute('viewBox', `0 0 ${w} ${h}`);
}
addEventListener('resize', resize);

const heroShift = () => 0.2;

function progress() {
  const r = scrolly.getBoundingClientRect();
  return clamp01(-r.top / Math.max(1, r.height - innerHeight));
}

/* ---------------------------------------------------------- explore mode */
const ui = $('#exploreUi'), range = $('#explodeRange'), xrayBtn = $('#xrayBtn'), labelsBtn = $('#labelsBtn');
let exploring = false, controls = null, xray = false, showLabels = true, explodeTarget = 0.62, explode = 0.62;
const savedCam = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
function enterExplore() {
  if (exploring || !shipBox) return;
  exploring = true;
  document.body.classList.add('exploring', 'locked');
  ui.hidden = false;
  explode = explodeTarget = clamp01(smoothP < 0.05 ? 0.62 : smoothP);
  range.value = Math.round(explodeTarget * 1000);
  resize();
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reduceMotion;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.6; controls.maxDistance = 6;
  controls.maxPolarAngle = Math.PI * 0.92;
  lookTarget.set(0, 0.12, 0);
  camera.position.set(2.6 * Math.cos(0.55) * Math.cos(0.7), 0.12 + 2.6 * Math.sin(0.55), 2.6 * Math.cos(0.55) * Math.sin(0.7));
  camera.lookAt(lookTarget);
  controls.target.copy(lookTarget);
  controls.update();
  $('#exploreClose').focus();
}
function exitExplore() {
  if (!exploring) return;
  exploring = false;
  controls.dispose(); controls = null;
  document.body.classList.remove('exploring', 'locked');
  ui.hidden = true;
  setXray(false);
  resize();
  $('#exploreBtn').focus();
}
function setXray(on) {
  xray = on;
  xrayBtn.setAttribute('aria-pressed', on);
}
for (const b of document.querySelectorAll('#exploreBtn, #exploreBtn2')) b.addEventListener('click', enterExplore);
$('#exploreClose').addEventListener('click', exitExplore);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && exploring) exitExplore(); });
range.addEventListener('input', () => (explodeTarget = range.value / 1000));
xrayBtn.addEventListener('click', () => setXray(!xray));
labelsBtn.addEventListener('click', () => { showLabels = !showLabels; labelsBtn.setAttribute('aria-pressed', showLabels); });
$('#reassembleBtn').addEventListener('click', () => { explodeTarget = 0; range.value = 0; });

/* ---------------------------------------------------------- frame */
const lookTarget = new THREE.Vector3();
const tmp = new THREE.Vector3();
let smoothP = 0, last = performance.now(), slow = 0, frames = 0, lastDowngrade = 0;

function applyExplode(s, t) {
  for (const g of Object.values(groups)) {
    const plan = g.plan;
    const k = win(s, plan.s[0], plan.s[1]);
    g.obj.position.set(g.base.x + plan.d[0] * k, g.base.y + plan.d[1] * k, g.base.z + plan.d[2] * k);
    let op = plan.fade !== undefined ? 1 - (1 - plan.fade) * k : 1;
    if (plan.fade2 && !exploring) op *= 1 - (1 - plan.fade2.to) * win(s, plan.fade2.s[0], plan.fade2.s[1]);
    if (xray && XRAY.has(g.obj.name.slice(4).split('.')[0])) op = Math.min(op, 0.14);
    g.obj.visible = op > 0.01;
    for (const x of g.mats) {
      const o = op * (x.o ?? 1);
      x.m.opacity = o;
      x.m.transparent = o < 0.999 || x.t;
      x.m.depthWrite = o > 0.6;
    }
  }
  const wk = 1 - win(s, 0.1, 0.3);
  water.material.opacity = 0.72 * wk;
  water.visible = wk > 0.01;
  if (!reduceMotion) water.material.normalMap.offset.set(t * 0.00002, t * 0.000013);
  contact.material.opacity = 0.55 * (1 - wk);
  ground.material.opacity = 0.35 * (1 - wk);
}

function cameraAt(s, t) {
  let i = 0;
  while (i < KEYS.length - 2 && s > KEYS[i + 1].p) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const k = smooth(clamp01((s - a.p) / (b.p - a.p)));
  const L = (x, y) => x + (y - x) * k;
  const drift = reduceMotion ? 0 : Math.sin(t * 0.00012) * 0.08 * (1 - s);
  const az = L(a.az, b.az) + drift, el = L(a.el, b.el);
  let rad = L(a.r, b.r);
  if (camera.aspect < 1) rad *= 1 + (1 - camera.aspect) * 0.9;
  lookTarget.set(L(a.t[0], b.t[0]), L(a.t[1], b.t[1]), L(a.t[2], b.t[2]));
  if (camera.aspect < 1) lookTarget.y -= 0.8 * (1 - smooth(clamp01(s / 0.3)));
  camera.position.set(
    lookTarget.x + rad * Math.cos(el) * Math.cos(az),
    lookTarget.y + rad * Math.sin(el),
    lookTarget.z + rad * Math.cos(el) * Math.sin(az)
  );
  camera.lookAt(lookTarget);
}

function labelAlpha(l, s) {
  const g = groups[l.g];
  if (!g || !g.obj.visible) return 0;
  if (exploring) return showLabels ? Math.min(win(s, l.r[0] - 0.05, l.r[0]), l.r[1] >= 1 ? 1 : 1 - win(s, l.r[1] + 0.04, l.r[1] + 0.1)) : 0;
  const a = win(s, l.r[0], l.r[0] + 0.04);
  return l.r[1] >= 1 ? a : Math.min(a, 1 - win(s, l.r[1] - 0.03, l.r[1]));
}

function drawLabels(s) {
  const w = innerWidth, h = innerHeight, cx = w * (w > 1000 && !exploring ? 0.66 : 0.5);
  const live = [];
  for (const l of LABELS) {
    if (!l.el) continue;
    let a = labelAlpha(l, s);
    if (a > 0.01) {
      tmp.copy(l.p).applyMatrix4(groups[l.g].obj.matrixWorld).project(camera);
      if (tmp.z > 1 || Math.abs(tmp.x) > 1.1 || Math.abs(tmp.y) > 1.1) a = 0;
      l.ax = (tmp.x * 0.5 + 0.5) * w; l.ay = (-tmp.y * 0.5 + 0.5) * h;
    }
    l.a = a;
    if (a > 0.01) live.push(l); else hideLabel(l);
  }
  const small = w < 700;
  const textRight = !exploring && w > 1000 ? (document.querySelector('.chapter.on')?.getBoundingClientRect().right ?? 0) + 24 : 0;
  for (const l of live) if ((l.ax < cx ? -1 : 1) < 0 && l.ax - 250 < textRight) l.forceRight = true; else l.forceRight = false;
  const off = small ? 34 : 70;
  for (const side of [-1, 1]) {
    const set = live.filter((l) => (l.forceRight ? 1 : l.ax < cx ? -1 : 1) === side).sort((p, q) => p.ay - q.ay);
    let prev = -Infinity;
    for (const l of set) {
      l.side = side;
      l.ly = Math.max(l.ay - (small ? 30 : 46), prev + (small ? 26 : 44));
      prev = l.ly;
    }
    // pull the block back on screen if it ran off the bottom
    const over = set.length ? set[set.length - 1].ly - (h - 40) : 0;
    if (over > 0) set.forEach((l) => (l.ly -= over));
  }
  for (const l of live) {
    const ex = l.ax + l.side * off, lx = ex + l.side * 6;
    l.el.style.opacity = l.a.toFixed(3);
    l.el.style.transform = `translate(${lx.toFixed(1)}px, ${l.ly.toFixed(1)}px) translate(${l.side < 0 ? -100 : 0}%, -50%)`;
    const elbow = l.ax + l.side * Math.min(off * 0.45, Math.abs(l.ly - l.ay));
    l.line.setAttribute('points', `${l.ax.toFixed(1)},${l.ay.toFixed(1)} ${elbow.toFixed(1)},${l.ly.toFixed(1)} ${ex.toFixed(1)},${l.ly.toFixed(1)}`);
    l.line.setAttribute('opacity', l.a.toFixed(3));
    l.dot.setAttribute('cx', l.ax.toFixed(1)); l.dot.setAttribute('cy', l.ay.toFixed(1));
    l.dot.setAttribute('opacity', l.a.toFixed(3));
  }
}
function hideLabel(l) {
  if (l.shown === false) return;
  l.el.style.opacity = 0; l.line.setAttribute('opacity', 0); l.dot.setAttribute('opacity', 0);
  l.shown = false;
}

function tick(time) {
  requestAnimationFrame(tick);
  const r = scrolly.getBoundingClientRect();
  const visible = exploring || r.bottom > innerHeight * 0.25;
  if (!visible || document.hidden) { last = time; return; }
  for (const l of LABELS) l.shown = true;

  let s;
  if (exploring) {
    explode += (explodeTarget - explode) * (reduceMotion ? 1 : 0.1);
    s = explode;
    controls.update();
  } else {
    const p = progress();
    smoothP += (p - smoothP) * (reduceMotion ? 1 : 0.12);
    s = smoothP;
    cameraAt(s, time);
  }
  applyExplode(s, time);
  if (composer) composer.render(); else renderer.render(scene, camera);
  drawLabels(s);

  // adaptive quality: drop a tier if frames stay slow
  const dt = time - last; last = time;
  if (dt < 200) { frames++; if (dt > 28) slow++; }
  if (frames >= 90) {
    if (slow > 45 && tier > 0 && time - lastDowngrade > 3000 && qp === null) { tier--; lastDowngrade = time; configure(); }
    frames = slow = 0;
  }
}
