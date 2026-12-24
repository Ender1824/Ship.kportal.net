// Page UI that works without WebGL: nav state, mechanism diagrams, charts, film, gallery.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const onView = (node, fn, opts = { threshold: 0.15 }) => {
  if (!node) return;
  if (!('IntersectionObserver' in window)) return fn(true);
  new IntersectionObserver((es) => es.forEach((e) => fn(e.isIntersecting)), opts).observe(node);
};

/* ---------------------------------------------------------- nav, rail, chapters */
const scrolly = $('#scrolly');
const chapters = $$('.chapter');
const railLinks = $$('#rail a');
const navLinks = $$('.topbar ul a');
const sections = navLinks.map((a) => $(a.getAttribute('href')));
function onScroll() {
  const y = scrollY, vh = innerHeight;
  document.body.classList.toggle('nav-solid', y > 40);
  const r = scrolly.getBoundingClientRect();
  document.body.classList.toggle('in-scrolly', r.top < vh * 0.5 && r.bottom > vh * 0.5);
  document.body.classList.toggle('past-stage', r.bottom < vh * 0.25);
  let cur = -1, best = Infinity;
  chapters.forEach((c, i) => {
    const b = c.getBoundingClientRect();
    const d = Math.abs(b.top + b.height / 2 - vh / 2);
    if (d < best) { best = d; cur = i; }
  });
  chapters.forEach((c, i) => c.classList.toggle('on', i === cur));
  railLinks.forEach((a, i) => a.classList.toggle('on', i === cur));
  let sec = -1;
  sections.forEach((s, i) => { if (s && s.getBoundingClientRect().top < vh * 0.4) sec = i; });
  navLinks.forEach((a, i) => a.classList.toggle('on', i === sec));
}
addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', onScroll);
onScroll();

/* ---------------------------------------------------------- data */
const sim = JSON.parse($('#simData').textContent);
const fallbackGun = JSON.parse($('#gunFallback').textContent);
const gunPromise = fetch('assets/data/gun.json', { cache: 'no-cache' })
  .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
  .catch(() => fallbackGun);

/* ---------------------------------------------------------- count-up */
$$('.count').forEach((n) => {
  const to = parseFloat(n.dataset.to), dec = +(n.dataset.dec || 0);
  if (reduceMotion) return;
  let done = false;
  onView(n, (vis) => {
    if (!vis || done) return;
    done = true;
    const t0 = performance.now();
    const step = (t) => {
      const k = clamp((t - t0) / 1400, 0, 1);
      n.textContent = (to * (1 - Math.pow(1 - k, 4))).toFixed(dec);
      if (k < 1) requestAnimationFrame(step);
    };
    n.textContent = (0).toFixed(dec);
    requestAnimationFrame(step);
  }, { threshold: 0.6 });
});

/* ---------------------------------------------------------- A: anatomy hover */
const anatomy = $('#anatomySvg');
function hotPart(id) {
  $$('#parts > li').forEach((li) => li.classList.toggle('hot', li.dataset.part === id));
  if (anatomy) {
    anatomy.classList.toggle('has-hot', !!id);
    $$('[data-part]', anatomy).forEach((g) => g.classList.toggle('hot', g.dataset.part === id));
  }
}
$$('#parts > li').forEach((li) => {
  li.tabIndex = 0;
  li.addEventListener('pointerenter', () => hotPart(li.dataset.part));
  li.addEventListener('focus', () => hotPart(li.dataset.part));
  li.addEventListener('pointerleave', () => hotPart(null));
  li.addEventListener('blur', () => hotPart(null));
});
if (anatomy) $$('.apart, .callouts g', anatomy).forEach((g) => {
  g.addEventListener('pointerenter', () => hotPart(g.dataset.part));
  g.addEventListener('pointerleave', () => hotPart(null));
});

