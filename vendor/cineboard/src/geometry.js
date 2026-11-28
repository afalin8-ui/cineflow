import { getStroke } from 'perfect-freehand';

// Warm dark CineFlow Duo palette tokens (matches index.html)
export const CB_BG = '#1a1918';
export const CB_CARD_BG = '#242322';
export const CB_PANEL = '#1e1d1c';
export const CB_BORDER = '#33312d';
export const CB_TEXT = '#f0eee6';
export const CB_TEXT2 = '#c9c5bb';
export const CB_MUTED = '#a6a39a';
export const CB_DIM = '#6f6b63';
export const CB_ACCENT = '#cc7a5f';
export const CB_STICKY_INK = '#1e1e1e';
export const CB_LIGHT = '#facc15';

export const CB_STROKE_PALETTE = [
  '#f0eee6', // warm chalk white
  '#cc7a5f', // terracotta accent
  '#facc15', // tungsten yellow
  '#93c5fd', // daylight blue
  '#7a9d6b', // sage green
  '#f472b6', // magenta gel
  '#a6a39a', // neutral gray
  '#1e1e1e', // dark ink (for light stickies)
];

export const CB_FILL_PALETTE = [
  'transparent',
  '#4a2c28',
  '#27402c',
  '#22354d',
  '#4a3f1e',
  '#2b2a28',
];

export const CB_STICKY_COLORS = [
  '#fef08a',
  '#fed7aa',
  '#bbf7d0',
  '#bfdbfe',
  '#f5d0fe',
  '#e7e5e4',
];

export const CB_TYPES = ['scene', 'doc', 'frame', 'ref', 'sticky'];
export const CB_COLL = { scene: 'scenes', ref: 'references', sticky: 'stickies', doc: 'docs', frame: 'storyboard' };
export const CB_LIST = { scene: 'scenes', ref: 'refs', sticky: 'stickies', doc: 'docs', frame: 'frames' };
export const CB_MINI_COL = { scene: '#cc7a5f', ref: '#7aa2c7', doc: '#a6a39a', sticky: '#fde68a', frame: '#9d8bc7' };

export function cbSeed(id) {
  let h = 7;
  const s = String(id || '1');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) || 1;
}

export function cbNewId(prefix = 'cb') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function cbNewEl(partial) {
  const id = partial.id || cbNewId('el');
  return {
    id,
    type: 'rectangle',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    angle: 0,
    strokeColor: CB_TEXT,
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: null,
    roundness: null,
    seed: cbSeed(id),
    version: 1,
    versionNonce: (Math.random() * 2e9) | 0,
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    ...partial,
  };
}

export function cbBump(el, patch = {}) {
  return {
    ...el,
    ...patch,
    version: (el.version || 0) + 1,
    versionNonce: (Math.random() * 2e9) | 0,
    updated: Date.now(),
  };
}

// Convert legacy inverted dark-mode colors from early Excalidraw boards
export function cbOldToDirect(c) {
  const m = typeof c === 'string' ? /^#([0-9a-f]{3,8})$/i.exec(c.trim()) : null;
  if (!m) return c;
  let h = m[1];
  if (h.length === 3 || h.length === 4) h = h.split('').map(x => x + x).join('');
  if (h.length !== 6 && h.length !== 8) return c;
  const iv = (i) => 0.93 - 0.86 * (parseInt(h.slice(i, i + 2), 16) / 255);
  const R = iv(0), G = iv(2), B = iv(4);
  const cl = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
  return '#' + cl(-0.574 * R + 1.430 * G + 0.144 * B) + cl(0.426 * R + 0.430 * G + 0.144 * B)
             + cl(0.426 * R + 0.430 * G - 0.856 * B) + h.slice(6);
}

