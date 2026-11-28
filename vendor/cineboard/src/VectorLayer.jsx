import React from 'react';
import {
  CB_TEXT, CB_ACCENT, cbElBox, cbRotatedBox, cbFreehandPath, cbLinePath, cbArrowHead, cbFontCss, cbAutoSides, cbCordBezier,
} from './geometry.js';
import { resolveArrowPoints } from './export.js';

const ElementSvg = React.memo(function ElementSvg({ el, resolvedPts, containerBox, hidden }) {
  if (!el || el.isDeleted || hidden) return null;
  const b = cbElBox(el);
  const op = Math.max(0, Math.min(1, (el.opacity ?? 100) / 100));
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const rot = el.angle ? `rotate(${(el.angle * 180 / Math.PI).toFixed(2)} ${cx.toFixed(1)} ${cy.toFixed(1)})` : undefined;
  const sc = el.strokeColor || CB_TEXT;
  const fc = el.backgroundColor && el.backgroundColor !== 'transparent' ? el.backgroundColor : 'none';
  const sw = el.strokeWidth ?? 2;
  const dash = el.strokeStyle === 'dashed' ? '8 6' : el.strokeStyle === 'dotted' ? '2 5' : undefined;

  if (el.type === 'freedraw') {
    const d = cbFreehandPath(el);
    if (!d) return null;
    const tf = el.angle
      ? `${rot} translate(${el.x.toFixed(1)} ${el.y.toFixed(1)})`
      : `translate(${el.x.toFixed(1)} ${el.y.toFixed(1)})`;
    return <path d={d} transform={tf} fill={sc} opacity={op} />;
  }

  if (el.type === 'rectangle') {
    const rx = el.roundness ? Math.min(16, Math.min(b.w, b.h) * 0.18) : 0;
    return (
      <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={rx}
        fill={fc} stroke={sc} strokeWidth={sw} strokeDasharray={dash} opacity={op} transform={rot} />
    );
  }

  if (el.type === 'ellipse') {
    return (
      <ellipse cx={cx} cy={cy} rx={Math.max(0.5, b.w / 2)} ry={Math.max(0.5, b.h / 2)}
        fill={fc} stroke={sc} strokeWidth={sw} strokeDasharray={dash} opacity={op} transform={rot} />
    );
  }

  if (el.type === 'diamond') {
    const pts = `${cx},${b.y} ${b.x + b.w},${cy} ${cx},${b.y + b.h} ${b.x},${cy}`;
    return (
      <polygon points={pts} fill={fc} stroke={sc} strokeWidth={sw} strokeDasharray={dash}
        strokeLinejoin="round" opacity={op} transform={rot} />
    );
  }

  if (el.type === 'line' || el.type === 'arrow') {
    const pts = resolvedPts || el.points || [];
    if (pts.length < 2) return null;
    const d = cbLinePath(pts, !!el.roundness);
    const closedFill = el.type === 'line' && pts.length >= 3 ? fc : 'none';
    const tf = el.angle
      ? `${rot} translate(${el.x.toFixed(1)} ${el.y.toFixed(1)})`
      : `translate(${el.x.toFixed(1)} ${el.y.toFixed(1)})`;
    const head1 = el.type === 'arrow' ? cbArrowHead(pts[1][0], pts[1][1], pts[0][0], pts[0][1], el.startArrowhead, sw) : null;
    const head2 = el.type === 'arrow' ? cbArrowHead(pts[pts.length - 2][0], pts[pts.length - 2][1], pts[pts.length - 1][0], pts[pts.length - 1][1], el.endArrowhead, sw) : null;
    const renderHead = (h, k) => {
      if (!h) return null;
      if (h.circle) return <circle key={k} cx={h.circle.cx} cy={h.circle.cy} r={h.circle.r} fill={sc} />;
      return <path key={k} d={h.d} fill={h.fill ? sc : 'none'} stroke={h.fill ? 'none' : sc} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />;
    };
    return (
      <g transform={tf} opacity={op}>
        <path d={d} fill={closedFill} stroke={sc} strokeWidth={sw} strokeDasharray={dash} strokeLinecap="round" strokeLinejoin="round" />
        {renderHead(head1, 'h1')}
        {renderHead(head2, 'h2')}
      </g>
    );
  }

  if (el.type === 'text') {
    const fz = el.fontSize || 18;
    const lh = fz * (el.lineHeight || 1.32);
    const lines = String(el.text || '').split('\n');
    const align = el.textAlign || 'left';
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
    let tx = b.x, ty = b.y;
    if (containerBox) {
      tx = align === 'center' ? containerBox.x + containerBox.w / 2 : align === 'right' ? containerBox.x + containerBox.w - 8 : containerBox.x + 8;
      ty = containerBox.y + Math.max(4, (containerBox.h - lines.length * lh) / 2);
    } else {
      if (align === 'center') tx = b.x + b.w / 2;
      else if (align === 'right') tx = b.x + b.w;
    }
    return (
      <text
        x={tx} y={ty}
        fill={sc} fontSize={fz} fontFamily={cbFontCss(el.fontFamily)}
        textAnchor={anchor} dominantBaseline="text-before-edge"
        opacity={op} transform={rot}
        style={{ whiteSpace: 'pre', userSelect: 'none' }}
      >
        {lines.map((line, i) => (
          <tspan key={i} x={tx} dy={i === 0 ? 0 : lh}>{line || ' '}</tspan>
        ))}
      </text>
    );
  }

  return null;
});