/* ---------------------------------------------------------- B: firing cycle */
gunPromise.then((gun) => {
  const svg = $('#reloadSvg');
  if (!svg) return;
  const tr = gun.pressure_trace;
  const sample = (arr, ms) => {
    const t = tr.t_ms;
    if (ms <= t[0]) return arr[0];
    for (let i = 1; i < t.length; i++) if (t[i] >= ms) return lerp(arr[i - 1], arr[i], (ms - t[i - 1]) / (t[i] - t[i - 1] || 1));
    return arr[arr.length - 1];
  };
  const exitMs = gun.summary.exit_ms || 8.7, dwell = gun.summary.dwell_ms || 10;
  const liner = 150;
  const stack = $('#stack', svg), bb = $('#bbShot', svg), gas = $('#gas', svg), puff = $('#puff', svg);
  const psiVal = $('#psiVal', svg), count = $('#roundCount', svg);
  const phases = $$('#phases li');
  const SP = 14, X0 = 196, Y0 = 202;
  let rounds = 12;
  function drawStack(n) {
    stack.replaceChildren();
    for (let k = 1; k < Math.min(n, 12); k++) el('circle', { cx: X0, cy: Y0 - SP * k, r: 7, fill: 'url(#gBB)' }, stack);
  }
  drawStack(rounds);
  // cycle timeline in seconds; each phase maps onto simulated milliseconds
  const P = [
    { a: 0.0, b: 0.8, ms: [0, 0] },
    { a: 0.8, b: 1.3, ms: [0, 3] },
    { a: 1.3, b: 1.8, ms: [3, 4] },
    { a: 1.8, b: 2.6, ms: [4, exitMs] },
    { a: 2.6, b: 3.2, ms: [exitMs, 14] },
    { a: 3.2, b: 4.0, ms: [14, 14] },
  ];
  const T = 4.6;
  const HOLD = [0.4, 1.2, 1.7, 2.3, 2.9, 3.75];
  let held = -1, t0 = performance.now(), running = false, lastPhase = -1, shotCounted = false;
  function render(tc) {
    let ph = P.findIndex((p) => tc >= p.a && tc < p.b);
    if (ph < 0) ph = 0;
    const p = P[ph], k = clamp((tc - p.a) / (p.b - p.a), 0, 1);
    const ms = lerp(p.ms[0], p.ms[1], k);
    if (ph !== lastPhase) {
      phases.forEach((li, i) => li.classList.toggle('on', i === ph));
      lastPhase = ph;
    }
    svg.classList.toggle('firing', ms > 0.5 && ms < dwell && ph >= 1 && ph <= 3);
    svg.classList.toggle('detent', ph === 2);
    let psi = ph >= 1 && ph <= 4 ? Math.max(0, sample(tr.chamber_psi, ms)) : 0;
    if (ph === 1) psi = 0;
    psiVal.textContent = psi.toFixed(0);
    let bx = X0, by = Y0, bo = 1;
    if (ph === 3 || ph === 4) {
      const pos = ph === 4 ? liner : sample(tr.bb_pos_mm, ms);
      bx = X0 + (pos / liner) * (690 - X0);
      bo = ph === 4 ? 0 : clamp(1 - (bx - 640) / 50, 0, 1);
    }
    let gw = 0, go = 1;
    if (ph === 1) gw = 30 * k;
    else if (ph === 2) gw = 30 + (X0 - 8 - 110 - 30) * k;
    else if (ph === 3) gw = bx - 8 - 110;
    else if (ph === 4) { gw = 570; go = 1 - k; }
    gas.setAttribute('width', Math.max(0, gw).toFixed(1));
    gas.setAttribute('opacity', (go * (ph === 2 ? 0.55 + 0.45 * k : 1)).toFixed(2));
    puff.setAttribute('opacity', ph === 3 && k > 0.85 ? '1' : ph === 4 ? (1 - k).toFixed(2) : '0');
    // drop: whole stack falls one ball
    let drop = 0;
    if (ph === 5) {
      if (!shotCounted) { rounds = rounds <= 1 ? 12 : rounds - 1; shotCounted = true; count.textContent = rounds; drawStack(rounds + 1); }
      drop = SP * Math.min(1, k * k * 1.6);
      bx = X0; by = Y0 - SP + drop; bo = 1;
    } else if (shotCounted && ph === 0) {
      shotCounted = false; drawStack(rounds);
    }
    stack.setAttribute('transform', `translate(0 ${drop.toFixed(2)})`);
    bb.setAttribute('cx', bx.toFixed(1));
    bb.setAttribute('cy', by.toFixed(1));
    bb.setAttribute('opacity', bo.toFixed(2));
  }
  function loop(now) {
    if (!running) return;
    const tc = held >= 0 ? HOLD[held] : ((now - t0) / 1000) % T;
    render(tc);
    requestAnimationFrame(loop);
  }
  phases.forEach((li, i) => li.querySelector('button').addEventListener('click', () => {
    if (held === i && !reduceMotion) { held = -1; t0 = performance.now() - HOLD[i] * 1000; }
    else held = i;
    phases.forEach((x, j) => x.querySelector('button').setAttribute('aria-pressed', j === held));
    if (reduceMotion) render(HOLD[held]);
  }));
  if (reduceMotion) { held = 0; render(HOLD[0]); return; }
  onView(svg, (vis) => {
    if (vis && !running) { running = true; requestAnimationFrame(loop); }
    else if (!vis) running = false;
  });
});