export function cbElBox(e) {
  if (!e) return { x: 0, y: 0, w: 0, h: 0 };
  if (Array.isArray(e.points) && e.points.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of e.points) {
      if (q[0] < x0) x0 = q[0];
      if (q[0] > x1) x1 = q[0];
      if (q[1] < y0) y0 = q[1];
      if (q[1] > y1) y1 = q[1];
    }
    if (!isFinite(x0)) return { x: e.x || 0, y: e.y || 0, w: e.width || 0, h: e.height || 0 };
    return { x: (e.x || 0) + x0, y: (e.y || 0) + y0, w: x1 - x0, h: y1 - y0 };
  }
  const w = Math.abs(e.width || 0);
  const h = Math.abs(e.height || 0);
  const x = (e.width || 0) < 0 ? (e.x || 0) + e.width : (e.x || 0);
  const y = (e.height || 0) < 0 ? (e.y || 0) + e.height : (e.y || 0);
  return { x, y, w, h };
}

// Axis-aligned bounding box including rotation around center
export function cbRotatedBox(e) {
  const b = cbElBox(e);
  if (!e || !e.angle) return b;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const cos = Math.cos(e.angle), sin = Math.sin(e.angle);
  const corners = [
    [b.x - cx, b.y - cy],
    [b.x + b.w - cx, b.y - cy],
    [b.x + b.w - cx, b.y + b.h - cy],
    [b.x - cx, b.y + b.h - cy],
  ];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [dx, dy] of corners) {
    const rx = cx + dx * cos - dy * sin;
    const ry = cy + dx * sin + dy * cos;
    if (rx < x0) x0 = rx; if (rx > x1) x1 = rx;
    if (ry < y0) y0 = ry; if (ry > y1) y1 = ry;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function cbUnionBoxes(boxes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) {
    if (!b) continue;
    if (b.x < x0) x0 = b.x;
    if (b.y < y0) y0 = b.y;
    if (b.x + b.w > x1) x1 = b.x + b.w;
    if (b.y + b.h > y1) y1 = b.y + b.h;
  }
  return isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

export function cbBoxIntersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function cbCardGeo(type, r, ratio, dims) {
  const x = +r.x || 0, y = +r.y || 0;
  if (type === 'scene') return { x, y, w: +r.w || 288, h: +r.h || 150 };
  if (type === 'sticky') return { x, y, w: +r.w || 224, h: +r.h || 128 };
  if (type === 'doc') return { x, y, w: +r.w || 280, h: +r.h || 220 };
  if (type === 'frame') {
    const w = +r.w || 240;
    return { x, y, w, h: Math.round(w / (ratio || 16 / 9)) };
  }
  const w = +r.w || 192;
  const ar = (dims && dims.w && dims.h)
    ? dims.w / dims.h
    : (r.ar && r.ar > 0.05 && r.ar < 20) ? r.ar : 16 / 9;
  return { x, y, w, h: Math.round(w / ar) };
}

export function cbEdgePoint(box, toPt, gap = 8) {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const dx = toPt.x - cx, dy = toPt.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const t = Math.min(
    dx ? (box.w / 2) / Math.abs(dx) : Infinity,
    dy ? (box.h / 2) / Math.abs(dy) : Infinity
  );
  const dist = Math.hypot(dx, dy);
  const k = t + (dist > 0 ? gap / dist : 0);
  return { x: cx + dx * k, y: cy + dy * k };
}

// --- Pullable Bezier Patch Cords (шнуры) ---
export function cbPortPoint(box, side) {
  if (side === 'left') return { x: box.x, y: box.y + box.h / 2, nx: -1, ny: 0, side };
  if (side === 'right') return { x: box.x + box.w, y: box.y + box.h / 2, nx: 1, ny: 0, side };
  if (side === 'top') return { x: box.x + box.w / 2, y: box.y, nx: 0, ny: -1, side };
  return { x: box.x + box.w / 2, y: box.y + box.h, nx: 0, ny: 1, side: 'bottom' };
}

export function cbAutoSides(boxA, boxB, preferA = null, preferB = null) {
  const ax = boxA.x + boxA.w / 2, ay = boxA.y + boxA.h / 2;
  const bx = boxB.x + boxB.w / 2, by = boxB.y + boxB.h / 2;
  const dx = bx - ax, dy = by - ay;
  let sA = preferA, sB = preferB;
  if (!sA) {
    if (Math.abs(dx) >= Math.abs(dy) * 0.65) sA = dx >= 0 ? 'right' : 'left';
    else sA = dy >= 0 ? 'bottom' : 'top';
  }
  if (!sB) {
    if (Math.abs(dx) >= Math.abs(dy) * 0.65) sB = dx >= 0 ? 'left' : 'right';
    else sB = dy >= 0 ? 'top' : 'bottom';
  }
  return [cbPortPoint(boxA, sA), cbPortPoint(boxB, sB)];
}

export function cbCordBezier(p1, p2) {
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const pull = Math.max(48, Math.min(220, dist * 0.42));
  const c1x = p1.x + (p1.nx || 0) * pull;
  const c1y = p1.y + (p1.ny || 0) * pull;
  const c2x = p2.x + (p2.nx || 0) * pull;
  const c2y = p2.y + (p2.ny || 0) * pull;
  const d = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  // Cubic Bezier midpoint at t = 0.5
  const mx = 0.125 * p1.x + 0.375 * c1x + 0.375 * c2x + 0.125 * p2.x;
  const my = 0.125 * p1.y + 0.375 * c1y + 0.375 * c2y + 0.125 * p2.y;
  return { d, c1x, c1y, c2x, c2y, mx, my };
}

export function cbClosestPort(box, pt) {
  const sides = ['left', 'right', 'top', 'bottom'];
  let best = cbPortPoint(box, 'left'), bestD = Infinity;
  for (const s of sides) {
    const p = cbPortPoint(box, s);
    const d = Math.hypot(p.x - pt.x, p.y - pt.y);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

export function cbDistToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function unrotatePoint(px, py, b, angle) {
  if (!angle) return [px, py];
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const cos = Math.cos(-angle), sin = Math.sin(-angle);
  const dx = px - cx, dy = py - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

export function cbHitElement(el, px, py, pad = 8) {
  if (!el || el.isDeleted) return false;
  const b = cbElBox(el);
  const [x, y] = unrotatePoint(px, py, b, el.angle || 0);
  if (x < b.x - pad || x > b.x + b.w + pad || y < b.y - pad || y > b.y + b.h + pad) return false;

  if (el.type === 'freedraw' || el.type === 'line' || el.type === 'arrow') {
    const pts = el.points || [];
    if (!pts.length) return false;
    const thr = Math.max(pad, (el.strokeWidth || 2) * 2.5);
    if (pts.length === 1) return Math.hypot(x - (el.x + pts[0][0]), y - (el.y + pts[0][1])) <= thr;
    // Check closed filled polygon (e.g. lighting fixture cones)
    const closed = el.type === 'line' && pts.length >= 4 && el.backgroundColor && el.backgroundColor !== 'transparent'
      && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 4;
    if (closed && pointInPoly(x - el.x, y - el.y, pts)) return true;
    for (let i = 1; i < pts.length; i++) {
      if (cbDistToSeg(x, y, el.x + pts[i - 1][0], el.y + pts[i - 1][1], el.x + pts[i][0], el.y + pts[i][1]) <= thr) return true;
    }
    return false;
  }
  if (el.type === 'ellipse') {
    const rx = Math.max(1, b.w / 2), ry = Math.max(1, b.h / 2);
    const nx = (x - (b.x + rx)) / (rx + pad), ny = (y - (b.y + ry)) / (ry + pad);
    const d = nx * nx + ny * ny;
    if (d > 1) return false;
    const hasFill = el.backgroundColor && el.backgroundColor !== 'transparent';
    if (hasFill || b.w < 36 || b.h < 36) return true;
    const irx = Math.max(1, rx - pad), iry = Math.max(1, ry - pad);
    const inx = (x - (b.x + rx)) / irx, iny = (y - (b.y + ry)) / iry;
    return inx * inx + iny * iny >= 0.85;
  }
  if (el.type === 'diamond') {
    const rx = Math.max(1, b.w / 2), ry = Math.max(1, b.h / 2);
    const d = Math.abs(x - (b.x + rx)) / (rx + pad) + Math.abs(y - (b.y + ry)) / (ry + pad);
    if (d > 1) return false;
    const hasFill = el.backgroundColor && el.backgroundColor !== 'transparent';
    if (hasFill || b.w < 36 || b.h < 36) return true;
    const id = Math.abs(x - (b.x + rx)) / Math.max(1, rx - pad) + Math.abs(y - (b.y + ry)) / Math.max(1, ry - pad);
    return id >= 0.88;
  }
  if (el.type === 'text') {
    return x >= b.x - pad && x <= b.x + Math.max(20, b.w) + pad && y >= b.y - pad && y <= b.y + Math.max(20, b.h) + pad;
  }
  // Rectangle
  const hasFill = el.backgroundColor && el.backgroundColor !== 'transparent';
  if (hasFill || b.w < 44 || b.h < 44 || el.boundElements?.some(be => be.type === 'text')) return true;
  const nearEdge = (
    Math.abs(x - b.x) <= pad || Math.abs(x - (b.x + b.w)) <= pad ||
    Math.abs(y - b.y) <= pad || Math.abs(y - (b.y + b.h)) <= pad
  );
  return nearEdge;
}

function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi + 1e-9) + xi)) inside = !inside;
  }
  return inside;
}

