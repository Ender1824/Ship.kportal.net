import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = document.getElementById('stage');
const labelsEl = document.getElementById('labels');
const scrolly = document.getElementById('scrolly');
const loader = document.getElementById('loader');
const loadpct = document.getElementById('loadpct');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x1a2a33, 0.8));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.set(2, 4, -3);
scene.add(sun);
const rim = new THREE.DirectionalLight(0x9fc7ff, 1.0);
rim.position.set(-3, 2, 3);
scene.add(rim);

// translucent water plane that drains away as the ship comes apart
const fadeCanvas = document.createElement('canvas');
fadeCanvas.width = fadeCanvas.height = 256;
{
  const c = fadeCanvas.getContext('2d');
  const gr = c.createRadialGradient(128, 128, 10, 128, 128, 128);
  gr.addColorStop(0, '#fff');
  gr.addColorStop(0.55, '#bbb');
  gr.addColorStop(1, '#000');
  c.fillStyle = gr;
  c.fillRect(0, 0, 256, 256);
}
const water = new THREE.Mesh(
  new THREE.CircleGeometry(3.2, 64),
  new THREE.MeshPhysicalMaterial({ color: 0x1b4a5c, roughness: 0.12, metalness: 0.0, transparent: true, opacity: 0.6,
    depthWrite: false, alphaMap: new THREE.CanvasTexture(fadeCanvas) })
);
water.rotation.x = -Math.PI / 2;
scene.add(water);

// Blender (x, y, z) -> glTF (x, z, -y)
const B = (x, y, z) => new THREE.Vector3(x, z, -y);

// explode plan: direction (glTF units), scroll window [start, end], optional fade
const PLAN = {
  sails:   { d: [0, 1.25, 0], s: [0.08, 0.24], fade: 0 },
  rig:     { d: [0, 1.05, 0], s: [0.10, 0.28], fade: 0 },
  spar:    { d: [0, 0.34, 0], s: [0.30, 0.46] },
  hullfit: { d: [0, 0, 0],    s: [0.34, 0.46], fade: 0 },
  gundeck: { d: [0, 0.17, 0], s: [0.38, 0.52], fade: 0.25 },
  hullP:   { d: [0, 0, -0.42], s: [0.40, 0.58] },
  hullS:   { d: [0, 0, 0.42],  s: [0.40, 0.58] },
  gunsP:   { d: [0, 0, -0.27], s: [0.50, 0.66] },
  gunsS:   { d: [0, 0, 0.27],  s: [0.50, 0.66] },
  fireP:   { d: [0, 0.02, -0.11], s: [0.56, 0.70] },
  fireS:   { d: [0, 0.02, 0.11],  s: [0.56, 0.70] },
  drive:   { d: [-0.22, -0.07, 0], s: [0.80, 0.92] },
  core:    { d: [0, 0, 0], s: [0, 1] },
};

const LABELS = [
  { t: 'Copper sheathing · 8 × 27 mm plates', g: 'hullS', p: B(-0.15, -0.11, -0.08), r: [0.0, 0.07] },
  { t: 'Fighting sails', g: 'sails', p: B(0.02, 0, 0.62), r: [0.0, 0.07] },
  { t: 'Spar deck · magnet-held', g: 'spar', p: B(0.12, 0.05, 0.09), r: [0.44, 0.56] },
  { t: 'Scale gun (printed shell)', g: 'gunsP', p: B(0.189, 0.1361, 0.0656), r: [0.62, 0.82] },
  { t: 'Gravity magazine · 12 BBs', g: 'fireP', p: B(0.0003, 0.0702, 0.072), r: [0.62, 0.82] },
  { t: 'Drop chamber', g: 'fireP', p: B(0.0003, 0.0702, 0.0255), r: [0.62, 0.82] },
  { t: 'Solenoid valve ×30', g: 'fireP', p: B(-0.1884, 0.0668, 0.0102), r: [0.62, 0.82] },
  { t: 'Manifold rail', g: 'fireP', p: B(-0.3142, 0.0581, -0.0047), r: [0.62, 0.82] },
  { t: 'CO2 bottle · regulated', g: 'core', p: B(0.22, 0, -0.03), r: [0.62, 0.82] },
  { t: 'Regulator + relief valve', g: 'core', p: B(-0.03, 0, 0.026), r: [0.62, 0.82] },
  { t: 'ESP32 fire control', g: 'core', p: B(-0.165, 0, -0.004), r: [0.62, 0.82] },
  { t: 'LiPo batteries', g: 'core', p: B(-0.09, -0.035, -0.088), r: [0.82, 1] },
  { t: 'Lead ballast 12.7 kg', g: 'core', p: B(0.33, 0, -0.117), r: [0.82, 1] },
  { t: 'Brushless motors', g: 'core', p: B(-0.39, -0.03, -0.08), r: [0.82, 1] },
  { t: 'Hidden 35 mm props', g: 'drive', p: B(-0.546, -0.032, -0.121), r: [0.82, 1] },
  { t: 'Rudder', g: 'drive', p: B(-0.60, 0, -0.03), r: [0.82, 1] },
];

