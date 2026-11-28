import React, { useEffect, useRef, useState } from 'react';
import {
  CB_STROKE_PALETTE, CB_FILL_PALETTE, CB_STICKY_COLORS, CB_MINI_COL, cbElBox, cbRotatedBox,
} from './geometry.js';

const Ico = ({ d, children, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
       strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    {d ? <path d={d} /> : children}
  </svg>
);

const TOOL_DEFS = [
  { id: 'select', label: 'Выбор (V)', icon: <Ico d="M4 4l7.07 17 2.51-7.39L21 11.07 4 4z" /> },
  { id: 'pan', label: 'Рука / Панорама (H · Пробел)', icon: <Ico d="M18 11V6a2 2 0 0 0-4 0v1M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8l-1.5-1.5a2 2 0 0 0-2.83 2.83L7 21h9a4 4 0 0 0 4-4v-5a2 2 0 0 0-2-2z" /> },
  { id: 'pen', label: 'Перо (P)', icon: <Ico d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /> },
  { id: 'marker', label: 'Маркер (M)', icon: <Ico><path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></Ico> },
  { id: 'eraser', label: 'Ластик (E)', icon: <Ico><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></Ico> },
  { sep: true },
  { id: 'rectangle', label: 'Прямоугольник (R)', icon: <Ico><rect x="4" y="5" width="16" height="14" rx="2" /></Ico> },
  { id: 'ellipse', label: 'Эллипс (O)', icon: <Ico><ellipse cx="12" cy="12" rx="8" ry="6.5" /></Ico> },
  { id: 'arrow', label: 'Стрелка (A)', icon: <Ico><path d="M5 19 19 5"/><path d="M9 5h10v10"/></Ico> },
  { id: 'line', label: 'Линия (L)', icon: <Ico d="M5 19 19 5" /> },
  { id: 'text', label: 'Текст (T)', icon: <Ico><path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/></Ico> },
];

export function LeftToolRail({
  tool, setTool, style, onStyleChange, phone, readOnly, styleOpen, setStyleOpen, hasElSelection,
}) {
  if (readOnly) return null;
  return (
    <div className={`cb-rail ${phone ? 'cb-rail-phone' : ''}`}
         data-cf="cb-rail"
         onPointerDown={(e) => e.stopPropagation()}
         onWheel={(e) => e.stopPropagation()}>
      {TOOL_DEFS.map((t, i) => t.sep ? (
        <div key={'s' + i} className="cb-rail-sep" />
      ) : (
        <button
          key={t.id}
          type="button"
          data-cb-tool={t.id}
          title={t.label}
          aria-pressed={tool === t.id}
          className={`cb-rail-btn ${tool === t.id ? 'on' : ''}`}
          onClick={() => { setTool(t.id); setStyleOpen(false); }}
        >
          {t.icon}
        </button>
      ))}
      <div className="cb-rail-sep" />
      <div className="cb-style-anchor">
        <button
          type="button"
          data-cf="cb-style-btn"
          title="Цвет, толщина, заливка"
          className={`cb-rail-btn ${styleOpen ? 'on' : ''}`}
          onClick={() => setStyleOpen(v => !v)}
        >
          <span className="cb-swatch-dot" style={{
            background: style.strokeColor || '#f0eee6',
            boxShadow: style.backgroundColor && style.backgroundColor !== 'transparent'
              ? `0 0 0 2px #1e1d1c, 0 0 0 4px ${style.backgroundColor}` : undefined,
          }} />
        </button>
        {styleOpen && (
          <div className="cb-popover" data-cf="cb-style-pop" onPointerDown={(e) => e.stopPropagation()}>
            <div className="cb-pop-label">{hasElSelection ? 'Цвет выделенного' : 'Цвет штриха'}</div>
            <div className="cb-swatches">
              {CB_STROKE_PALETTE.map(c => (
                <button key={c} type="button"
                  className={`cb-sw ${style.strokeColor === c ? 'on' : ''}`}
                  style={{ background: c }}
                  onClick={() => onStyleChange({ strokeColor: c })} />
              ))}
            </div>

            <div className="cb-pop-label">Заливка</div>
            <div className="cb-swatches">
              {CB_FILL_PALETTE.map(c => (
                <button key={c} type="button"
                  className={`cb-sw ${c === 'transparent' ? 'cb-sw-none' : ''} ${(style.backgroundColor || 'transparent') === c ? 'on' : ''}`}
                  style={c === 'transparent' ? undefined : { background: c }}
                  onClick={() => onStyleChange({ backgroundColor: c })} />
              ))}
            </div>

            <div className="cb-pop-label">Толщина</div>
            <div className="cb-seg-row">
              {[[1.5, 'Тонко'], [3, 'Средне'], [6, 'Жирно']].map(([w, lbl]) => (
                <button key={w} type="button"
                  className={`cb-seg-btn ${Math.abs((style.strokeWidth || 2) - w) < 0.8 ? 'on' : ''}`}
                  onClick={() => onStyleChange({ strokeWidth: w })}>
                  <span style={{ display: 'inline-block', width: 14, height: Math.min(5, w), borderRadius: 4, background: 'currentColor' }} />
                </button>
              ))}
            </div>

            <div className="cb-pop-label">Линия</div>
            <div className="cb-seg-row">
              {[['solid', 'Сплошная'], ['dashed', 'Пунктир'], ['dotted', 'Точки']].map(([st, lbl]) => (
                <button key={st} type="button" title={lbl}
                  className={`cb-seg-btn ${(style.strokeStyle || 'solid') === st ? 'on' : ''}`}
                  onClick={() => onStyleChange({ strokeStyle: st })}>
                  <svg width="20" height="10" viewBox="0 0 20 10">
                    <line x1="2" y1="5" x2="18" y2="5" stroke="currentColor" strokeWidth="2"
                      strokeDasharray={st === 'dashed' ? '4 3' : st === 'dotted' ? '1.5 3' : undefined} strokeLinecap="round" />
                  </svg>
                </button>
              ))}
            </div>

            <div className="cb-pop-label">Непрозрачность · {style.opacity ?? 100}%</div>
            <input type="range" min="15" max="100" step="5" value={style.opacity ?? 100}
              onChange={(e) => onStyleChange({ opacity: Number(e.target.value) })}
              className="cb-range" />
          </div>
        )}
      </div>
    </div>
  );
}

export function BottomBar({
  zoom, canUndo, canRedo, onUndo, onRedo, onZoomStep, onZoomFit, onZoomReset,
  penSeen, tool, onSetEraser, readOnly, phone,
}) {
  const holdRef = useRef(null);
  const isEraser = tool === 'eraser';

  const onEraserDown = (e) => {
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    holdRef.current = { t: Date.now(), was: isEraser };
    if (!isEraser) onSetEraser(true);
  };
  const onEraserUp = () => {
    const h = holdRef.current; holdRef.current = null;
    if (!h) return;
    if (h.was || Date.now() - h.t > 450) onSetEraser(false);
  };

  return (
    <div className={`cb-bottom-bar ${phone ? 'cb-bottom-phone' : ''}`}
         onPointerDown={(e) => e.stopPropagation()}
         onWheel={(e) => e.stopPropagation()}>
      {!readOnly && (
        <div className="cb-pill">
          <button type="button" className="cb-pill-btn" disabled={!canUndo} onClick={onUndo} title="Отменить (⌘Z)">
            <Ico size={16}><path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></Ico>
          </button>
          <button type="button" className="cb-pill-btn" disabled={!canRedo} onClick={onRedo} title="Повторить (⌘⇧Z)">
            <Ico size={16}><path d="m15 14 5-5-5-5"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/></Ico>
          </button>
        </div>
      )}

      <div className="cb-pill">
        <button type="button" className="cb-pill-btn" onClick={() => onZoomStep(-1)} title="Отдалить">
          <Ico size={15} d="M5 12h14" />
        </button>
        <button type="button" className="cb-pill-zoom" onClick={onZoomFit} onDoubleClick={onZoomReset}
                title="Вписать доску в экран · двойной клик — 100%">
          {Math.round((zoom || 1) * 100)}%
        </button>
        <button type="button" className="cb-pill-btn" onClick={() => onZoomStep(1)} title="Приблизить">
          <Ico size={15}><path d="M12 5v14"/><path d="M5 12h14"/></Ico>
        </button>
      </div>

      {!readOnly && penSeen && (
        <button
          type="button"
          data-cf="exc-eraser"
          aria-pressed={isEraser}
          className={`cb-pill cb-eraser-pill ${isEraser ? 'on' : ''}`}
          title={isEraser ? 'Ластик · нажмите, чтобы вернуть перо' : 'Ластик · нажмите или держите, пока стираете'}
          onPointerDown={onEraserDown}
          onPointerUp={onEraserUp}
          onPointerCancel={onEraserUp}
          onClick={(e) => { if (e.detail === 0) onSetEraser(!isEraser); }}
        >
          <Ico size={15}><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/></Ico>
          <span>Ластик</span>
        </button>
      )}
    </div>
  );
}

const OPEN_LABEL = { ref: 'Во весь экран', scene: 'Открыть сцену', doc: 'Открыть', frame: 'К сцене' };

export function SelectionActionPill({
  anchor, singleCard, hasInk, hasElements, canGroup, canUngroup, readOnly,
  onOpenCard, onOcr, onStickyColor, onLayer, onDuplicate, onGroup, onUngroup, onDelete,
}) {
  if (!anchor) return null;
  const x = Math.max(84, Math.min(anchor.maxW - 84, anchor.x));
  const y = Math.max(54, anchor.y);

  return (
    <div
      className="cb-ctx-pill"
      data-cf={singleCard ? 'exc-open' : 'cb-ctx'}
      style={{ left: x, top: y }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {singleCard && OPEN_LABEL[singleCard.type] && (
        <button type="button" className="cb-ctx-btn cb-ctx-primary"
                onClick={() => onOpenCard(singleCard.type, singleCard.id)}>
          {singleCard.type === 'ref' ? (
            <><Ico size={14}><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/></Ico> Во весь экран</>
          ) : OPEN_LABEL[singleCard.type]}
        </button>
      )}
      {singleCard && singleCard.type === 'sticky' && !readOnly && (
        <div className="cb-ctx-colors">
          {CB_STICKY_COLORS.map(c => (
            <button key={c} type="button" className="cb-ctx-dot"
              style={{ background: c, outline: singleCard.r.color === c ? '2px solid #f0eee6' : 'none' }}
              onClick={() => onStickyColor(singleCard.id, c)} />
          ))}
        </div>
      )}
      {!singleCard && hasInk && !readOnly && onOcr && (
        <button type="button" className="cb-ctx-btn cb-ctx-primary" onClick={onOcr}>
          Рукопись → текст
        </button>
      )}
      {!readOnly && (singleCard || hasElements) && (
        <>
          <button type="button" className="cb-ctx-btn" title="На передний план (])" onClick={() => onLayer(1)}>
            <Ico size={14}><path d="m18 15-6-6-6 6"/></Ico>
          </button>
          <button type="button" className="cb-ctx-btn" title="На задний план ([)" onClick={() => onLayer(-1)}>
            <Ico size={14}><path d="m6 9 6 6 6-6"/></Ico>
          </button>
        </>
      )}
      {!readOnly && canGroup && (
        <button type="button" className="cb-ctx-btn" title="Сгруппировать" onClick={onGroup}>Группа</button>
      )}
      {!readOnly && canUngroup && (
        <button type="button" className="cb-ctx-btn" title="Разгруппировать" onClick={onUngroup}>Разгрупп.</button>
      )}
      {!readOnly && (hasElements || (singleCard && (singleCard.type === 'sticky' || singleCard.type === 'frame'))) && (
        <button type="button" className="cb-ctx-btn" title="Дублировать (⌘D)" onClick={onDuplicate}>
          <Ico size={14}><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></Ico>
        </button>
      )}
      {!readOnly && (
        <button type="button" className="cb-ctx-btn cb-ctx-danger" title="Убрать / удалить (Del)" onClick={onDelete}>
          <Ico size={14}><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></Ico>
        </button>
      )}
    </div>
  );
}

export function LinkModeBar({ stage, onDone }) {
  return (
    <div className="cb-linkbar" data-cf="exc-linkbar" onPointerDown={(e) => e.stopPropagation()}>
      <Ico size={15}><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></Ico>
      <span>{stage ? 'Теперь нажмите на второе' : 'Связь: нажмите на первую карточку или фигуру'}</span>
      <button type="button" className="cb-linkbar-btn" onClick={onDone}>Готово</button>
    </div>
  );
}

export function MiniMap({ cardItems, elements, view, size, phone, onGo }) {
  const cvRef = useRef(null);
  const fitRef = useRef({ k: 1, ox: 0, oy: 0 });
  const dragRef = useRef(false);
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem('cf_mini') !== '0'; } catch (e) { return true; }
  });
  useEffect(() => { try { localStorage.setItem('cf_mini', open ? '1' : '0'); } catch (e) {} }, [open]);

  useEffect(() => {
    if (!open) return;
    const cv = cvRef.current;
    if (!cv) return;
    const CW = cv.clientWidth || (phone ? 124 : 220);
    const CH = cv.clientHeight || (phone ? 84 : 148);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(CW * dpr) || cv.height !== Math.round(CH * dpr)) {
      cv.width = Math.round(CW * dpr); cv.height = Math.round(CH * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, CW, CH);

    const z = view.z || 1;
    const vis = { x: -view.x, y: -view.y, w: (size.w || 1200) / z, h: (size.h || 800) / z };
    const liveEls = elements.filter(e => !e.isDeleted);

    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const c of cardItems) {
      bx0 = Math.min(bx0, c.box.x); by0 = Math.min(by0, c.box.y);
      bx1 = Math.max(bx1, c.box.x + c.box.w); by1 = Math.max(by1, c.box.y + c.box.h);
    }
    for (const e of liveEls) {
      const b = cbRotatedBox(e);
      bx0 = Math.min(bx0, b.x); by0 = Math.min(by0, b.y);
      bx1 = Math.max(bx1, b.x + b.w); by1 = Math.max(by1, b.y + b.h);
    }
    let x0, y0, x1, y1;
    if (isFinite(bx0)) {
      const m = Math.max(bx1 - bx0, by1 - by0, 200) * 0.08;
      x0 = bx0 - m; y0 = by0 - m; x1 = bx1 + m; y1 = by1 + m;
      if (vis.x + vis.w < x0 || vis.x > x1 || vis.y + vis.h < y0 || vis.y > y1) {
        x0 = Math.min(x0, vis.x); y0 = Math.min(y0, vis.y);
        x1 = Math.max(x1, vis.x + vis.w); y1 = Math.max(y1, vis.y + vis.h);
      }
    } else {
      x0 = vis.x; y0 = vis.y; x1 = vis.x + vis.w; y1 = vis.y + vis.h;
    }
    const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
    const k = Math.min(CW / bw, CH / bh) * 0.92;
    const ox = (CW - bw * k) / 2 - x0 * k, oy = (CH - bh * k) / 2 - y0 * k;
    fitRef.current = { k, ox, oy };
    const X = v => v * k + ox, Y = v => v * k + oy;

    // Cards
    ctx.globalAlpha = 0.9;
    for (const c of cardItems) {
      ctx.fillStyle = c.type === 'sticky' ? (c.r.color || CB_MINI_COL.sticky) : (CB_MINI_COL[c.type] || '#a6a39a');
      ctx.fillRect(X(c.box.x), Y(c.box.y), Math.max(2, c.box.w * k), Math.max(2, c.box.h * k));
    }
    ctx.globalAlpha = 1;

    // Freehand / lines
    ctx.strokeStyle = 'rgba(240,238,230,.75)'; ctx.lineWidth = 1; ctx.lineCap = 'round';
    ctx.beginPath();
    for (const e of liveEls) {
      if (!Array.isArray(e.points) || e.points.length < 2) continue;
      const step = Math.max(1, Math.floor(e.points.length / 32));
      for (let i = 0; i < e.points.length; i += step) {
        const px = X(e.x + e.points[i][0]), py = Y(e.y + e.points[i][1]);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
    }
    ctx.stroke();

    // Shapes
    ctx.strokeStyle = 'rgba(240,238,230,.4)'; ctx.lineWidth = 0.8;
    for (const e of liveEls) {
      if (Array.isArray(e.points)) continue;
      const b = cbElBox(e);
      ctx.strokeRect(X(b.x), Y(b.y), Math.max(1.5, b.w * k), Math.max(1.5, b.h * k));
    }

    // Viewport rectangle
    const rx0 = Math.max(0, X(vis.x)), ry0 = Math.max(0, Y(vis.y));
    const rx1 = Math.min(CW, X(vis.x + vis.w)), ry1 = Math.min(CH, Y(vis.y + vis.h));
    if (rx1 > rx0 && ry1 > ry0) {
      ctx.strokeStyle = '#d97757'; ctx.lineWidth = 1.4;
      ctx.strokeRect(rx0 + 0.5, ry0 + 0.5, Math.max(4, rx1 - rx0 - 1), Math.max(4, ry1 - ry0 - 1));
    }
  }, [open, cardItems, elements, view, size, phone]);

  const go = (e) => {
    const cv = cvRef.current; if (!cv) return;
    const r = cv.getBoundingClientRect(), m = fitRef.current;
    onGo(((e.clientX - r.left) - m.ox) / m.k, ((e.clientY - r.top) - m.oy) / m.k);
  };

  return (
    <div className={`cf-mini cb-minimap ${phone ? 'cb-minimap-phone' : ''}`} data-cf="exc-mini"
         onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      {open ? (
        <div className="cb-mini-box">
          <div className="cb-mini-head">
            <span>карта доски</span>
            <button type="button" onClick={() => setOpen(false)} title="Свернуть карту">✕</button>
          </div>
          <canvas ref={cvRef} data-cf="exc-mini-map"
            style={{ width: phone ? 124 : 220, height: phone ? 84 : 148, display: 'block', cursor: 'pointer', touchAction: 'none' }}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); dragRef.current = true; go(e); }}
            onPointerMove={(e) => { if (dragRef.current) go(e); }}
            onPointerUp={() => { dragRef.current = false; }}
            onPointerCancel={() => { dragRef.current = false; }} />
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} title="Карта доски" data-cf="exc-mini-open" className="cb-mini-toggle">
          <Ico size={18}><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z"/><path d="M9 4v14"/><path d="M15 6v14"/></Ico>
        </button>
      )}
    </div>
  );
}