/* ---------------------------------------------------------- C: gas gauge */
{
  const needle = $('#gaugeNeedle');
  if (needle) needle.setAttribute('transform', `rotate(${-120 + (80 / 160) * 240} 329 150)`);
  if (reduceMotion) $('#gasSvg')?.classList.add('still');
}

/* ---------------------------------------------------------- charts */
const C_INK = '#ece6d6', C_MUTED = '#8a9097', C_BRASS = '#e2b25e', C_COPPER = '#d2793f', C_CYAN = '#5fd0ff';
let gradN = 0;
function niceTicks(min, max, n = 5) {
  const span = max - min || 1;
  const step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}
/**
 * Small-multiple line chart: panels stack vertically and share the x axis.
 * opts: { x, xLabel, xFmt, xMin, xMax, panels: [{ y, label, unit, fmt, min, max, h, color, area, extra(g, sx, sy) }],
 *         markers: [{ x, label }], highlight: x, tip(i) -> html, dots }
 */
const charts = new Map();
let rszT;
addEventListener('resize', () => { clearTimeout(rszT); rszT = setTimeout(() => charts.forEach((o, h) => lineChart(h, o)), 150); });
function lineChart(host, opts) {
  charts.set(host, opts);
  const W = Math.max(300, Math.round(host.clientWidth || 600)), L = 52, R = 18, T = 14, GAP = 30, B = 40;
  const panels = opts.panels;
  const H = T + panels.reduce((s, p) => s + (p.h || 200), 0) + GAP * (panels.length - 1) + B;
  const xs = opts.x;
  const xMin = opts.xMin ?? Math.min(...xs), xMax = opts.xMax ?? Math.max(...xs);
  const sx = (v) => L + ((v - xMin) / (xMax - xMin)) * (W - L - R);
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.aria || '', tabindex: 0 });
  const id = 'cg' + gradN++;
  const defs = el('defs', {}, svg);
  let top = T;
  const geo = [];
  panels.forEach((p, pi) => {
    const h = p.h || 200;
    const yMin = p.min ?? Math.min(0, ...p.y), yMax = p.max ?? Math.max(...p.y) * 1.08;
    const sy = (v) => top + h - ((v - yMin) / (yMax - yMin)) * h;
    const g = el('g', { class: 'ax' }, svg);
    for (const t of niceTicks(yMin, yMax, h > 150 ? 5 : 3)) {
      el('line', { x1: L, x2: W - R, y1: sy(t), y2: sy(t) }, g);
      el('text', { x: L - 8, y: sy(t) + 4, 'text-anchor': 'end' }, g).textContent = p.fmt ? p.fmt(t) : t;
    }
    el('line', { class: 'base', x1: L, x2: W - R, y1: top + h, y2: top + h }, g);
    el('text', { x: L, y: top - 2, class: 'ax-title' }, g).textContent = p.label + (p.unit ? ` (${p.unit})` : '');
    if (pi === panels.length - 1) {
      for (const t of niceTicks(xMin, xMax, 6)) {
        el('line', { x1: sx(t), x2: sx(t), y1: top + h, y2: top + h + 5, class: 'base' }, g);
        el('text', { x: sx(t), y: top + h + 18, 'text-anchor': 'middle' }, g).textContent = opts.xFmt ? opts.xFmt(t) : t;
      }
      el('text', { x: W - R, y: top + h + 34, 'text-anchor': 'end', class: 'ax-title' }, g).textContent = opts.xLabel;
    }
    const color = p.color || C_BRASS;
    const grad = el('linearGradient', { id: id + 'g' + pi, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': color, 'stop-opacity': 0.28 }, grad);
    el('stop', { offset: 1, 'stop-color': color, 'stop-opacity': 0 }, grad);
    const pts = xs.map((x, i) => `${sx(x).toFixed(1)},${sy(p.y[i]).toFixed(1)}`);
    if (p.extra) p.extra(svg, sx, sy, top, h);
    if (p.area !== false) el('path', { d: `M${sx(xs[0])},${sy(yMin)} L${pts.join(' L')} L${sx(xs[xs.length - 1])},${sy(yMin)} Z`, fill: `url(#${id}g${pi})` }, svg);
    el('path', { d: 'M' + pts.join(' L'), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', class: 'draw' }, svg);
    if (opts.dots) xs.forEach((x, i) => el('circle', { cx: sx(x), cy: sy(p.y[i]), r: x === opts.highlight ? 6 : 4, fill: x === opts.highlight ? color : '#0e2130', stroke: color, 'stroke-width': 2 }, svg));
    if (opts.highlight !== undefined) {
      const i = xs.indexOf(opts.highlight);
      if (i >= 0) {
        const ly = sy(p.y[i]) - top < 26 ? sy(p.y[i]) + 20 : sy(p.y[i]) - 10;
        const lbl = el('text', { x: sx(xs[i]) + 10, y: ly, class: 'pt-label' }, svg);
        lbl.textContent = (p.fmt ? p.fmt(p.y[i]) : p.y[i]) + (p.unit ? ' ' + p.unit : '');
      }
    }
    geo.push({ sy, top, h, p });
    top += h + GAP;
  });
  (opts.markers || []).forEach((m, mi) => {
    el('line', { x1: sx(m.x), x2: sx(m.x), y1: T, y2: top - GAP, class: 'marker' }, svg);
    el('text', { x: sx(m.x) + 6, y: T + 12 + mi * 15, class: 'marker-label' }, svg).textContent = m.label;
  });
  // hover layer
  const cross = el('g', { class: 'cross', opacity: 0 }, svg);
  const vline = el('line', { y1: T, y2: top - GAP }, cross);
  const dots = geo.map(() => el('circle', { r: 5 }, cross));
  const tip = document.createElement('div');
  tip.className = 'tip';
  host.replaceChildren(svg, tip);
  const show = (i) => {
    const x = sx(xs[i]);
    vline.setAttribute('x1', x); vline.setAttribute('x2', x);
    geo.forEach((g, k) => { dots[k].setAttribute('cx', x); dots[k].setAttribute('cy', g.sy(g.p.y[i])); });
    cross.setAttribute('opacity', 1);
    tip.innerHTML = opts.tip(i);
    const scale = svg.getBoundingClientRect().width / W;
    tip.style.left = clamp(x * scale, 70, svg.getBoundingClientRect().width - 70) + 'px';
    tip.style.top = geo[0].sy(geo[0].p.y[i]) * scale + 'px';
    tip.classList.add('show');
  };
  const hide = () => { cross.setAttribute('opacity', 0); tip.classList.remove('show'); };
  let cur = 0;
  const nearest = (px) => {
    let bi = 0, bd = Infinity;
    xs.forEach((x, i) => { const d = Math.abs(sx(x) - px); if (d < bd) { bd = d; bi = i; } });
    return bi;
  };
  svg.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect();
    cur = nearest(((e.clientX - r.left) / r.width) * W);
    show(cur);
  });
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('focus', () => show(cur));
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      cur = clamp(cur + (e.key === 'ArrowRight' ? 1 : -1) * (opts.keyStep || 1), 0, xs.length - 1);
      show(cur);
    }
  });
  if (!reduceMotion && !host.classList.contains('drawn')) onView(host, (v) => v && host.classList.add('drawn'), { threshold: 0.3 });
  else host.classList.add('drawn');
}
function fillTable(table, head, rows) {
  if (!table) return;
  table.replaceChildren();
  const th = table.createTHead().insertRow();
  head.forEach((h) => { const c = document.createElement('th'); c.scope = 'col'; c.textContent = h; th.appendChild(c); });
  const tb = table.createTBody();
  rows.forEach((r) => { const tr = tb.insertRow(); r.forEach((v) => (tr.insertCell().textContent = v)); });
}