const groups = {};
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const win = (p, a, b) => ease(clamp01((p - a) / (b - a)));

new GLTFLoader().load('assets/ship.glb', (gltf) => {
  const root = gltf.scene;
  root.traverse((o) => {
    if (o.name && o.name.startsWith('GRP_')) {
      const key = o.name.slice(4);
      const mats = [];
      o.traverse((m) => {
        if (m.isMesh) {
          m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
          (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => { x.side = THREE.DoubleSide; mats.push(x); });
        }
      });
      groups[key] = { obj: o, base: o.position.clone(), mats };
    }
  });
  scene.add(root);
  for (const l of LABELS) {
    const el = document.createElement('div');
    el.className = 'lbl';
    el.textContent = l.t;
    labelsEl.appendChild(el);
    l.el = el;
  }
  loader.classList.add('done');
  resize();
  requestAnimationFrame(tick);
}, (e) => {
  if (e.total) loadpct.textContent = Math.round((e.loaded / e.total) * 100) + '%';
}, (err) => {
  loader.querySelector('span').textContent = 'Could not load the 3D model';
  console.error(err);
});

function progress() {
  const r = scrolly.getBoundingClientRect();
  return clamp01(-r.top / Math.max(1, r.height - window.innerHeight));
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // on wide screens push the ship right of the text column
  if (w > 900) camera.setViewOffset(w, h, -Math.round(w * 0.16), 0, w, h);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

const target = new THREE.Vector3();
const tmp = new THREE.Vector3();
let smoothP = 0;

function tick(time) {
  requestAnimationFrame(tick);
  const r = scrolly.getBoundingClientRect();
  if (r.bottom < -window.innerHeight * 0.5) return;       // stage is covered by the video section
  const p = progress();
  smoothP += (p - smoothP) * (reduceMotion ? 1 : 0.18);
  const s = smoothP;

  for (const [key, g] of Object.entries(groups)) {
    const plan = PLAN[key];
    if (!plan) continue;
    const k = win(s, plan.s[0], plan.s[1]);
    g.obj.position.set(g.base.x + plan.d[0] * k, g.base.y + plan.d[1] * k, g.base.z + plan.d[2] * k);
    if (plan.fade !== undefined) {
      const op = 1 - (1 - plan.fade) * k;
      g.obj.visible = op > 0.01;
      for (const m of g.mats) { m.transparent = op < 0.999; m.opacity = op; m.depthWrite = op > 0.6; }
    }
  }
  water.material.opacity = 0.6 * (1 - win(s, 0.12, 0.34));
  water.visible = water.material.opacity > 0.01;

  // camera: wide 3/4 bow view of the whole ship -> high quarter view into the opened hull
  const drift = reduceMotion ? 0 : Math.sin(time * 0.00015) * 0.12 * (1 - s);
  const az = -0.75 + 1.45 * ease(s) + drift;
  const el = 0.14 + 0.50 * win(s, 0.05, 0.6) - 0.08 * win(s, 0.7, 1);
  const rad = 3.7 - 1.25 * win(s, 0.05, 0.62) + 0.55 * win(s, 0.62, 0.9);
  target.set(0.02 - 0.12 * win(s, 0.75, 1), 0.52 - 0.52 * win(s, 0.05, 0.5), 0);
  camera.position.set(
    target.x + rad * Math.cos(el) * Math.cos(az),
    target.y + rad * Math.sin(el),
    target.z + rad * Math.cos(el) * Math.sin(az)
  );
  camera.lookAt(target);
  renderer.render(scene, camera);

  // labels
  const w = window.innerWidth, h = window.innerHeight;
  for (const l of LABELS) {
    const g = groups[l.g];
    let a = 0;
    if (g && g.obj.visible) {
      a = Math.min(win(s, l.r[0], l.r[0] + 0.04), 1 - win(s, l.r[1] - 0.02, l.r[1]));
      if (l.r[1] >= 1) a = win(s, l.r[0], l.r[0] + 0.04);
    }
    if (a > 0.01) {
      tmp.copy(l.p).applyMatrix4(g.obj.matrixWorld).project(camera);
      if (tmp.z > 1) a = 0;
      l.el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * w}px, ${(-tmp.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`;
    }
    l.el.style.opacity = a.toFixed(3);
  }
}

// start the clip when it scrolls into view (muted, so browsers allow it)
const video = document.getElementById('battle');
if (video && !reduceMotion && 'IntersectionObserver' in window) {
  new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) video.play().catch(() => {});
      else video.pause();
    }
  }, { threshold: 0.4 }).observe(video);
}