export function cbSegmentHitsEl(el, ax, ay, bx, by, r = 10) {
  if (!el || el.isDeleted || el.locked) return false;
  const b = cbRotatedBox(el);
  const segBox = { x: Math.min(ax, bx) - r, y: Math.min(ay, by) - r, w: Math.abs(bx - ax) + r * 2, h: Math.abs(by - ay) + r * 2 };
  if (!cbBoxIntersects(b, segBox)) return false;
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / Math.max(4, r * 0.6)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (cbHitElement(el, ax + (bx - ax) * t, ay + (by - ay) * t, r)) return true;
  }
  return false;
}

// --- perfect-freehand SVG path generation (Excalidraw-matched Q-spline, memoized) ---
const strokePathCache = new Map();

export function polygonToSvgPath(pts) {
  const len = pts.length;
  if (!len) return '';
  if (len === 1) {
    const [x, y] = pts[0];
    return `M ${x.toFixed(2)} ${y.toFixed(2)} a 1 1 0 1 0 2 0 a 1 1 0 1 0 -2 0 Z`;
  }
  const parts = ['M', pts[0][0].toFixed(2), pts[0][1].toFixed(2), 'Q'];
  for (let i = 0; i < len; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % len];
    parts.push(
      a[0].toFixed(2), a[1].toFixed(2),
      ((a[0] + b[0]) * 0.5).toFixed(2), ((a[1] + b[1]) * 0.5).toFixed(2)
    );
  }
  parts.push('L', pts[0][0].toFixed(2), pts[0][1].toFixed(2), 'Z');
  return parts.join(' ');
}