/* GZ curve */
{
  const x = sim.gz.map((d) => d[0]), y = sim.gz.map((d) => d[1]);
  lineChart($('#gzBody'), {
    aria: 'Righting arm rises almost linearly from 0 mm at upright to 71 mm at 80 degrees of heel; gun ports flood at 20.6 degrees.',
    x, xLabel: 'heel (°)', xMin: 0, xMax: 80,
    panels: [{
      y, label: 'GZ', unit: 'mm', min: 0, max: 75, h: 230,
      extra(svg, sx, sy, top, h) {
        el('rect', { x: sx(sim.flood), y: top, width: sx(80) - sx(sim.flood), height: h, class: 'gz-flood-band' }, svg);
        el('line', { x1: sx(sim.flood), x2: sx(sim.flood), y1: top, y2: top + h, class: 'gz-flood' }, svg);
        el('text', { x: sx(sim.flood) + 8, y: top + 16, class: 'gz-note' }, svg).textContent = `Gun ports flood · ${sim.flood}°`;
        el('text', { x: sx(sim.flood) + 8, y: top + 31, class: 'svg-note' }, svg).textContent = `broadside heel ${sim.broadsideHeel}° · turn ${sim.turnHeel}°`;
        const a = 57.3 * (75 / sim.gm);
        el('line', { x1: sx(0), y1: sy(0), x2: sx(Math.min(a, 80)), y2: sy(Math.min(75, (sim.gm * Math.min(a, 80)) / 57.3)), class: 'gz-gm' }, svg);
        el('text', { x: sx(sim.flood) + 8, y: sy(44), class: 'svg-note' }, svg).textContent = `dotted: initial slope = GM ${sim.gm} mm`;
      },
    }],
    tip: (i) => `<b>${x[i]}°</b> heel · GZ <b>${y[i].toFixed(1)} mm</b>`,
  });
  fillTable($('#gzTable'), ['Heel (°)', 'GZ (mm)'], sim.gz.map((d) => [d[0], d[1].toFixed(1)]));
}