export const VectorLayer = React.memo(function VectorLayer({
  view, size, elements, cardItems, cardBoxes, sceneIds,
  draftShape, liveCord, editingTextId,
  selectionBox, selectedBounds, cardOnlySelection, canRotate,
  bindHighlight, linkTargetRect, marquee, eraserTrail,
  selLinkId, onSelectLink, onSelectCordEl,
  onHandleDown, onRotateDown,
}) {
  const z = view.z || 1;
  const vx = -view.x, vy = -view.y;
  const vw = (size.w || 1200) / z, vh = (size.h || 800) / z;
  const invZ = 1 / z;

  const elMap = new Map();
  for (const e of elements) if (!e.isDeleted) elMap.set(e.id, e);
  const getAnyBox = (id) => {
    if (!id) return null;
    if (cardBoxes && cardBoxes.has(id)) return cardBoxes.get(id);
    const e = elMap.get(id);
    return e ? cbRotatedBox(e) : null;
  };

  // Scene links (card -> scene) rendered as smooth Bezier cords!
  const sceneLinks = [];
  for (const c of cardItems) {
    if (c.type === 'scene' || !c.r.sceneId || !sceneIds.has(c.r.sceneId)) continue;
    const sb = cardBoxes.get(c.r.sceneId);
    if (!sb) continue;
    const [p1, p2] = cbAutoSides(c.box, sb);
    const bez = cbCordBezier(p1, p2);
    sceneLinks.push({ id: c.r.id, type: c.type, sceneId: c.r.sceneId, p1, p2, bez });
  }

  // Bound patch cords between cards/shapes (`customData.cord` or bound card-to-card arrows)
  const cordEls = [];
  const regularEls = [];
  for (const el of elements) {
    if (el.isDeleted) continue;
    const isCord = el.type === 'arrow' && el.startBinding && el.endBinding
      && ((el.customData && el.customData.cord) || (cardBoxes.has(el.startBinding.elementId) && cardBoxes.has(el.endBinding.elementId)));
    if (isCord) {
      const ba = getAnyBox(el.startBinding.elementId);
      const bb = getAnyBox(el.endBinding.elementId);
      if (ba && bb) {
        const [p1, p2] = cbAutoSides(ba, bb, el.customData && el.customData.s1, el.customData && el.customData.s2);
        cordEls.push({ el, p1, p2, bez: cbCordBezier(p1, p2) });
        continue;
      }
    }
    regularEls.push(el);
  }

  const handleSize = 9 * invZ;
  const handles = selectedBounds ? (cardOnlySelection ? [
    ['nw', selectedBounds.x, selectedBounds.y, 'nwse-resize'],
    ['ne', selectedBounds.x + selectedBounds.w, selectedBounds.y, 'nesw-resize'],
    ['se', selectedBounds.x + selectedBounds.w, selectedBounds.y + selectedBounds.h, 'nwse-resize'],
    ['sw', selectedBounds.x, selectedBounds.y + selectedBounds.h, 'nesw-resize'],
  ] : [
    ['nw', selectedBounds.x, selectedBounds.y, 'nwse-resize'],
    ['n', selectedBounds.x + selectedBounds.w / 2, selectedBounds.y, 'ns-resize'],
    ['ne', selectedBounds.x + selectedBounds.w, selectedBounds.y, 'nesw-resize'],
    ['e', selectedBounds.x + selectedBounds.w, selectedBounds.y + selectedBounds.h / 2, 'ew-resize'],
    ['se', selectedBounds.x + selectedBounds.w, selectedBounds.y + selectedBounds.h, 'nwse-resize'],
    ['s', selectedBounds.x + selectedBounds.w / 2, selectedBounds.y + selectedBounds.h, 'ns-resize'],
    ['sw', selectedBounds.x, selectedBounds.y + selectedBounds.h, 'nesw-resize'],
    ['w', selectedBounds.x, selectedBounds.y + selectedBounds.h / 2, 'ew-resize'],
  ]) : [];

  return (
    <svg
      className="cb-svg-layer"
      viewBox={`${vx} ${vy} ${vw} ${vh}`}
      width={size.w || 1200}
      height={size.h || 800}
    >
      {/* Smooth Bezier patch cords from cards to their assigned scene */}
      {sceneLinks.map(l => {
        const isSel = selLinkId === l.id;
        return (
          <g key={'lnk-' + l.id} className="cb-cord-group">
            <path d={l.bez.d} fill="none" stroke="transparent" strokeWidth={14 * invZ}
              style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (onSelectLink) onSelectLink({ kind: 'scene', id: l.id, type: l.type, sceneId: l.sceneId, mx: l.bez.mx, my: l.bez.my });
              }} />
            <path d={l.bez.d} fill="none" stroke="#1a1918" strokeWidth={4.5 * invZ} opacity={0.65} strokeLinecap="round" />
            <path d={l.bez.d} fill="none"
              stroke={isSel ? '#f0eee6' : CB_ACCENT}
              strokeWidth={(isSel ? 2.8 : 2) * invZ}
              opacity={isSel ? 1 : 0.88} strokeLinecap="round" />
            <circle cx={l.p1.x} cy={l.p1.y} r={3.6 * invZ} fill={isSel ? '#f0eee6' : CB_ACCENT} stroke="#1a1918" strokeWidth={1.2 * invZ} />
            <circle cx={l.p2.x} cy={l.p2.y} r={3.6 * invZ} fill={isSel ? '#f0eee6' : CB_ACCENT} stroke="#1a1918" strokeWidth={1.2 * invZ} />
          </g>
        );
      })}

      {/* Smooth Bezier patch cords between cards / elements */}
      {cordEls.map(({ el, p1, p2, bez }) => {
        const isSel = selLinkId === el.id;
        const col = el.strokeColor && el.strokeColor !== CB_TEXT ? el.strokeColor : '#a6a39a';
        return (
          <g key={'cord-' + el.id} className="cb-cord-group">
            <path d={bez.d} fill="none" stroke="transparent" strokeWidth={14 * invZ}
              style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (onSelectCordEl) onSelectCordEl({ kind: 'el', id: el.id, mx: bez.mx, my: bez.my });
              }} />
            <path d={bez.d} fill="none" stroke="#1a1918" strokeWidth={4.5 * invZ} opacity={0.65} strokeLinecap="round" />
            <path d={bez.d} fill="none"
              stroke={isSel ? '#f0eee6' : col}
              strokeWidth={(isSel ? 2.8 : 2) * invZ}
              strokeDasharray={el.strokeStyle === 'dashed' ? `${7 * invZ} ${5 * invZ}` : undefined}
              opacity={isSel ? 1 : 0.85} strokeLinecap="round" />
            <circle cx={p1.x} cy={p1.y} r={3.4 * invZ} fill={isSel ? '#f0eee6' : col} stroke="#1a1918" strokeWidth={1.2 * invZ} />
            <circle cx={p2.x} cy={p2.y} r={3.4 * invZ} fill={isSel ? '#f0eee6' : col} stroke="#1a1918" strokeWidth={1.2 * invZ} />
          </g>
        );
      })}

      {/* Finished vector elements */}
      {regularEls.map(el => {
        const resolvedPts = (el.type === 'arrow' && (el.startBinding || el.endBinding))
          ? resolveArrowPoints(el, elMap, cardBoxes)
          : null;
        const cBox = el.containerId && elMap.has(el.containerId) ? cbElBox(elMap.get(el.containerId)) : null;
        return (
          <ElementSvg key={el.id} el={el} resolvedPts={resolvedPts} containerBox={cBox} hidden={el.id === editingTextId} />
        );
      })}

      {/* Live elastic cord being pulled from a card socket */}
      {liveCord && (() => {
        const bez = cbCordBezier(liveCord.p1, liveCord.p2);
        return (
          <g>
            <path d={bez.d} fill="none" stroke="#1a1918" strokeWidth={5 * invZ} opacity={0.7} strokeLinecap="round" />
            <path d={bez.d} fill="none" stroke={liveCord.snapped ? '#f0eee6' : CB_ACCENT}
              strokeWidth={2.5 * invZ} strokeLinecap="round" />
            <circle cx={liveCord.p1.x} cy={liveCord.p1.y} r={4.5 * invZ} fill={CB_ACCENT} stroke="#1a1918" strokeWidth={1.4 * invZ} />
            <circle cx={liveCord.p2.x} cy={liveCord.p2.y} r={5.5 * invZ}
              fill={liveCord.snapped ? CB_ACCENT : '#1e1d1c'}
              stroke={liveCord.snapped ? '#f0eee6' : CB_ACCENT} strokeWidth={1.8 * invZ} />
          </g>
        );
      })()}

      {/* Draft shape being drawn (live freehand ink renders directly on GPU canvas overlay) */}
      {draftShape && (
        <ElementSvg el={draftShape}
          resolvedPts={draftShape.type === 'arrow' ? resolveArrowPoints(draftShape, elMap, cardBoxes) : null} />
      )}

      {/* Binding hover highlight (arrow snapping to card/shape) */}
      {bindHighlight && (
        <rect
          x={bindHighlight.x - 5 * invZ} y={bindHighlight.y - 5 * invZ}
          width={bindHighlight.w + 10 * invZ} height={bindHighlight.h + 10 * invZ}
          rx={10 * invZ} fill="rgba(217,119,87,0.10)" stroke={CB_ACCENT} strokeWidth={2 * invZ}
        />
      )}

      {/* First picked item in Link mode */}
      {linkTargetRect && (
        <rect
          x={linkTargetRect.x - 5 * invZ} y={linkTargetRect.y - 5 * invZ}
          width={linkTargetRect.w + 10 * invZ} height={linkTargetRect.h + 10 * invZ}
          rx={10 * invZ} fill="none" stroke={CB_ACCENT} strokeWidth={2.5 * invZ}
        />
      )}

      {/* Selection bounding frame + resize/rotate handles */}
      {selectedBounds && (
        <g>
          <rect
            x={selectedBounds.x - 3 * invZ} y={selectedBounds.y - 3 * invZ}
            width={selectedBounds.w + 6 * invZ} height={selectedBounds.h + 6 * invZ}
            fill="none" stroke={CB_ACCENT} strokeWidth={1.5 * invZ}
          />
          {handles.map(([pos, hx, hy, cur]) => (
            <rect key={pos}
              x={hx - handleSize / 2} y={hy - handleSize / 2}
              width={handleSize} height={handleSize} rx={2 * invZ}
              fill="#1e1d1c" stroke={CB_ACCENT} strokeWidth={1.6 * invZ}
              style={{ pointerEvents: 'all', cursor: cur }}
              onPointerDown={(e) => { e.stopPropagation(); onHandleDown(e, pos); }}
            />
          ))}
          {canRotate && (
            <g style={{ pointerEvents: 'all', cursor: 'grab' }}
               onPointerDown={(e) => { e.stopPropagation(); onRotateDown(e); }}>
              <line
                x1={selectedBounds.x + selectedBounds.w / 2} y1={selectedBounds.y - 3 * invZ}
                x2={selectedBounds.x + selectedBounds.w / 2} y2={selectedBounds.y - 26 * invZ}
                stroke={CB_ACCENT} strokeWidth={1.4 * invZ}
              />
              <circle
                cx={selectedBounds.x + selectedBounds.w / 2} cy={selectedBounds.y - 28 * invZ}
                r={5.5 * invZ} fill="#1e1d1c" stroke={CB_ACCENT} strokeWidth={1.6 * invZ}
              />
            </g>
          )}
        </g>
      )}

      {/* Rubber-band marquee */}
      {marquee && (
        <rect
          x={Math.min(marquee.x0, marquee.x1)} y={Math.min(marquee.y0, marquee.y1)}
          width={Math.abs(marquee.x1 - marquee.x0)} height={Math.abs(marquee.y1 - marquee.y0)}
          fill="rgba(217,119,87,0.12)" stroke={CB_ACCENT} strokeWidth={1.2 * invZ}
        />
      )}

      {/* Eraser swipe trail */}
      {eraserTrail && eraserTrail.length > 1 && (
        <path
          d={cbLinePath(eraserTrail, false)}
          fill="none" stroke="rgba(240,238,230,0.45)" strokeWidth={12 * invZ}
          strokeLinecap="round" strokeLinejoin="round"
        />
      )}
    </svg>
  );
});
