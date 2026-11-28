import React, { useEffect, useState } from 'react';
import { cbCardGeo, CB_ACCENT, CB_TEXT, CB_TEXT2, CB_MUTED, CB_STICKY_INK } from './geometry.js';

function useBestRefUrl(r, resolveMediaUrl) {
  const fallback = (r && r.url) || '';
  const id = r && r.id;
  const [src, setSrc] = useState(() => {
    const m = window.__CF_MEDIA__;
    return (id && !r.video && m && m.cfGetCachedUrl(id)) || fallback;
  });
  const [isOrig, setIsOrig] = useState(() => {
    const m = window.__CF_MEDIA__;
    return !!(id && !r.video && m && m.cfGetCachedUrl(id));
  });

  useEffect(() => {
    const m = window.__CF_MEDIA__;
    const cached = (id && !r.video && m && m.cfGetCachedUrl(id)) || '';
    setSrc(cached || fallback);
    setIsOrig(!!cached);
    if (!id || r.video) return;
    let alive = true;
    const unsub = m && m.cfSubMedia ? m.cfSubMedia(id, (u) => {
      if (alive && u) { setSrc(u); setIsOrig(true); }
    }) : () => {};
    if (!cached) {
      const fn = resolveMediaUrl || (m && m.cfResolveMediaUrl);
      if (fn) {
        fn(r, { fetchCloud: true }).then((u) => {
          if (alive && u && u !== fallback) { setSrc(u); setIsOrig(true); }
        }).catch(() => {});
      }
    }
    return () => { alive = false; unsub(); };
  }, [id, fallback, r && r.full, r && r.video]);

  return { src, isOrig };
}

const fmtDur = (s) => {
  const n = Math.max(0, Math.round(+s || 0));
  const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), r = n % 60;
  return `${h ? h + ':' : ''}${h ? String(m).padStart(2, '0') : m}:${String(r).padStart(2, '0')}`;
};

