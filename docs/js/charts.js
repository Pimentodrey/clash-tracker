// Mini-graphiques SVG sans dépendance : courbe et barres, avec infobulle au survol/toucher.
const NS = 'http://www.w3.org/2000/svg';
const fmt = (v) => (typeof v === 'number' ? v.toLocaleString('fr-FR') : v);

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

function niceTicks(min, max, count = 4) {
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) || 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(6));
  return ticks;
}

function frame(container, { height = 160 } = {}) {
  container.innerHTML = '';
  container.classList.add('chart');
  const width = Math.max(260, container.clientWidth || 320);
  const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', height, role: 'img' }, container);
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  container.appendChild(tip);
  return { svg, tip, width, height, pad: { l: 44, r: 10, t: 10, b: 22 } };
}

function showTip(tip, container, x, y, html) {
  tip.innerHTML = html;
  tip.style.display = 'block';
  const w = tip.offsetWidth;
  const cw = container.clientWidth;
  tip.style.left = Math.min(cw - w - 4, Math.max(4, x - w / 2)) + 'px';
  tip.style.top = Math.max(0, y - tip.offsetHeight - 10) + 'px';
}

/** points: [{x: 'label', y: number}] */
export function lineChart(container, points, { label = '', height = 160, unit = '', zeroBase = false } = {}) {
  const pts = points.filter((p) => Number.isFinite(p.y));
  if (pts.length < 2) { container.innerHTML = '<p class="muted small">Pas encore assez d\'historique (les courbes se remplissent jour après jour).</p>'; return; }
  const { svg, tip, width, pad } = frame(container, { height });
  const ys = pts.map((p) => p.y);
  const ticks = niceTicks(zeroBase ? 0 : Math.min(...ys), Math.max(...ys));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const X = (i) => pad.l + (i / (pts.length - 1)) * (width - pad.l - pad.r);
  const Y = (v) => pad.t + (1 - (v - y0) / (y1 - y0 || 1)) * (height - pad.t - pad.b);
  for (const t of ticks) {
    el('line', { x1: pad.l, x2: width - pad.r, y1: Y(t), y2: Y(t), class: 'grid' }, svg);
    el('text', { x: pad.l - 6, y: Y(t) + 4, class: 'axis', 'text-anchor': 'end' }, svg).textContent = compact(t);
  }
  [0, Math.floor((pts.length - 1) / 2), pts.length - 1].forEach((i) => {
    el('text', { x: X(i), y: height - 6, class: 'axis', 'text-anchor': i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle' }, svg).textContent = pts[i].x;
  });
  el('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join(''), class: 'line' }, svg);
  const last = pts[pts.length - 1];
  el('circle', { cx: X(pts.length - 1), cy: Y(last.y), r: 4, class: 'dot' }, svg);
  const cross = el('line', { y1: pad.t, y2: height - pad.b, class: 'cross', visibility: 'hidden' }, svg);
  const hover = el('circle', { r: 5, class: 'dot', visibility: 'hidden' }, svg);
  const hit = el('rect', { x: pad.l, y: 0, width: width - pad.l - pad.r, height, fill: 'transparent' }, svg);
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const cx = ((ev.touches?.[0]?.clientX ?? ev.clientX) - r.left) * (width / r.width);
    const i = Math.round(((cx - pad.l) / (width - pad.l - pad.r)) * (pts.length - 1));
    const p = pts[Math.max(0, Math.min(pts.length - 1, i))];
    const ii = pts.indexOf(p);
    cross.setAttribute('x1', X(ii)); cross.setAttribute('x2', X(ii)); cross.setAttribute('visibility', 'visible');
    hover.setAttribute('cx', X(ii)); hover.setAttribute('cy', Y(p.y)); hover.setAttribute('visibility', 'visible');
    showTip(tip, container, X(ii) * (r.width / width), Y(p.y) * (r.height / height), `<b>${fmt(p.y)}${unit}</b> <span>${label}</span><br><span>${p.x}</span>`);
  };
  const leave = () => { tip.style.display = 'none'; cross.setAttribute('visibility', 'hidden'); hover.setAttribute('visibility', 'hidden'); };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', leave);
}

/** bars: [{x: 'label', y: number, tone?: 'good'|'warning'|'critical', tip?: 'html'}] */
export function barChart(container, bars, { label = '', height = 160, max = null, refLine = null, unit = '' } = {}) {
  if (!bars.length) { container.innerHTML = '<p class="muted small">Pas encore de données.</p>'; return; }
  const { svg, tip, width, pad } = frame(container, { height });
  const ticks = niceTicks(0, max ?? Math.max(...bars.map((b) => b.y), 1));
  const y1 = max ?? ticks[ticks.length - 1];
  const Y = (v) => pad.t + (1 - v / (y1 || 1)) * (height - pad.t - pad.b);
  for (const t of ticks.filter((t) => t <= y1)) {
    el('line', { x1: pad.l, x2: width - pad.r, y1: Y(t), y2: Y(t), class: 'grid' }, svg);
    el('text', { x: pad.l - 6, y: Y(t) + 4, class: 'axis', 'text-anchor': 'end' }, svg).textContent = compact(t);
  }
  const slot = (width - pad.l - pad.r) / bars.length;
  const bw = Math.max(3, Math.min(28, slot - 2));
  bars.forEach((b, i) => {
    const x = pad.l + i * slot + (slot - bw) / 2;
    const h = Math.max(0, height - pad.b - Y(b.y));
    const r = Math.min(4, bw / 2, h);
    const top = Y(b.y);
    const bottom = height - pad.b;
    // barre arrondie en haut seulement
    const d = h > 0
      ? `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + bw - r}Q${x + bw},${top} ${x + bw},${top + r}V${bottom}Z`
      : '';
    const bar = el('path', { d, class: 'bar ' + (b.tone || '') }, svg);
    const hit = el('rect', { x: pad.l + i * slot, y: pad.t, width: slot, height: height - pad.t - pad.b, fill: 'transparent' }, svg);
    const show = () => {
      const rr = svg.getBoundingClientRect();
      bar.classList.add('hover');
      showTip(tip, container, (x + bw / 2) * (rr.width / width), top * (rr.height / height), b.tip || `<b>${fmt(b.y)}${unit}</b> <span>${label}</span><br><span>${b.x}</span>`);
    };
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', () => { tip.style.display = 'none'; bar.classList.remove('hover'); });
    if (bars.length <= 12 || i % Math.ceil(bars.length / 8) === 0) {
      el('text', { x: x + bw / 2, y: height - 6, class: 'axis', 'text-anchor': 'middle' }, svg).textContent = b.x;
    }
  });
  if (refLine != null) {
    el('line', { x1: pad.l, x2: width - pad.r, y1: Y(refLine), y2: Y(refLine), class: 'ref' }, svg);
  }
}

function compact(v) {
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1).replace('.0', '') + 'M';
  if (Math.abs(v) >= 1e4) return Math.round(v / 1e3) + 'k';
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1).replace('.0', '') + 'k';
  return String(Math.round(v * 100) / 100);
}