/* mass budget: stacked bar */
{
  const host = $('#massBody');
  const total = sim.mass.reduce((s, d) => s + d[1], 0);
  const W = 600, H = 56;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Mass budget stacked bar; full values in the legend and table.', class: 'mass-bar' });
  const tip = document.createElement('div');
  tip.className = 'tip';
  const legend = document.createElement('ul');
  legend.className = 'legend';
  let x = 0;
  const rects = [];
  sim.mass.forEach(([name, kg], i) => {
    const w = (kg / total) * W;
    const color = `var(--series-${i + 1})`;
    const r = el('rect', { x: x + (i ? 1 : 0), y: 8, width: Math.max(1, w - (i ? 2 : 1)), height: 40, rx: 4, fill: color, tabindex: 0, 'aria-label': `${name} ${kg} kg` }, svg);
    r.style.fill = color;
    rects.push(r);
    const li = document.createElement('li');
    li.innerHTML = `<i></i><span></span><span class="kg">${kg.toFixed(2)} kg</span><span class="pc">${((kg / total) * 100).toFixed(0)}%</span>`;
    li.querySelector('i').style.background = color;
    li.querySelector('span').textContent = name;
    legend.appendChild(li);
    const on = () => {
      svg.classList.add('dim'); rects.forEach((q) => q.classList.toggle('hot', q === r));
      [...legend.children].forEach((q) => q.classList.toggle('hot', q === li));
      tip.innerHTML = `${name}<br><b>${kg.toFixed(2)} kg</b> · ${((kg / total) * 100).toFixed(1)}%`;
      const sc = svg.getBoundingClientRect().width / W;
      tip.style.left = clamp((+r.getAttribute('x') + w / 2) * sc, 80, svg.getBoundingClientRect().width - 80) + 'px';
      tip.style.top = 8 * sc + 'px';
      tip.classList.add('show');
    };
    const off = () => { svg.classList.remove('dim'); rects.forEach((q) => q.classList.remove('hot')); [...legend.children].forEach((q) => q.classList.remove('hot')); tip.classList.remove('show'); };
    for (const n of [r, li]) { n.addEventListener('pointerenter', on); n.addEventListener('pointerleave', off); }
    r.addEventListener('focus', on); r.addEventListener('blur', off);
    x += w;
  });
  host.replaceChildren(svg, tip, legend);
  fillTable($('#massTable'), ['Group', 'kg', 'Share'], sim.mass.map(([n, kg]) => [n, kg.toFixed(2), ((kg / total) * 100).toFixed(1) + '%']));
}