const mdPlain = (s) => String(s || '')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/[#*_`>~]/g, '')
  .replace(/\s+\n/g, '\n')
  .trim();

const CardPorts = ({ type, id, show, onPortDown }) => {
  if (!show) return null;
  return (
    <>
      {['left', 'right', 'top', 'bottom'].map(side => (
        <span
          key={side}
          data-cb-port={`${id}:${side}`}
          className={`cb-port cb-port-${side}`}
          title="Потяните шнур, чтобы связать"
          onPointerDown={(e) => { e.stopPropagation(); onPortDown(e, type, id, side); }}
        />
      ))}
    </>
  );
};

const RefCard = React.memo(function RefCard({
  r, box, selected, cordTarget, canCord, interactive, resolveMediaUrl, onDims, onPointerDown, onDoubleClick, onPortDown,
}) {
  const { src, isOrig } = useBestRefUrl(r, resolveMediaUrl);
  return (
    <div
      data-cb-card={r.id}
      data-cb-type="ref"
      className={`cb-card cb-card-ref ${selected ? 'cb-selected' : ''} ${cordTarget ? 'cb-cord-target' : ''}`}
      style={{
        left: box.x, top: box.y, width: box.w, height: box.h,
        pointerEvents: interactive ? 'auto' : 'none',
      }}
      onPointerDown={(e) => interactive && onPointerDown(e, 'ref', r.id)}
      onDoubleClick={(e) => interactive && onDoubleClick(e, 'ref', r.id)}
    >
      {src ? (
        <img
          src={src}
          alt=""
          draggable={false}
          decoding="async"
          onLoad={(e) => {
            const im = e.currentTarget;
            if (im.naturalWidth && im.naturalHeight && onDims) {
              onDims(r.id, im.naturalWidth, im.naturalHeight);
            }
          }}
        />
      ) : (
        <div className="cb-empty-media">нет фото</div>
      )}
      {r.video && (
        <span className="cb-badge cb-badge-video">
          {r.full ? `▶ ${fmtDur(r.dur)}` : '▶ ещё не в облаке'}
        </span>
      )}
      {r.pano && !r.video && <span className="cb-badge cb-badge-pano">360°</span>}
      {r.pdf && r.page ? <span className="cb-badge cb-badge-pdf">стр. {r.page}</span> : null}
      {isOrig && selected && !r.video && (
        <span className="cb-badge cb-badge-orig" title="Оригинал без сжатия (Display P3)">HD</span>
      )}
      <CardPorts type="ref" id={r.id} show={canCord} onPortDown={onPortDown} />
    </div>
  );
});

const FrameCard = React.memo(function FrameCard({
  r, box, selected, cordTarget, canCord, interactive, onPointerDown, onDoubleClick, onPortDown,
}) {
  const [src, setSrc] = useState(() => {
    const m = window.__CF_MEDIA__;
    return (r.id && m && m.cfGetCachedUrl(r.id)) || r.image || '';
  });
  useEffect(() => {
    const m = window.__CF_MEDIA__;
    const cached = r.id && m && m.cfGetCachedUrl(r.id);
    setSrc(cached || r.image || '');
    if (!cached && r.id && m && m.cfResolveMediaUrl) {
      let alive = true;
      m.cfResolveMediaUrl({ id: r.id, url: r.image || '' }, { fetchCloud: false }).then(u => {
        if (alive && u) setSrc(u);
      }).catch(() => {});
      return () => { alive = false; };
    }
  }, [r.id, r.image]);

  const cap = `${r.frameNum || ''}${r.description ? ' · ' + r.description : ''}`.trim();
  return (
    <div
      data-cb-card={r.id}
      data-cb-type="frame"
      className={`cb-card cb-card-frame ${selected ? 'cb-selected' : ''} ${cordTarget ? 'cb-cord-target' : ''}`}
      style={{
        left: box.x, top: box.y, width: box.w, height: box.h,
        pointerEvents: interactive ? 'auto' : 'none',
      }}
      onPointerDown={(e) => interactive && onPointerDown(e, 'frame', r.id)}
      onDoubleClick={(e) => interactive && onDoubleClick(e, 'frame', r.id)}
    >
      {src ? (
        <img src={src} alt="" draggable={false} decoding="async" />
      ) : (
        <div className="cb-empty-media">кадр {r.frameNum || ''}</div>
      )}
      {r.shot && <span className="cb-badge cb-badge-shot">✓</span>}
      {cap && <div className="cb-frame-cap">{cap}</div>}
      <CardPorts type="frame" id={r.id} show={canCord} onPortDown={onPortDown} />
    </div>
  );
});

const SceneCard = React.memo(function SceneCard({
  r, box, selected, cordTarget, canCord, interactive, onPointerDown, onDoubleClick, onPortDown,
}) {
  return (
    <div
      data-cb-card={r.id}
      data-cb-type="scene"
      className={`cb-card cb-card-scene ${selected ? 'cb-selected' : ''} ${cordTarget ? 'cb-cord-target' : ''}`}
      style={{
        left: box.x, top: box.y, width: box.w, height: box.h,
        pointerEvents: interactive ? 'auto' : 'none',
      }}
      onPointerDown={(e) => interactive && onPointerDown(e, 'scene', r.id)}
      onDoubleClick={(e) => interactive && onDoubleClick(e, 'scene', r.id)}
    >
      <div className="cb-card-head">
        <span className="cb-scene-num">#{r.number || '—'}</span>
        <span className="cb-scene-title">{r.title || 'Без названия'}</span>
      </div>
      {r.content ? <div className="cb-card-body">{r.content}</div> : null}
      <CardPorts type="scene" id={r.id} show={canCord} onPortDown={onPortDown} />
    </div>
  );
});

const DocCard = React.memo(function DocCard({
  r, box, selected, cordTarget, canCord, interactive, onPointerDown, onDoubleClick, onPortDown,
}) {
  return (
    <div
      data-cb-card={r.id}
      data-cb-type="doc"
      className={`cb-card cb-card-doc ${selected ? 'cb-selected' : ''} ${cordTarget ? 'cb-cord-target' : ''}`}
      style={{
        left: box.x, top: box.y, width: box.w, height: box.h,
        pointerEvents: interactive ? 'auto' : 'none',
      }}
      onPointerDown={(e) => interactive && onPointerDown(e, 'doc', r.id)}
      onDoubleClick={(e) => interactive && onDoubleClick(e, 'doc', r.id)}
    >
      <div className="cb-card-head">
        <span className="cb-doc-title">{r.title || 'Без названия'}</span>
      </div>
      {r.content ? <div className="cb-card-body">{mdPlain(r.content)}</div> : null}
      <CardPorts type="doc" id={r.id} show={canCord} onPortDown={onPortDown} />
    </div>
  );
});

const StickyCard = React.memo(function StickyCard({
  r, box, selected, cordTarget, canCord, editing, interactive, onPointerDown, onDoubleClick, onCommitSticky, onPortDown,
}) {
  const [val, setVal] = useState(r.text || '');
  useEffect(() => { setVal(r.text || ''); }, [r.text, editing]);

  return (
    <div
      data-cb-card={r.id}
      data-cb-type="sticky"
      className={`cb-card cb-card-sticky ${selected ? 'cb-selected' : ''} ${cordTarget ? 'cb-cord-target' : ''}`}
      style={{
        left: box.x, top: box.y, width: box.w, height: box.h,
        background: r.color || '#fef08a',
        color: CB_STICKY_INK,
        pointerEvents: interactive ? 'auto' : 'none',
      }}
      onPointerDown={(e) => {
        if (editing) { e.stopPropagation(); return; }
        if (interactive) onPointerDown(e, 'sticky', r.id);
      }}
      onDoubleClick={(e) => interactive && onDoubleClick(e, 'sticky', r.id)}
    >
      {editing ? (
        <textarea
          autoFocus
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={() => onCommitSticky(r.id, val)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
              e.preventDefault();
              onCommitSticky(r.id, val);
            }
          }}
          className="cb-sticky-edit"
          placeholder="Заметка…"
        />
      ) : (
        <div className="cb-sticky-text">{r.text || ''}</div>
      )}
      <CardPorts type="sticky" id={r.id} show={canCord && !editing} onPortDown={onPortDown} />
    </div>
  );
});

