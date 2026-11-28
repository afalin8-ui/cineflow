import {
  CB_BG, CB_CARD_BG, CB_BORDER, CB_TEXT, CB_TEXT2, CB_MUTED, CB_ACCENT, CB_STICKY_INK,
  cbElBox, cbRotatedBox, cbUnionBoxes, cbCardGeo, cbEdgePoint, cbAutoSides, cbCordBezier, cbFreehandPath, cbLinePath, cbArrowHead, cbFontCss,
} from './geometry.js';

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => resolve(im);
    im.onerror = () => {
      // Retry without crossOrigin if remote server doesn't send ACAO
      if (src.startsWith('http')) {
        const im2 = new Image();
        im2.onload = () => resolve(im2);
        im2.onerror = () => resolve(null);
        im2.src = src;
      } else resolve(null);
    };
    im.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawWrappedText(ctx, text, x, y, maxW, maxH, lineHeight, align = 'left') {
  const paras = String(text || '').split('\n');
  let cy = y;
  for (const para of paras) {
    const words = para.split(/\s+/);
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxW && line) {
        drawAligned(ctx, line, x, cy, maxW, align);
        cy += lineHeight;
        if (maxH && cy > y + maxH) return;
        line = w;
      } else {
        line = test;
      }
    }
    drawAligned(ctx, line, x, cy, maxW, align);
    cy += lineHeight;
    if (maxH && cy > y + maxH) return;
  }
}

function drawAligned(ctx, txt, x, y, maxW, align) {
  if (align === 'center') { ctx.textAlign = 'center'; ctx.fillText(txt, x + maxW / 2, y); }
  else if (align === 'right') { ctx.textAlign = 'right'; ctx.fillText(txt, x + maxW, y); }
  else { ctx.textAlign = 'left'; ctx.fillText(txt, x, y); }
}