/* D: inside a shot */
gunPromise.then((gun) => {
  const s = gun.summary;
  if (gun._note) $('#shotNote').textContent = 'Placeholder values from a lumped model; measured data will replace them.';
  else $('#shotNote').textContent = `From the ballistics simulation of one gun at ${s.reg_psi} psi with a ${s.dwell_ms} ms valve pulse${s.ball ? ', firing a ' + s.ball : ''}.`;
  const sum = [
    ['Muzzle velocity', `${s.v_mps}`, `m/s · ${s.v_fps} fps`],
    ['Energy', `${s.energy_j}`, 'J'],
    ['Exit time', `${s.exit_ms}`, 'ms after command'],
    ['Gas per shot', `${s.gas_mg_per_shot}`, 'mg CO2'],
    ['Shots per 9 oz', Math.round(s.shots_per_9oz).toLocaleString('en-US'), 'bottle'],
    ['Rail droop', `${s.rail_droop_psi}`, 'psi over 15 guns'],
  ];
  const dl = $('#shotSum');
  dl.replaceChildren(...sum.map(([k, v, u]) => {
    const d = document.createElement('div');
    d.innerHTML = '<dt></dt><dd><span></span><small></small></dd>';
    d.querySelector('dt').textContent = k; d.querySelector('span').textContent = v; d.querySelector('small').textContent = u;
    return d;
  }));
  $('#safetyJ').textContent = `${s.energy_j} J`;

  const tr = gun.pressure_trace;
  lineChart($('#traceBody'), {
    aria: `Chamber pressure peaks near ${Math.max(...tr.chamber_psi).toFixed(0)} psi while the ball accelerates to ${s.v_mps} m/s, leaving the muzzle at ${s.exit_ms} ms.`,
    x: tr.t_ms, xLabel: 'time after fire command (ms)', keyStep: 2,
    markers: [{ x: s.exit_ms, label: `muzzle · ${s.exit_ms} ms` }, { x: s.dwell_ms, label: 'valve closes' }].filter((m) => m.x <= Math.max(...tr.t_ms)),
    panels: [
      { y: tr.chamber_psi.map((v) => Math.max(0, v)), label: 'Pressure behind ball', unit: 'psi', h: 150, color: C_CYAN, min: 0 },
      { y: tr.bb_vel_ms, label: 'Ball speed', unit: 'm/s', h: 120, color: C_BRASS, min: 0 },
    ],
    tip: (i) => `<b>${tr.t_ms[i].toFixed(1)} ms</b><br>${Math.max(0, tr.chamber_psi[i]).toFixed(1)} psi · ${tr.bb_vel_ms[i].toFixed(1)} m/s<br>ball at ${tr.bb_pos_mm[i].toFixed(0)} mm`,
  });
  fillTable($('#traceTable'), ['t (ms)', 'psi', 'pos (mm)', 'm/s'], tr.t_ms.map((t, i) => [t.toFixed(1), Math.max(0, tr.chamber_psi[i]).toFixed(1), tr.bb_pos_mm[i].toFixed(1), tr.bb_vel_ms[i].toFixed(1)]));

  const vp = gun.velocity_vs_pressure;
  lineChart($('#vpBody'), {
    aria: 'Muzzle velocity rises with regulator pressure.',
    x: vp.psi, xLabel: 'regulator (psi)', dots: true, highlight: s.reg_psi,
    panels: [{ y: vp.mps, label: 'Muzzle velocity', unit: 'm/s', h: 200, min: 0 }],
    tip: (i) => `<b>${vp.psi[i]} psi</b><br>${vp.mps[i]} m/s · ${vp.fps[i]} fps<br>${vp.joules[i].toFixed(2)} J`,
  });
  fillTable($('#vpTable'), ['psi', 'm/s', 'fps', 'J'], vp.psi.map((p, i) => [p, vp.mps[i], vp.fps[i], vp.joules[i].toFixed(2)]));

  const os = gun.orifice_sweep;
  if (os) {
    lineChart($('#orificeBody'), {
      aria: 'Velocity and gas use both rise with valve orifice; 2.0 mm is the chosen size.',
      x: os.orifice_mm, xLabel: 'solenoid orifice (mm)', dots: true, highlight: 2.0, xFmt: (v) => v.toFixed(1),
      panels: [
        { y: os.mps, label: 'Muzzle velocity', unit: 'm/s', h: 130, min: 0 },
        { y: os.gas_mg, label: 'Gas per shot', unit: 'mg', h: 100, min: 0, color: C_CYAN },
      ],
      tip: (i) => `<b>${os.orifice_mm[i].toFixed(1)} mm</b><br>${os.mps[i] ? os.mps[i] + ' m/s' : 'no shot'} · ${os.gas_mg[i]} mg`,
    });
    fillTable($('#orificeTable'), ['orifice (mm)', 'm/s', 'gas (mg)'], os.orifice_mm.map((o, i) => [o.toFixed(1), os.mps[i], os.gas_mg[i]]));
  } else $('#orificeBody').closest('.chart').hidden = true;

  const vd = gun.velocity_vs_dwell;
  if (vd && vd.gas_mg) {
    lineChart($('#dwellBody'), {
      aria: 'Velocity plateaus at about 8 ms of valve dwell while gas use keeps climbing.',
      x: vd.ms, xLabel: 'valve dwell (ms)', dots: true, highlight: s.dwell_ms,
      panels: [
        { y: vd.mps, label: 'Muzzle velocity', unit: 'm/s', h: 130, min: 0 },
        { y: vd.gas_mg, label: 'Gas per shot', unit: 'mg', h: 100, min: 0, color: C_CYAN },
      ],
      tip: (i) => `<b>${vd.ms[i]} ms</b><br>${vd.mps[i]} m/s · ${vd.gas_mg[i]} mg`,
    });
    fillTable($('#dwellTable'), ['dwell (ms)', 'm/s', 'gas (mg)'], vd.ms.map((m, i) => [m, vd.mps[i], vd.gas_mg[i]]));
  } else $('#dwellBody').closest('.chart').hidden = true;

  const rp = gun.ripple;
  const step = Math.max(1, Math.floor(rp.t_ms.length / 300));
  const rx = rp.t_ms.filter((_, i) => i % step === 0), ry = rp.rail_psi.filter((_, i) => i % step === 0);
  const lo = Math.min(...rp.rail_psi), hi = Math.max(...rp.rail_psi);
  lineChart($('#rippleBody'), {
    aria: `Rail pressure dips with each of fifteen shots, bottoming ${s.rail_droop_psi} psi below the set point.`,
    x: rx, xLabel: 'time (ms)', keyStep: 3,
    panels: [{ y: ry, label: 'Rail pressure', unit: 'psi', h: 200, min: Math.floor(lo - 2), max: Math.ceil(hi + 1), color: C_BRASS, area: false }],
    tip: (i) => `<b>${rx[i].toFixed(0)} ms</b><br>${ry[i].toFixed(1)} psi`,
  });
  const gm = rp.gun_mps;
  fillTable($('#rippleTable'), gm ? ['gun', 'm/s'] : ['t (ms)', 'psi'], gm ? gm.map((v, i) => [i + 1, v]) : rx.map((t, i) => [t, ry[i]]));
});