export function CardLayer({
  cardItems, selectedCards, cordHoverId, cordActive, canCord, editingStickyId, interactive, dragPreview,
  backdrop, resolveMediaUrl, onDims, onCardPointerDown, onCardDoubleClick, onCommitSticky, onPortDown,
}) {
  return (
    <div className={`cb-cards-layer ${cordActive ? 'cb-cord-pulling' : ''}`}>
      {backdrop && backdrop.url ? (
        <img
          src={backdrop.url}
          alt=""
          draggable={false}
          className="cb-backdrop"
          style={{ left: backdrop.x || 0, top: backdrop.y || 0, width: backdrop.w || 1600, height: backdrop.h || 900 }}
        />
      ) : null}
      {cardItems.map(({ type, r, box }) => {
        const adj = dragPreview && dragPreview.cards && dragPreview.cards[r.id];
        const liveBox = adj ? { ...box, ...adj } : box;
        const sel = selectedCards.has(r.id);
        const isTgt = cordHoverId === r.id;
        if (type === 'ref') {
          return (
            <RefCard key={r.id} r={r} box={liveBox} selected={sel} cordTarget={isTgt} canCord={canCord} interactive={interactive}
              resolveMediaUrl={resolveMediaUrl} onDims={onDims}
              onPointerDown={onCardPointerDown} onDoubleClick={onCardDoubleClick} onPortDown={onPortDown} />
          );
        }
        if (type === 'frame') {
          return (
            <FrameCard key={r.id} r={r} box={liveBox} selected={sel} cordTarget={isTgt} canCord={canCord} interactive={interactive}
              onPointerDown={onCardPointerDown} onDoubleClick={onCardDoubleClick} onPortDown={onPortDown} />
          );
        }
        if (type === 'scene') {
          return (
            <SceneCard key={r.id} r={r} box={liveBox} selected={sel} cordTarget={isTgt} canCord={canCord} interactive={interactive}
              onPointerDown={onCardPointerDown} onDoubleClick={onCardDoubleClick} onPortDown={onPortDown} />
          );
        }
        if (type === 'doc') {
          return (
            <DocCard key={r.id} r={r} box={liveBox} selected={sel} cordTarget={isTgt} canCord={canCord} interactive={interactive}
              onPointerDown={onCardPointerDown} onDoubleClick={onCardDoubleClick} onPortDown={onPortDown} />
          );
        }
        return (
          <StickyCard key={r.id} r={r} box={liveBox} selected={sel} cordTarget={isTgt} canCord={canCord}
            editing={editingStickyId === r.id} interactive={interactive}
            onPointerDown={onCardPointerDown} onDoubleClick={onCardDoubleClick}
            onCommitSticky={onCommitSticky} onPortDown={onPortDown} />
        );
      })}
    </div>
  );
}