function drawElementOnCtx(ctx, el, elMap, cardBoxes, overrideColor) {
  if (!el || el.isDeleted) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, (el.opacity ?? 100) / 100));
  const b = cbElBox(el);
  if (el.angle) {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    ctx.translate(cx, cy);
    ctx.rotate(el.angle);
    ctx.translate(-cx, -cy);
  }
  const stroke = overrideColor || el.strokeColor || CB_TEXT;
  const fill = el.backgroundColor && el.backgroundColor !== 'transparent' ? el.backgroundColor : null;
  const sw = el.strokeWidth || 2;
  if (el.strokeStyle === 'dashed') ctx.setLineDash([8, 6]);
  else if (el.strokeStyle === 'dotted') ctx.setLineDash([2, 5]);
  else ctx.setLineDash([]);

  if (el.type === 'freedraw') {
    const d = cbFreehandPath(el);
    if (d) {
      ctx.save();
      ctx.translate(el.x, el.y);
      ctx.fillStyle = stroke;
      ctx.fill(new Path2D(d));
      ctx.restore();
    }
  } else if (el.type === 'rectangle') {
    const r = el.roundness ? Math.min(16, Math.min(b.w, b.h) * 0.18) : 0;
    roundRect(ctx, b.x, b.y, b.w, b.h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke !== 'transparent' && sw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = sw; ctx.stroke(); }
  } else if (el.type === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, Math.max(1, b.w / 2), Math.max(1, b.h / 2), 0, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke !== 'transparent' && sw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = sw; ctx.stroke(); }
  } else if (el.type === 'diamond') {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    ctx.beginPath();
    ctx.moveTo(cx, b.y); ctx.lineTo(b.x + b.w, cy); ctx.lineTo(cx, b.y + b.h); ctx.lineTo(b.x, cy);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke !== 'transparent' && sw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = sw; ctx.stroke(); }
  } else if (el.type === 'line' || el.type === 'arrow') {
    const pts = resolveArrowPoints(el, elMap, cardBoxes);
    if (pts.length >= 2) {
      const p2d = new Path2D(cbLinePath(pts, !!el.roundness));
      ctx.save();
      ctx.translate(el.x, el.y);
      if (fill && el.type === 'line' && pts.length >= 3) {
        ctx.fillStyle = fill;
        ctx.fill(p2d);
      }
      if (stroke !== 'transparent' && sw > 0) {
        ctx.strokeStyle = stroke; ctx.lineWidth = sw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.stroke(p2d);
      }
      if (el.type === 'arrow') {
        ctx.setLineDash([]);
        const paintHead = (pA, pB, kind) => {
          const h = cbArrowHead(pA[0], pA[1], pB[0], pB[1], kind, sw);
          if (!h) return;
          if (h.circle) {
            ctx.beginPath(); ctx.arc(h.circle.cx, h.circle.cy, h.circle.r, 0, Math.PI * 2);
            ctx.fillStyle = stroke; ctx.fill();
          } else {
            const hp = new Path2D(h.d);
            if (h.fill) { ctx.fillStyle = stroke; ctx.fill(hp); }
            else { ctx.strokeStyle = stroke; ctx.lineWidth = sw; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(hp); }
          }
        };
        paintHead(pts[1], pts[0], el.startArrowhead);
        paintHead(pts[pts.length - 2], pts[pts.length - 1], el.endArrowhead);
      }
      ctx.restore();
    }
  } else if (el.type === 'text') {
    const fz = el.fontSize || 18;
    const lh = fz * (el.lineHeight || 1.32);
    ctx.font = `${fz}px ${cbFontCss(el.fontFamily)}`;
    ctx.fillStyle = stroke;
    ctx.textBaseline = 'top';
    let tx = b.x, ty = b.y, tw = Math.max(20, b.w);
    if (el.containerId && elMap.has(el.containerId)) {
      const host = cbElBox(elMap.get(el.containerId));
      const lines = String(el.text || '').split('\n');
      tx = host.x + 8; tw = Math.max(20, host.w - 16);
      ty = host.y + Math.max(4, (host.h - lines.length * lh) / 2);
    }
    const lines = String(el.text || '').split('\n');
    lines.forEach((l, i) => drawAligned(ctx, l, tx, ty + i * lh, tw, el.textAlign || 'left'));
  }
  ctx.restore();
}

export function resolveArrowPoints(el, elMap, cardBoxes) {
  const pts = (el.points || []).map(p => [p[0], p[1]]);
  if (pts.length < 2) return pts;
  const getBox = (id) => {
    if (!id) return null;
    if (cardBoxes && cardBoxes.has(id)) return cardBoxes.get(id);
    const e = elMap && elMap.get(id);
    return e && !e.isDeleted ? cbRotatedBox(e) : null;
  };
  const sb = el.startBinding && getBox(el.startBinding.elementId);
  const eb = el.endBinding && getBox(el.endBinding.elementId);
  if (sb) {
    const target = eb
      ? { x: eb.x + eb.w / 2, y: eb.y + eb.h / 2 }
      : { x: el.x + pts[pts.length - 1][0], y: el.y + pts[pts.length - 1][1] };
    const p = cbEdgePoint(sb, target, el.startBinding.gap || 8);
    pts[0] = [p.x - el.x, p.y - el.y];
  }
  if (eb) {
    const from = sb
      ? { x: sb.x + sb.w / 2, y: sb.y + sb.h / 2 }
      : { x: el.x + pts[0][0], y: el.y + pts[0][1] };
    const p = cbEdgePoint(eb, from, el.endBinding.gap || 8);
    pts[pts.length - 1] = [p.x - el.x, p.y - el.y];
  }
  return pts;
}