export function cbFreehandOutline(el, isLive = false) {
  const pts = el.points || [];
  if (!pts.length) return [];
  const pressures = el.pressures || [];
  const hasRealPressure = pressures.length === pts.length && el.simulatePressure === false;
  const input = hasRealPressure
    ? pts.map((p, i) => [p[0], p[1], pressures[i] ?? 0.5])
    : pts;
  const isMarker = !!(el.customData && el.customData.marker);
  const size = Math.max(1.5, (el.strokeWidth || 2) * (isMarker ? 7.5 : 4.25));
  return getStroke(input, {
    size,
    thinning: isMarker ? 0.12 : 0.6,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure: !hasRealPressure,
    easing: (t) => Math.sin((t * Math.PI) / 2),
    last: !isLive,
  });
}

export function cbFreehandPath(el, isLive = false) {
  const pts = el.points || [];
  if (!pts.length) return '';
  if (isLive) return polygonToSvgPath(cbFreehandOutline(el, true));
  const key = `${el.id}|${el.version}|${pts.length}|${el.strokeWidth}`;
  const cached = strokePathCache.get(key);
  if (cached !== undefined) return cached;

  const d = polygonToSvgPath(cbFreehandOutline(el, false));
  if (strokePathCache.size > 1200) strokePathCache.clear();
  strokePathCache.set(key, d);
  return d;
}