/* ---------------------------------------------------------- optional media (listed in assets/media.json so a missing file never 404s) */
const mediaPromise = fetch('assets/media.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
mediaPromise.then((have) => {
  $$('.media-slot').forEach((fig) => {
    const src = fig.dataset.src;
    if (!have[src.split('/').pop()]) return;
    const m = fig.querySelector('img, video');
    m.addEventListener('error', () => (fig.hidden = true));
    m.src = src;
    fig.hidden = false;
    if (m.tagName === 'VIDEO' && !reduceMotion) onView(m, (v) => (v ? m.play().catch(() => {}) : m.pause()), { threshold: 0.4 });
    else if (m.tagName === 'VIDEO') m.controls = true;
  });
});

/* ---------------------------------------------------------- film */
{
  const film = $('.film'), v = $('#battle');
  const play = $('#filmPlay'), toggle = $('#filmToggle'), track = $('#filmTrack'), fill = $('#filmFill'), time = $('#filmTime');
  const chaps = $$('#filmChapters li');
  const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const unavailable = () => { film.classList.add('unavailable'); $('#filmStatus').hidden = false; };
  mediaPromise.then((have) => {
    if (!have['battle.mp4']) return unavailable();
    v.addEventListener('error', unavailable, true);
    v.src = 'assets/battle.mp4';
    v.load();
  });
  const go = () => (v.paused ? v.play().catch(() => {}) : v.pause());
  play.addEventListener('click', go);
  toggle.addEventListener('click', go);
  v.addEventListener('click', go);
  v.addEventListener('play', () => { film.classList.add('playing'); toggle.textContent = '❚❚'; toggle.setAttribute('aria-label', 'Pause'); });
  v.addEventListener('pause', () => { film.classList.remove('playing'); toggle.textContent = '▶'; toggle.setAttribute('aria-label', 'Play'); });
  v.addEventListener('loadedmetadata', () => {
    if (v.textTracks[0]) v.textTracks[0].mode = 'showing';
    chaps.forEach((li) => {
      const t = +li.querySelector('button').dataset.t;
      if (t > 0 && t < v.duration) { const m = document.createElement('span'); m.className = 'mark'; m.style.left = (t / v.duration) * 100 + '%'; track.appendChild(m); }
    });
  });
  v.addEventListener('timeupdate', () => {
    const k = v.duration ? v.currentTime / v.duration : 0;
    fill.style.transform = `scaleX(${k})`;
    time.textContent = fmt(v.currentTime);
    track.setAttribute('aria-valuenow', Math.round(k * 100));
    let on = 0;
    chaps.forEach((li, i) => { if (v.currentTime >= +li.querySelector('button').dataset.t - 0.05) on = i; });
    chaps.forEach((li, i) => li.classList.toggle('on', i === on));
  });
  const seek = (e) => { const r = track.getBoundingClientRect(); if (v.duration) v.currentTime = clamp((e.clientX - r.left) / r.width, 0, 1) * v.duration; };
  track.addEventListener('pointerdown', (e) => { seek(e); track.setPointerCapture(e.pointerId); track.onpointermove = seek; });
  track.addEventListener('pointerup', () => (track.onpointermove = null));
  track.addEventListener('keydown', (e) => {
    if (!v.duration) return;
    if (e.key === 'ArrowRight') v.currentTime = Math.min(v.duration, v.currentTime + 2);
    if (e.key === 'ArrowLeft') v.currentTime = Math.max(0, v.currentTime - 2);
  });
  chaps.forEach((li) => li.querySelector('button').addEventListener('click', () => {
    const t = +li.querySelector('button').dataset.t;
    if (v.readyState >= 1) v.currentTime = Math.min(t, (v.duration || t + 1) - 0.1);
    v.play().catch(() => {});
  }));
  if (!reduceMotion) onView(v, (vis) => { if (vis && v.currentTime === 0) v.play().catch(() => {}); else if (!vis) v.pause(); }, { threshold: 0.5 });
}

/* ---------------------------------------------------------- lightbox */
{
  const dlg = $('#lightbox'), img = $('#lbImg'), cap = $('#lbCap');
  const items = $$('#options .opt-fig, #gallery figure');
  let idx = 0;
  const open = (i) => {
    idx = (i + items.length) % items.length;
    const a = items[idx].querySelector('a'), im = items[idx].querySelector('img');
    // Small screens get the numbered picture, with its part names in the caption.
    const small = items[idx].querySelector('source'), phone = small && matchMedia(small.media).matches;
    img.src = phone ? small.getAttribute('srcset') : a.getAttribute('href');
    img.alt = im.alt;
    const key = phone ? [...items[idx].querySelectorAll('.opt-key li')].map((li, n) => `${n + 1} ${li.textContent}`) : [];
    cap.textContent = [items[idx].querySelector('figcaption').textContent, ...key].join(' · ');
    if (!dlg.open) dlg.showModal();
  };
  if (dlg.showModal) {
    items.forEach((f, i) => f.querySelector('a').addEventListener('click', (e) => { e.preventDefault(); open(i); }));
    $('#lbPrev').addEventListener('click', () => open(idx - 1));
    $('#lbNext').addEventListener('click', () => open(idx + 1));
    dlg.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') open(idx - 1); if (e.key === 'ArrowRight') open(idx + 1); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  }
}