export async function exportBoardRaster({ cards, cardOrder, dimsMap, projectRatio, freeEls, backdrop, resolveMediaUrl, bg = CB_BG, padding = 32, maxDim = 0, format = 'image/png', quality = 0.92 }) {
  const liveEls = (freeEls || []).filter(e => !e.isDeleted);
  const cardItems = [];
  const cardBoxes = new Map();
  const orderIndex = new Map((cardOrder || []).map((id, i) => [id, i]));

  const pushCards = (type, list) => {
    for (const r of list || []) {
      const dims = dimsMap && dimsMap.get(r.id);
      const box = cbCardGeo(type, r, projectRatio, dims);
      cardBoxes.set(r.id, box);
      cardItems.push({ type, r, box, ord: orderIndex.has(r.id) ? orderIndex.get(r.id) : 1e6 + cardItems.length });
    }
  };
  pushCards('scene', cards.scenes);
  pushCards('doc', cards.docs);
  pushCards('frame', cards.frames);
  pushCards('ref', cards.refs);
  pushCards('sticky', cards.stickies);
  cardItems.sort((a, b) => a.ord - b.ord);

  const allBoxes = [
    ...cardItems.map(c => c.box),
    ...liveEls.map(cbRotatedBox),
  ];
  if (backdrop && backdrop.url) allBoxes.push({ x: backdrop.x || 0, y: backdrop.y || 0, w: backdrop.w || 1600, h: backdrop.h || 900 });
  const bounds = cbUnionBoxes(allBoxes);
  if (!bounds) return null;

  const bw = Math.max(1, bounds.w + padding * 2);
  const bh = Math.max(1, bounds.h + padding * 2);
  let scale = Math.min(2, Math.sqrt(22e6 / Math.max(1, bw * bh)));
  if (maxDim > 0) scale = Math.min(scale, maxDim / Math.max(bw, bh));
  const cw = Math.max(1, Math.round(bw * scale));
  const ch = Math.max(1, Math.round(bh * scale));

  const cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  let ctx;
  try { ctx = cv.getContext('2d', { colorSpace: 'display-p3' }) || cv.getContext('2d'); }
  catch (e) { ctx = cv.getContext('2d'); }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cw, ch);
  ctx.setTransform(scale, 0, 0, scale, -(bounds.x - padding) * scale, -(bounds.y - padding) * scale);

  // Backdrop (migrated lighting scheme raster)
  if (backdrop && backdrop.url) {
    const bImg = await loadImage(backdrop.url);
    if (bImg) {
      ctx.save(); ctx.globalAlpha = 0.8;
      ctx.drawImage(bImg, backdrop.x || 0, backdrop.y || 0, backdrop.w || 1600, backdrop.h || 900);
      ctx.restore();
    }
  }

  // Preload card images (preferring full-res Display P3 originals!)
  const imgMap = new Map();
  await Promise.all(cardItems.filter(c => c.type === 'ref' || c.type === 'frame').map(async (c) => {
    let url = c.type === 'ref' ? c.r.url : c.r.image;
    if (resolveMediaUrl && c.type === 'ref') {
      try { url = (await resolveMediaUrl(c.r, { fetchCloud: true })) || url; } catch (e) {}
    }
    const im = await loadImage(url);
    if (im) imgMap.set(c.r.id, im);
  }));

  // Draw cards
  for (const c of cardItems) {
    const { x, y, w, h } = c.box;
    ctx.save();
    if (c.type === 'ref' || c.type === 'frame') {
      const im = imgMap.get(c.r.id);
      if (im) {
        roundRect(ctx, x, y, w, h, 8);
        ctx.clip();
        if (c.type === 'frame') {
          const ar = im.naturalWidth / Math.max(1, im.naturalHeight);
          const boxAr = w / Math.max(1, h);
          let sx = 0, sy = 0, sw = im.naturalWidth, sh = im.naturalHeight;
          if (ar > boxAr) { sw = sh * boxAr; sx = (im.naturalWidth - sw) / 2; }
          else { sh = sw / boxAr; sy = (im.naturalHeight - sh) / 2; }
          ctx.drawImage(im, sx, sy, sw, sh, x, y, w, h);
        } else {
          ctx.drawImage(im, x, y, w, h);
        }
      } else {
        roundRect(ctx, x, y, w, h, 8);
        ctx.strokeStyle = '#6f6b63'; ctx.setLineDash([6, 4]); ctx.stroke();
      }
      ctx.restore();
      if (c.type === 'frame' && (c.r.frameNum || c.r.description)) {
        ctx.save();
        ctx.font = `13px ${cbFontCss(6)}`; ctx.fillStyle = CB_TEXT2; ctx.textBaseline = 'top';
        ctx.fillText(`${c.r.frameNum || ''}${c.r.description ? ' · ' + c.r.description : ''}`.slice(0, 60), x, y + h + 6);
        ctx.restore();
      }
      continue;
    }
    if (c.type === 'sticky') {
      roundRect(ctx, x, y, w, h, 10);
      ctx.fillStyle = c.r.color || '#fef08a'; ctx.fill();
      ctx.font = `16px ${cbFontCss(6)}`; ctx.fillStyle = CB_STICKY_INK; ctx.textBaseline = 'top';
      drawWrappedText(ctx, c.r.text || '', x + 14, y + 14, w - 28, h - 28, 22, 'left');
    } else {
      roundRect(ctx, x, y, w, h, 10);
      ctx.fillStyle = CB_CARD_BG; ctx.fill();
      ctx.strokeStyle = CB_BORDER; ctx.lineWidth = 1; ctx.stroke();
      ctx.textBaseline = 'top';
      const head = c.type === 'scene' ? `#${c.r.number || '—'}  ${c.r.title || 'Без названия'}` : (c.r.title || 'Без названия');
      ctx.font = `600 15px ${cbFontCss(6)}`; ctx.fillStyle = CB_TEXT;
      drawWrappedText(ctx, head, x + 14, y + 12, w - 28, 40, 20, 'left');
      if (c.r.content) {
        ctx.font = `13px ${cbFontCss(6)}`; ctx.fillStyle = CB_MUTED;
        drawWrappedText(ctx, String(c.r.content).replace(/[#*_`>]/g, ''), x + 14, y + 48, w - 28, h - 58, 18, 'left');
      }
    }
    ctx.restore();
  }

  // Scene links (smooth Bezier patch cords)
  const sceneIds = new Set((cards.scenes || []).map(s => s.id));
  ctx.save();
  ctx.lineCap = 'round';
  for (const c of cardItems) {
    if (c.type === 'scene' || !c.r.sceneId || !sceneIds.has(c.r.sceneId)) continue;
    const sb = cardBoxes.get(c.r.sceneId);
    if (!sb) continue;
    const [p1, p2] = cbAutoSides(c.box, sb);
    const bez = cbCordBezier(p1, p2);
    ctx.strokeStyle = CB_ACCENT; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.bezierCurveTo(bez.c1x, bez.c1y, bez.c2x, bez.c2y, p2.x, p2.y); ctx.stroke();
    ctx.fillStyle = CB_ACCENT;
    ctx.beginPath(); ctx.arc(p1.x, p1.y, 3.5, 0, Math.PI * 2); ctx.arc(p2.x, p2.y, 3.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // Free vector elements (bound cords rendered as Bezier curves too)
  const elMap = new Map(liveEls.map(e => [e.id, e]));
  for (const el of liveEls) {
    if (el.type === 'arrow' && el.startBinding && el.endBinding && el.customData && el.customData.cord) {
      const ba = cardBoxes.get(el.startBinding.elementId) || (elMap.has(el.startBinding.elementId) ? cbRotatedBox(elMap.get(el.startBinding.elementId)) : null);
      const bb = cardBoxes.get(el.endBinding.elementId) || (elMap.has(el.endBinding.elementId) ? cbRotatedBox(elMap.get(el.endBinding.elementId)) : null);
      if (ba && bb) {
        const [p1, p2] = cbAutoSides(ba, bb, el.customData.s1, el.customData.s2);
        const bez = cbCordBezier(p1, p2);
        ctx.save();
        ctx.strokeStyle = el.strokeColor || CB_ACCENT; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.bezierCurveTo(bez.c1x, bez.c1y, bez.c2x, bez.c2y, p2.x, p2.y); ctx.stroke();
        ctx.fillStyle = el.strokeColor || CB_ACCENT;
        ctx.beginPath(); ctx.arc(p1.x, p1.y, 3.5, 0, Math.PI * 2); ctx.arc(p2.x, p2.y, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        continue;
      }
    }
    drawElementOnCtx(ctx, el, elMap, cardBoxes);
  }

  if (format === 'dataurl/jpeg') {
    const url = cv.toDataURL('image/jpeg', quality);
    cv.width = 0; cv.height = 0;
    return url;
  }
  const blob = await new Promise(r => cv.toBlob(r, format, quality));
  cv.width = 0; cv.height = 0;
  return blob;
}

export async function exportBoardSvg({ cards, cardOrder, dimsMap, projectRatio, freeEls, backdrop, bg = CB_BG, padding = 32 }) {
  const liveEls = (freeEls || []).filter(e => !e.isDeleted);
  const cardItems = [];
  const cardBoxes = new Map();
  const orderIndex = new Map((cardOrder || []).map((id, i) => [id, i]));
  const pushCards = (type, list) => {
    for (const r of list || []) {
      const box = cbCardGeo(type, r, projectRatio, dimsMap && dimsMap.get(r.id));
      cardBoxes.set(r.id, box);
      cardItems.push({ type, r, box, ord: orderIndex.has(r.id) ? orderIndex.get(r.id) : 1e6 + cardItems.length });
    }
  };
  pushCards('scene', cards.scenes); pushCards('doc', cards.docs);
  pushCards('frame', cards.frames); pushCards('ref', cards.refs); pushCards('sticky', cards.stickies);
  cardItems.sort((a, b) => a.ord - b.ord);

  const allBoxes = [...cardItems.map(c => c.box), ...liveEls.map(cbRotatedBox)];
  if (backdrop && backdrop.url) allBoxes.push({ x: backdrop.x || 0, y: backdrop.y || 0, w: backdrop.w || 1600, h: backdrop.h || 900 });
  const bounds = cbUnionBoxes(allBoxes);
  if (!bounds) return null;

  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const vx = bounds.x - padding, vy = bounds.y - padding, vw = bounds.w + padding * 2, vh = bounds.h + padding * 2;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" width="${Math.round(vw)}" height="${Math.round(vh)}">`];
  parts.push(`<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${bg}" />`);
  if (backdrop && backdrop.url) {
    parts.push(`<image href="${esc(backdrop.url)}" x="${backdrop.x || 0}" y="${backdrop.y || 0}" width="${backdrop.w || 1600}" height="${backdrop.h || 900}" opacity="0.8" />`);
  }
  for (const c of cardItems) {
    const { x, y, w, h } = c.box;
    if ((c.type === 'ref' || c.type === 'frame') && (c.r.url || c.r.image)) {
      const u = c.type === 'ref' ? c.r.url : c.r.image;
      parts.push(`<image href="${esc(u)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${c.type === 'frame' ? 'xMidYMid slice' : 'none'}" />`);
    } else if (c.type === 'sticky') {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${esc(c.r.color || '#fef08a')}" />`);
      parts.push(`<text x="${x + 12}" y="${y + 26}" fill="${CB_STICKY_INK}" font-size="16" font-family="sans-serif">${esc((c.r.text || '').slice(0, 120))}</text>`);
    } else {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${CB_CARD_BG}" stroke="${CB_BORDER}" />`);
      const head = c.type === 'scene' ? `#${c.r.number || ''} ${c.r.title || ''}` : (c.r.title || '');
      parts.push(`<text x="${x + 14}" y="${y + 28}" fill="${CB_TEXT}" font-size="15" font-weight="600" font-family="sans-serif">${esc(head)}</text>`);
    }
  }
  const elMap = new Map(liveEls.map(e => [e.id, e]));
  for (const el of liveEls) {
    const b = cbElBox(el);
    const op = ((el.opacity ?? 100) / 100).toFixed(2);
    const tf = el.angle ? ` transform="rotate(${(el.angle * 180 / Math.PI).toFixed(2)} ${(b.x + b.w / 2).toFixed(1)} ${(b.y + b.h / 2).toFixed(1)})"` : '';
    const dash = el.strokeStyle === 'dashed' ? ' stroke-dasharray="8 6"' : el.strokeStyle === 'dotted' ? ' stroke-dasharray="2 5"' : '';
    const sc = esc(el.strokeColor || CB_TEXT);
    const fc = el.backgroundColor && el.backgroundColor !== 'transparent' ? esc(el.backgroundColor) : 'none';
    if (el.type === 'freedraw') {
      parts.push(`<path d="${cbFreehandPath(el)}" transform="translate(${el.x},${el.y})" fill="${sc}" opacity="${op}" />`);
    } else if (el.type === 'rectangle') {
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${el.roundness ? 10 : 0}" fill="${fc}" stroke="${sc}" stroke-width="${el.strokeWidth || 2}"${dash} opacity="${op}"${tf} />`);
    } else if (el.type === 'ellipse') {
      parts.push(`<ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" fill="${fc}" stroke="${sc}" stroke-width="${el.strokeWidth || 2}"${dash} opacity="${op}"${tf} />`);
    } else if (el.type === 'diamond') {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      parts.push(`<polygon points="${cx},${b.y} ${b.x + b.w},${cy} ${cx},${b.y + b.h} ${b.x},${cy}" fill="${fc}" stroke="${sc}" stroke-width="${el.strokeWidth || 2}"${dash} opacity="${op}"${tf} />`);
    } else if (el.type === 'line' || el.type === 'arrow') {
      const pts = resolveArrowPoints(el, elMap, cardBoxes);
      parts.push(`<path d="${cbLinePath(pts, !!el.roundness)}" transform="translate(${el.x},${el.y})" fill="${el.type === 'line' ? fc : 'none'}" stroke="${sc}" stroke-width="${el.strokeWidth || 2}" stroke-linecap="round" stroke-linejoin="round"${dash} opacity="${op}"${tf} />`);
    } else if (el.type === 'text') {
      const lines = String(el.text || '').split('\n');
      const fz = el.fontSize || 18, lh = fz * 1.32;
      lines.forEach((l, i) => {
        parts.push(`<text x="${b.x}" y="${b.y + fz + i * lh}" fill="${sc}" font-size="${fz}" font-family="sans-serif" opacity="${op}"${tf}>${esc(l)}</text>`);
      });
    }
  }
  parts.push('</svg>');
  return new Blob([parts.join('\n')], { type: 'image/svg+xml' });
}

export function exportInkForOcr(inkEls) {
  if (!inkEls || !inkEls.length) return null;
  const bounds = cbUnionBoxes(inkEls.map(cbRotatedBox));
  if (!bounds) return null;
  const pad = 24;
  const bw = Math.max(1, bounds.w + pad * 2), bh = Math.max(1, bounds.h + pad * 2);
  const k = Math.min(2.4, 1600 / Math.max(1, bw, bh));
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(bw * k));
  cv.height = Math.max(1, Math.round(bh * k));
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(k, 0, 0, k, -(bounds.x - pad) * k, -(bounds.y - pad) * k);
  const empty = new Map();
  for (const el of inkEls) drawElementOnCtx(ctx, { ...el, opacity: 100 }, empty, empty, '#101010');
  const url = cv.toDataURL('image/png');
  cv.width = 0; cv.height = 0;
  return { url, box: bounds };
}