export function cbLinePath(pts, curved) {
  if (!pts || !pts.length) return '';
  if (pts.length === 1) return `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  if (!curved || pts.length === 2) {
    return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  }
  // Smooth quadratic spline through midpoints
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q ${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
  return d;
}

export function cbArrowHead(x1, y1, x2, y2, kind, sw = 2) {
  if (!kind) return null;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.max(10, sw * 4.5);
  const spread = kind === 'triangle' ? 0.42 : 0.5;
  const ax = x2 - len * Math.cos(ang - spread);
  const ay = y2 - len * Math.sin(ang - spread);
  const bx = x2 - len * Math.cos(ang + spread);
  const by = y2 - len * Math.sin(ang + spread);
  if (kind === 'triangle') {
    return { d: `M ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ax.toFixed(1)} ${ay.toFixed(1)} L ${bx.toFixed(1)} ${by.toFixed(1)} Z`, fill: true };
  }
  if (kind === 'dot') {
    const r = Math.max(3, sw * 1.6);
    return { circle: { cx: x2, cy: y2, r }, fill: true };
  }
  if (kind === 'bar') {
    const px = -Math.sin(ang) * len * 0.5, py = Math.cos(ang) * len * 0.5;
    return { d: `M ${(x2 - px).toFixed(1)} ${(y2 - py).toFixed(1)} L ${(x2 + px).toFixed(1)} ${(y2 + py).toFixed(1)}`, fill: false };
  }
  return { d: `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${bx.toFixed(1)} ${by.toFixed(1)}`, fill: false };
}

export function cbMeasureText(text, fontSize = 18, fontFamily = 6) {
  const lines = String(text || ' ').split('\n');
  const lh = fontSize * 1.32;
  let maxW = 0;
  try {
    const cv = cbMeasureText._cv || (cbMeasureText._cv = document.createElement('canvas'));
    const g = cv.getContext('2d');
    g.font = `${fontSize}px ${cbFontCss(fontFamily)}`;
    for (const l of lines) maxW = Math.max(maxW, g.measureText(l || ' ').width);
  } catch (e) {
    for (const l of lines) maxW = Math.max(maxW, (l.length || 1) * fontSize * 0.6);
  }
  return { w: Math.max(16, Math.ceil(maxW + 8)), h: Math.max(Math.ceil(lh), Math.ceil(lines.length * lh)) };
}

export function cbFontCss(fontFamily) {
  if (fontFamily === 3) return 'ui-monospace, "JetBrains Mono", Menlo, monospace';
  if (fontFamily === 1 || fontFamily === 5) return '"Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
  return '"Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", Helvetica, Arial, sans-serif';
}

// --- Convert legacy old-board data or lighting fixtures without Excalidraw ---
export function cbNormalizeSkeleton(sk, regenId = false) {
  const out = [];
  const id = regenId ? cbNewId('el') : (sk.id || cbNewId('el'));
  const el = cbNewEl({
    ...sk,
    id,
    width: sk.width || 0,
    height: sk.height || 0,
  });
  delete el.label;
  if (el.type === 'text') {
    const m = cbMeasureText(el.text || '', el.fontSize || 18, el.fontFamily || 6);
    if (!el.width) el.width = m.w;
    if (!el.height) el.height = m.h;
    if (el.textAlign === 'center' && sk.x != null && !sk._anchored) {
      el.x = sk.x - el.width / 2;
    } else if (el.textAlign === 'right' && sk.x != null && !sk._anchored) {
      el.x = sk.x - el.width;
    }
    el.originalText = el.text;
    el.lineHeight = 1.32;
  }
  if (Array.isArray(el.points) && el.points.length) {
    const b = cbElBox(el);
    el.width = b.w;
    el.height = b.h;
  }
  out.push(el);
  if (sk.label && sk.label.text) {
    const tid = id + '~l';
    const fz = sk.label.fontSize || 16;
    const m = cbMeasureText(sk.label.text, fz, sk.label.fontFamily || 6);
    el.boundElements = [...(el.boundElements || []), { type: 'text', id: tid }];
    out.push(cbNewEl({
      id: tid,
      type: 'text',
      containerId: id,
      text: sk.label.text,
      originalText: sk.label.text,
      fontSize: fz,
      fontFamily: sk.label.fontFamily || 6,
      textAlign: sk.label.textAlign || 'center',
      verticalAlign: sk.label.verticalAlign || 'middle',
      strokeColor: sk.label.strokeColor || CB_TEXT,
      x: el.x + (el.width - m.w) / 2,
      y: el.y + (el.height - m.h) / 2,
      width: m.w,
      height: m.h,
      lineHeight: 1.32,
      groupIds: el.groupIds || [],
      customData: el.customData,
    }));
  }
  return out;
}

function cbPoly(x, y, pts) {
  return {
    type: 'line',
    x: x + pts[0][0],
    y: y + pts[0][1],
    points: pts.map(q => [q[0] - pts[0][0], q[1] - pts[0][1]]),
    roundness: null,
  };
}

export function cbBuildFixture(key, cx, cy, dev) {
  const fx = dev ? { fx: key, dev: dev.key } : { fx: key };
  const base = { roughness: 0, strokeWidth: 2, fillStyle: 'solid', customData: fx };
  const label = (t, dy) => ({
    type: 'text', x: cx, y: cy + dy, text: dev ? dev.label : t,
    fontSize: 16, fontFamily: 2, textAlign: 'center', strokeColor: CB_TEXT2, customData: fx,
  });
  const body = (x, y, w, h, stroke, bg) => ({
    ...base, type: 'rectangle', x, y, width: w, height: h,
    strokeColor: stroke, backgroundColor: bg || CB_CARD_BG, roundness: { type: 3 },
  });
  const main = (el) => ({ ...el, customData: { ...el.customData, main: 1 } });
  const cone = (x, y, pts, col, op) => ({ ...base, ...cbPoly(x, y, pts), strokeColor: col, backgroundColor: col, opacity: op });

  let sks = [];
  if (key === 'spot') sks = [
    cone(cx + 28, cy, [[0, -10], [240, -80], [240, 80], [0, 10], [0, -10]], CB_LIGHT, 22),
    main(body(cx - 28, cy - 18, 56, 36, CB_LIGHT)), label('Прожектор', 28),
  ];
  else if (key === 'panel') sks = [
    cone(cx + 8, cy, [[0, -45], [220, -150], [220, 150], [0, 45], [0, -45]], '#fde68a', 14),
    main(body(cx - 8, cy - 45, 16, 90, '#fde68a')), label('LED-панель', 54),
  ];
  else if (key === 'tube') sks = [
    { ...base, type: 'ellipse', x: cx - 110, y: cy - 40, width: 220, height: 80, strokeColor: '#fde68a', backgroundColor: '#fde68a', opacity: 12 },
    main(body(cx - 70, cy - 5, 140, 10, '#fde68a')), label('Трубка', 48),
  ];
  else if (key === 'camera') sks = [
    { ...base, type: 'line', x: cx + 36 + 240, y: cy - 97, points: [[0, 0], [-240, 97], [0, 194]], strokeColor: CB_TEXT2, strokeStyle: 'dashed', strokeWidth: 1, opacity: 70, roundness: null },
    body(cx - 30, cy - 20, 50, 40, CB_TEXT), body(cx + 20, cy - 10, 16, 20, CB_TEXT, CB_TEXT), label('Камера A', 30),
  ];
  else if (key === 'actor') sks = [
    { ...base, type: 'ellipse', x: cx - 22, y: cy - 22, width: 44, height: 44, strokeColor: '#d97757', backgroundColor: '#d97757' },
    cone(cx + 20, cy, [[0, -9], [14, 0], [0, 9], [0, -9]], '#d97757', 100), label('Актёр', 30),
  ];
  else if (key === 'flag') sks = [body(cx - 60, cy - 6, 120, 12, CB_DIM, '#0b0b0a'), label('Флаг', 14)];
  else if (key === 'bounce') sks = [body(cx - 60, cy - 6, 120, 12, CB_TEXT, CB_TEXT), label('Отражатель', 14)];
  else if (key === 'frame') sks = [{ ...body(cx - 60, cy - 6, 120, 12, CB_TEXT, 'transparent'), strokeStyle: 'dashed' }, label('Рама · рассеиватель', 14)];
  else if (key === 'window') sks = [
    body(cx - 80, cy - 7, 160, 14, '#93c5fd', CB_BG),
    { ...base, type: 'line', x: cx - 78, y: cy, points: [[0, 0], [156, 0]], strokeColor: '#93c5fd', strokeWidth: 1, roundness: null }, label('Окно', 16),
  ];
  else if (key === 'sun') sks = [
    { ...base, type: 'ellipse', x: cx - 84, y: cy - 20, width: 40, height: 40, strokeColor: CB_LIGHT, backgroundColor: CB_LIGHT },
    { ...base, type: 'arrow', x: cx - 36, y: cy, points: [[0, 0], [130, 0]], strokeColor: CB_LIGHT, strokeStyle: 'dashed', startArrowhead: null, endArrowhead: 'triangle', roundness: null },
    label('Солнце', 28),
  ];

  const gid = cbNewId('fx');
  return sks.flatMap(sk => cbNormalizeSkeleton(sk, true)).map(e => ({ ...e, groupIds: [gid] }));
}

export function cbConvertOldBoard(data) {
  const out = [], byId = new Map();
  const mark = () => ({ cfc: 1, cv: 1 });
  const alphaHex = (c, a) => /^#[0-9a-f]{6}$/i.test(c || '') ? c + Math.round(a * 255).toString(16).padStart(2, '0') : c;
  const shapes = (data && data.shapes) || [];
  for (const s of shapes) {
    const id = 'o~' + s.id;
    const base = {
      id,
      strokeColor: s.sc || CB_TEXT,
      opacity: Math.round((s.op === undefined ? 1 : s.op) * 100),
      groupIds: s.g ? ['o~' + s.g] : [],
      customData: mark(),
    };
    let sk;
    if (s.k === 'text') {
      sk = { ...base, type: 'text', x: s.x, y: s.y, text: s.text || ' ', fontSize: s.fz || 20, fontFamily: 2, textAlign: s.ta || 'left' };
    } else {
      const style = { strokeWidth: s.sw || 2, strokeStyle: s.sd || 'solid', roughness: s.ro === undefined ? 0 : s.ro };
      if (s.pts && s.pts.length > 1) {
        const p0 = s.pts[0];
        const arrow = s.k === 'arrow' || !!(s.t1 || s.t2) || s.a1 === 'arrow' || s.a2 === 'arrow';
        sk = {
          ...base, ...style, type: arrow ? 'arrow' : 'line', x: p0[0], y: p0[1],
          points: s.pts.map(q => [q[0] - p0[0], q[1] - p0[1]]),
          roundness: s.curved ? { type: 2 } : null,
        };
        if (arrow) { sk.startArrowhead = s.a1 === 'arrow' ? 'arrow' : null; sk.endArrowhead = s.a2 === 'arrow' ? 'arrow' : null; }
      } else {
        const fill = !!s.bg && s.bg !== 'transparent';
        sk = {
          ...base, ...style, type: s.k === 'rect' ? 'rectangle' : s.k,
          x: s.x, y: s.y, width: Math.max(1, s.w), height: Math.max(1, s.h),
          backgroundColor: fill ? ((s.fs || 'solid') === 'solid' ? alphaHex(s.bg, 0.22) : s.bg) : 'transparent',
          fillStyle: s.fs === 'cross' ? 'cross-hatch' : (s.fs === 'hachure' ? 'hachure' : 'solid'),
          roundness: (s.rd && !s.ro && s.k === 'rect') ? { type: 3, value: 26 } : null,
        };
      }
      if (s.label && s.label.text) {
        sk.label = { text: s.label.text, fontSize: s.label.fz || 20, fontFamily: 2, strokeColor: s.label.sc || CB_TEXT, textAlign: s.label.ta || 'center' };
      }
    }
    const els = cbNormalizeSkeleton(sk, false);
    els.forEach(e => { byId.set(e.id, e); out.push(e); });
  }
  for (const s of shapes) {
    const a = byId.get('o~' + s.id);
    if (!a || a.type !== 'arrow') continue;
    [['startBinding', s.t1], ['endBinding', s.t2]].forEach(([k, t]) => {
      if (!t) return;
      a[k] = { elementId: t, focus: 0, gap: 7 };
      const h = byId.get(t);
      if (h) h.boundElements = [...(h.boundElements || []), { type: 'arrow', id: a.id }];
    });
  }
  for (const k of (data && data.strokes) || []) {
    const p = k.p || [];
    if (p.length < 6) continue;
    const x0 = p[0], y0 = p[1], pts = [], pr = [];
    for (let i = 0; i + 2 < p.length; i += 3) {
      pts.push([p[i] - x0, p[i + 1] - y0]);
      pr.push(Math.max(0.05, Math.min(1, p[i + 2] || 0.5)));
    }
    const id = 'o~' + k.id;
    const el = cbNewEl({
      id, type: 'freedraw', x: x0, y: y0, points: pts, pressures: pr,
      simulatePressure: false, strokeWidth: Math.max(0.25, Math.round((k.w || 4) / 6 * 100) / 100),
      strokeColor: k.c || CB_TEXT, opacity: k.op || 100, customData: mark(),
    });
    const b = cbElBox(el); el.width = b.w; el.height = b.h;
    out.push(el);
  }
  return out;
}

export function cbConvertOldScheme(sch) {
  const out = [];
  const starPts = (w, h) => {
    const cx = w / 2, cy = h / 2, oR = Math.min(w, h) / 2, iR = oR * 0.45, r = [];
    for (let i = 0; i < 10; i++) { const rad = i % 2 === 0 ? oR : iR, a = Math.PI / 5 * i - Math.PI / 2; r.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]); }
    r.push(r[0]);
    return r;
  };
  for (const el of (sch && sch.elements) || []) {
    const id = 's~' + el.id, c = el.color || CB_LIGHT;
    const x = +el.x || 0, y = +el.y || 0, w = Math.max(4, +el.w || 100), h = Math.max(4, +el.h || 100);
    const groupIds = el.label ? [id + '~g'] : [];
    const mark = { cfc: 1, cv: 1 };
    const fill = { strokeColor: c, backgroundColor: c, fillStyle: 'solid', strokeWidth: 2, roughness: 0, groupIds, customData: mark };
    let sk = null;
    if (el.type === 'rect') sk = { ...fill, type: 'rectangle', x, y, width: w, height: h, roundness: { type: 3 } };
    else if (el.type === 'circle') sk = { ...fill, type: 'ellipse', x, y, width: w, height: h };
    else if (el.type === 'diamond') sk = { ...fill, type: 'diamond', x, y, width: w, height: h };
    else if (el.type === 'triangle') sk = { ...fill, ...cbPoly(x, y, [[w / 2, 0], [w, h], [0, h], [w / 2, 0]]) };
    else if (el.type === 'star') sk = { ...fill, ...cbPoly(x, y, starPts(w, h)) };
    else if (el.type === 'arrow') sk = { ...fill, type: 'arrow', x, y: y + h, points: [[0, 0], [w, -h]], backgroundColor: 'transparent', strokeWidth: 4, startArrowhead: null, endArrowhead: 'triangle', roundness: null };
    else if (el.type === 'text') sk = { type: 'text', x: x + 8, y: y + 8, text: el.text || ' ', fontSize: 30, fontFamily: 2, strokeColor: c, groupIds, customData: mark };
    if (!sk) continue;
    out.push(...cbNormalizeSkeleton({ ...sk, id }, false));
    if (el.label) {
      out.push(...cbNormalizeSkeleton({
        id: id + '~l', type: 'text', x: x + w / 2, y: y + h + 8, text: el.label,
        fontSize: 22, fontFamily: 2, textAlign: 'center', strokeColor: CB_TEXT, groupIds, customData: mark,
      }, false));
    }
  }
  return out;
}
