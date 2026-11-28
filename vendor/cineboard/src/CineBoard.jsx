import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CB_BG, CB_CARD_BG, CB_TEXT, CB_ACCENT, CB_COLL, CB_LIST, CB_TYPES,
  cbNewId, cbNewEl, cbBump, cbOldToDirect, cbElBox, cbRotatedBox, cbUnionBoxes,
  cbBoxIntersects, cbCardGeo, cbEdgePoint, cbPortPoint, cbClosestPort, cbHitElement, cbSegmentHitsEl,
  cbFreehandOutline, cbMeasureText, cbFontCss, cbBuildFixture, cbConvertOldBoard,
} from './geometry.js';
import { exportBoardRaster, exportBoardSvg, exportInkForOcr } from './export.js';
import { CardLayer } from './CardLayer.jsx';
import { VectorLayer } from './VectorLayer.jsx';
import { LeftToolRail, BottomBar, SelectionActionPill, LinkModeBar, MiniMap } from './Toolbar.jsx';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 6;
const localKey = (b) => 'cf_xb_' + b;
const viewKey = (b) => 'cf_xb_view_' + b;

function readLocal(boardId) {
  try {
    const snap = window.__CF_SNAPSHOT__;
    const raw = snap ? (snap.data || {})[localKey(boardId)] : localStorage.getItem(localKey(boardId));
    const v = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
    return v && Array.isArray(v.els) ? { els: v.els, known: v.known || {} } : { els: [], known: {} };
  } catch (e) {
    return { els: [], known: {} };
  }
}

function readView(boardId) {
  try {
    const v = JSON.parse(localStorage.getItem(viewKey(boardId)) || 'null');
    if (v && isFinite(v.x) && isFinite(v.y) && isFinite(v.z) && v.z > 0) return { x: v.x, y: v.y, z: v.z };
  } catch (e) {}
  return null;
}

function isCardLikeEl(e) {
  return !!(e && e.customData && e.customData.cf);
}

function convertLegacyColors(els, legacy, t0) {
  if (!legacy) return els;
  return els.map(e => {
    if (!e || isCardLikeEl(e) || (e.customData && e.customData.cfc) || (e.updated && e.updated >= t0)) return e;
    const sc = cbOldToDirect(e.strokeColor);
    const bg = cbOldToDirect(e.backgroundColor);
    return {
      ...e,
      strokeColor: sc,
      backgroundColor: bg,
      customData: { ...(e.customData || {}), cfc: 1 },
      version: (e.version || 0) + 1,
      versionNonce: (Math.random() * 2e9) | 0,
    };
  });
}

export function CineBoard({
  boardId, readOnly, cards = {}, projectRatio = 16 / 9, store, act, apiRef,
  legacyColors, convert, linkMode, onLinkMode, layers, backdrop, onPreview, onGear,
  resolveMediaUrl, children,
}) {
  const hostRef = useRef(null);
  const P = useRef({});
  P.current = { cards, projectRatio, store, act, readOnly, convert, linkMode, onLinkMode, layers, backdrop, onPreview, onGear, resolveMediaUrl };

  // --- Local state & refs ---
  const initData = useRef(null);
  if (!initData.current) {
    const loc = readLocal(boardId);
    const t0 = Date.now();
    const cleaned = convertLegacyColors(loc.els.filter(e => e && e.id && !isCardLikeEl(e)), !!legacyColors, t0);
    initData.current = {
      els: cleaned,
      known: new Set(Object.keys(loc.known || {})),
      synced: new Map(Object.entries(loc.known || {}).map(([k, v]) => [k, +v || 0])),
      view: readView(boardId),
      t0,
    };
  }

  const [elements, setElements] = useState(() => initData.current.els);
  const elementsRef = useRef(elements);
  elementsRef.current = elements;

  const [view, setView] = useState(() => initData.current.view || { x: 0, y: 0, z: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;

  const [size, setSize] = useState({ w: 1200, h: 800 });
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
  const [tool, setTool] = useState('select');
  const prevToolRef = useRef('pen');
  const [styleOpen, setStyleOpen] = useState(false);
  const [style, setStyle] = useState({
    strokeColor: CB_TEXT,
    backgroundColor: 'transparent',
    strokeWidth: 2,
    strokeStyle: 'solid',
    opacity: 100,
  });

  const [selCards, setSelCards] = useState(() => new Set());
  const [selEls, setSelEls] = useState(() => new Set());
  const selCardsRef = useRef(selCards); selCardsRef.current = selCards;
  const selElsRef = useRef(selEls); selElsRef.current = selEls;

  const liveCanvasRef = useRef(null);
  const liveCtxRef = useRef(null);
  const liveRafRef = useRef(0);
  const [draftShape, setDraftShape] = useState(null);
  const [liveCord, setLiveCord] = useState(null);
  const [dragPreview, setDragPreview] = useState(null);
  const dragPreviewRef = useRef(null);
  const setDragPreviewSync = useCallback((v) => { dragPreviewRef.current = v; setDragPreview(v); }, []);
  const [selLink, setSelLink] = useState(null); // { kind: 'scene'|'el', id, type?, sceneId?, mx, my }
  const selLinkRef = useRef(null); selLinkRef.current = selLink;
  const [marquee, setMarquee] = useState(null);
  const [eraserTrail, setEraserTrail] = useState(null);
  const [bindHighlight, setBindHighlight] = useState(null);
  const [editingTextId, setEditingTextId] = useState(null);
  const [editingStickyId, setEditingStickyId] = useState(null);
  const [linkStartId, setLinkStartId] = useState(null);
  const [penSeen, setPenSeen] = useState(() => {
    try { return localStorage.getItem('cf_pen_seen') === '1'; } catch (e) { return false; }
  });
  const [spaceDown, setSpaceDown] = useState(false);

  // Undo / redo history stack
  const histRef = useRef({ undo: [], redo: [] });
  const [histVer, setHistVer] = useState(0);

  // Dimensions cache for reference images (natural aspect ratio)
  const dimsRef = useRef(new Map());
  const [dimsVer, setDimsVer] = useState(0);

  // Sync & gesture refs
  const syncRef = useRef({
    known: initData.current.known,
    synced: initData.current.synced,
    serverSeen: false,
    remoteQueue: null,
    busy: false,
    saveT: 0,
    viewT: 0,
    pvT: 0,
    pvPending: false,
    gearDirty: false,
    convDone: false,
    fitDone: !!initData.current.view,
    legacy: !!legacyColors,
    t0: initData.current.t0,
    blank: null,
    tap: null,
  });

  // Active gesture state
  const gestureRef = useRef(null);
  const touchesRef = useRef(new Map());
  const pinchRef = useRef(null);

  // --- Computed cards & geometry ---
  const { cardItems, cardBoxes, sceneIds, cardMap } = useMemo(() => {
    const items = [];
    const boxes = new Map();
    const map = new Map();
    const orderIdx = new Map((layers || []).map((id, i) => [id, i]));
    const push = (type, list) => {
      for (const r of list || []) {
        const box = cbCardGeo(type, r, projectRatio, dimsRef.current.get(r.id));
        boxes.set(r.id, box);
        const entry = { type, r, box, ord: orderIdx.has(r.id) ? orderIdx.get(r.id) : 1e6 + items.length };
        map.set(r.id, entry);
        items.push(entry);
      }
    };
    push('scene', cards.scenes);
    push('doc', cards.docs);
    push('frame', cards.frames);
    push('ref', cards.refs);
    push('sticky', cards.stickies);
    items.sort((a, b) => a.ord - b.ord);
    return {
      cardItems: items,
      cardBoxes: boxes,
      sceneIds: new Set((cards.scenes || []).map(s => s.id)),
      cardMap: map,
    };
  }, [cards, projectRatio, layers, dimsVer]);

  // Apply live drag preview offsets to card boxes for SVG links/arrows
  const liveCardBoxes = useMemo(() => {
    if (!dragPreview || !dragPreview.cards) return cardBoxes;
    const m = new Map(cardBoxes);
    for (const [id, patch] of Object.entries(dragPreview.cards)) {
      const b = m.get(id);
      if (b) m.set(id, { ...b, ...patch });
    }
    return m;
  }, [cardBoxes, dragPreview]);

  const liveCardItems = useMemo(() => {
    if (!dragPreview || !dragPreview.cards) return cardItems;
    return cardItems.map(c => dragPreview.cards[c.r.id] ? { ...c, box: { ...c.box, ...dragPreview.cards[c.r.id] } } : c);
  }, [cardItems, dragPreview]);

  // --- Viewport resize observer ---
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const upd = () => {
      setSize({ w: host.clientWidth || 1200, h: host.clientHeight || 800 });
      setPhone(window.innerWidth < 768);
    };
    upd();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(upd) : null;
    if (ro) ro.observe(host);
    window.addEventListener('resize', upd);
    return () => { if (ro) ro.disconnect(); window.removeEventListener('resize', upd); };
  }, []);

  // --- Dedicated GPU 2D Canvas overlay for zero-React 120Hz live ink drawing ---
  useEffect(() => {
    const cv = liveCanvasRef.current;
    if (!cv) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const pw = Math.max(1, Math.round(size.w * dpr));
    const ph = Math.max(1, Math.round(size.h * dpr));
    if (cv.width !== pw) cv.width = pw;
    if (cv.height !== ph) cv.height = ph;
  }, [size.w, size.h]);

  const clearLiveCanvas = useCallback(() => {
    if (liveRafRef.current) { cancelAnimationFrame(liveRafRef.current); liveRafRef.current = 0; }
    const cv = liveCanvasRef.current;
    if (!cv) return;
    const ctx = liveCtxRef.current || (liveCtxRef.current = cv.getContext('2d', { colorSpace: 'display-p3' }) || cv.getContext('2d'));
    if (ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); }
  }, []);

  const renderLiveStroke = useCallback((s) => {
    const cv = liveCanvasRef.current;
    if (!cv) return;
    const ctx = liveCtxRef.current || (liveCtxRef.current = cv.getContext('2d', { colorSpace: 'display-p3' }) || cv.getContext('2d'));
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!s || !s.points || !s.points.length) return;
    const outline = cbFreehandOutline(s, true);
    const n = outline.length;
    if (!n) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const v = viewRef.current;
    const z = v.z || 1;
    ctx.save();
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (s.x + v.x) * z, dpr * (s.y + v.y) * z);
    ctx.fillStyle = s.strokeColor || CB_TEXT;
    ctx.globalAlpha = Math.max(0, Math.min(1, (s.opacity ?? 100) / 100));
    ctx.beginPath();
    if (n === 1) {
      ctx.arc(outline[0][0], outline[0][1], Math.max(1, (s.strokeWidth || 2) * 1.6), 0, Math.PI * 2);
    } else {
      ctx.moveTo(outline[0][0], outline[0][1]);
      for (let i = 0; i < n; i++) {
        const a = outline[i];
        const b = outline[(i + 1) % n];
        ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5);
      }
      ctx.lineTo(outline[0][0], outline[0][1]);
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  }, []);

  const scheduleLiveStroke = useCallback(() => {
    if (liveRafRef.current) return;
    liveRafRef.current = requestAnimationFrame(() => {
      liveRafRef.current = 0;
      const g = gestureRef.current;
      if (g && g.kind === 'draw') renderLiveStroke(g.stroke);
    });
  }, [renderLiveStroke]);

  // --- Persistence helpers ---
  const saveLocalSoon = useCallback(() => {
    if (P.current.readOnly || window.__CF_SNAPSHOT__) return;
    const st = syncRef.current;
    clearTimeout(st.saveT);
    st.saveT = setTimeout(() => {
      const els = elementsRef.current.filter(e => !e.isDeleted && !isCardLikeEl(e));
      const known = {};
      st.known.forEach(id => { known[id] = st.synced.get(id) || 0; });
      try { localStorage.setItem(localKey(boardId), JSON.stringify({ els, known })); } catch (e) {}
    }, 900);
  }, [boardId]);

  const saveViewSoon = useCallback((v) => {
    viewRef.current = v;
    if (apiRef && apiRef.current) apiRef.current.view = v;
    const st = syncRef.current;
    clearTimeout(st.viewT);
    st.viewT = setTimeout(() => {
      try { localStorage.setItem(viewKey(boardId), JSON.stringify({ x: v.x, y: v.y, z: v.z })); } catch (e) {}
    }, 500);
  }, [boardId, apiRef]);

  const updateView = useCallback((next) => {
    const clamped = { x: next.x, y: next.y, z: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next.z)) };
    setView(clamped);
    saveViewSoon(clamped);
  }, [saveViewSoon]);

  // --- Lighting scheme preview & gear counting ---
  const reportGear = useCallback(() => {
    const cb = P.current.onGear;
    const st = syncRef.current;
    if (!cb || P.current.readOnly || !st.gearDirty) return;
    if (!st.serverSeen && !window.__CF_SNAPSHOT__) return;
    st.gearDirty = false;
    const counts = {};
    for (const e of elementsRef.current) {
      if (e.isDeleted) continue;
      const cd = e.customData;
      if (cd && cd.dev && cd.main) counts[cd.dev] = (counts[cd.dev] || 0) + 1;
    }
    cb(counts);
  }, []);

  const makePreview = useCallback(async () => {
    const st = syncRef.current;
    st.pvPending = false;
    clearTimeout(st.pvT);
    const cb = P.current.onPreview;
    if (!cb || P.current.readOnly) return;
    const live = elementsRef.current.filter(e => !e.isDeleted);
    if (!live.length && !(P.current.backdrop && P.current.backdrop.url)) { cb(''); return; }
    try {
      const url = await exportBoardRaster({
        cards: P.current.cards || {},
        cardOrder: P.current.layers || [],
        dimsMap: dimsRef.current,
        projectRatio: P.current.projectRatio,
        freeEls: live,
        backdrop: P.current.backdrop,
        resolveMediaUrl: P.current.resolveMediaUrl,
        bg: CB_CARD_BG,
        padding: 32,
        maxDim: 1600,
        format: 'dataurl/jpeg',
        quality: 0.88,
      });
      if (url) cb(url);
    } catch (e) { console.warn('CineBoard preview', e); }
  }, []);

  const previewSoon = useCallback(() => {
    const st = syncRef.current;
    if (!P.current.onPreview || P.current.readOnly) return;
    clearTimeout(st.pvT);
    st.pvPending = true;
    st.pvT = setTimeout(makePreview, 1400);
  }, [makePreview]);

  // --- Mutate elements + sync to Firestore boardEls ---
  const syncChangedEls = useCallback((prevList, nextList) => {
    const st = syncRef.current;
    const prevMap = new Map(prevList.map(e => [e.id, e]));
    const nextMap = new Map(nextList.map(e => [e.id, e]));
    let drew = false;
    nextMap.forEach((e, id) => {
      if (isCardLikeEl(e)) return;
      const prev = prevMap.get(id);
      if (!prev || prev.version !== e.version || prev.isDeleted !== e.isDeleted) {
        drew = true;
        if (!P.current.readOnly && P.current.store) {
          if (e.isDeleted) { if (st.known.has(id)) P.current.store.del(boardId, id); }
          else P.current.store.put(boardId, e);
        }
        st.synced.set(id, e.version);
      }
    });
    if (drew) {
      previewSoon();
      st.gearDirty = true;
      reportGear();
      saveLocalSoon();
    }
  }, [boardId, previewSoon, reportGear, saveLocalSoon]);

  const commitElements = useCallback((updater, { recordHistory = true, cardUndo = null } = {}) => {
    const prev = elementsRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    if (recordHistory) {
      histRef.current.undo.push({ els: prev, cardUndo });
      if (histRef.current.undo.length > 60) histRef.current.undo.shift();
      histRef.current.redo = [];
      setHistVer(v => v + 1);
    }
    elementsRef.current = next;
    setElements(next);
    syncChangedEls(prev, next);
  }, [syncChangedEls]);

  // --- Legacy color mark & old-board conversion ---
  useEffect(() => {
    if (syncRef.current.legacy && !P.current.readOnly && P.current.act && P.current.act.markColors) {
      P.current.act.markColors();
    }
  }, []);

  useEffect(() => {
    const cv = convert;
    const st = syncRef.current;
    if (!cv || cv.boardId !== boardId || st.convDone || P.current.readOnly) return;
    st.convDone = true;
    const have = new Set(elementsRef.current.map(e => e.id));
    const added = cbConvertOldBoard(cv).filter(e => !have.has(e.id));
    if (added.length) {
      commitElements(prev => [...prev, ...added], { recordHistory: false });
    }
    if (P.current.act && P.current.act.converted) P.current.act.converted(boardId, added.length);
  }, [convert, boardId, commitElements]);

  // --- Real-time Firestore boardEls subscription ---
  const mergeRemote = useCallback((remoteEls, server) => {
    const st = syncRef.current;
    if (server) st.serverSeen = true;
    const prev = elementsRef.current;
    const byId = new Map(prev.map(e => [e.id, e]));
    const inRemote = new Set();
    const cleaned = convertLegacyColors(remoteEls.filter(e => e && e.id && !isCardLikeEl(e)), st.legacy, st.t0);
    for (const r of cleaned) {
      inRemote.add(r.id);
      st.known.add(r.id);
      const l = byId.get(r.id);
      if (!l || (r.version || 0) > (l.version || 0) || ((r.version || 0) === (l.version || 0) && (r.versionNonce || 0) < (l.versionNonce || 0))) {
        byId.set(r.id, r);
        st.synced.set(r.id, r.version || 0);
      }
    }
    if (server) {
      byId.forEach((e, id) => {
        if (inRemote.has(id) || e.isDeleted) return;
        if (st.known.has(id) && (st.synced.get(id) || 0) >= (e.version || 0)) {
          byId.delete(id);
          st.known.delete(id);
          st.synced.delete(id);
        }
      });
    }
    const next = [...byId.values()];
    elementsRef.current = next;
    setElements(next);
    saveLocalSoon();
    if (server) setTimeout(reportGear, 0);
  }, [saveLocalSoon, reportGear]);

  useEffect(() => {
    if (!store || window.__CF_SNAPSHOT__) return;
    return store.subscribe(boardId, (els, meta) => {
      const server = !!(meta && meta.server);
      if (syncRef.current.busy) {
        syncRef.current.remoteQueue = { els, server };
        return;
      }
      mergeRemote(els, server);
    });
  }, [boardId, store, mergeRemote]);

  // Flush preview on unmount / page hide
  useEffect(() => {
    const out = () => { if (syncRef.current.pvPending) makePreview(); };
    const vis = () => { if (document.visibilityState === 'hidden') out(); };
    window.addEventListener('pagehide', out);
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('pagehide', out);
      document.removeEventListener('visibilitychange', vis);
      out();
      clearTimeout(syncRef.current.saveT);
      clearTimeout(syncRef.current.viewT);
      clearTimeout(syncRef.current.pvT);
      if (liveRafRef.current) cancelAnimationFrame(liveRafRef.current);
    };
  }, [makePreview]);

  // Report blank state to CineFlow (for empty-board templates)
  useEffect(() => {
    const blank = !elements.some(e => !e.isDeleted) && tool === 'select';
    if (blank !== syncRef.current.blank) {
      syncRef.current.blank = blank;
      if (P.current.act && P.current.act.blank) P.current.act.blank(blank);
    }
  }, [elements, tool]);

  // Fit content on first visit if no saved viewport
  const fitContent = useCallback((maxZ = 1) => {
    const boxes = [
      ...cardItems.map(c => c.box),
      ...elementsRef.current.filter(e => !e.isDeleted).map(cbRotatedBox),
    ];
    if (backdrop && backdrop.url) boxes.push({ x: backdrop.x || 0, y: backdrop.y || 0, w: backdrop.w || 1600, h: backdrop.h || 900 });
    const b = cbUnionBoxes(boxes);
    const { w: vw, h: vh } = sizeRef.current;
    if (!b) { updateView({ x: 0, y: 0, z: 1 }); return; }
    const pad = 80;
    const z = Math.min(maxZ, Math.max(0.2, Math.min((vw - pad * 2) / Math.max(1, b.w), (vh - pad * 2) / Math.max(1, b.h))));
    updateView({
      z,
      x: vw / (2 * z) - (b.x + b.w / 2),
      y: vh / (2 * z) - (b.y + b.h / 2),
    });
  }, [cardItems, backdrop, updateView]);

  useEffect(() => {
    if (size.w <= 100) return;
    if (apiRef && apiRef.current && Array.isArray(apiRef.current.pendingShow)) {
      const [x0, y0, x1, y1] = apiRef.current.pendingShow;
      delete apiRef.current.pendingShow;
      syncRef.current.fitDone = true;
      const { w: vw, h: vh } = sizeRef.current;
      const z = Math.min(1, Math.max(0.2, Math.min(vw / Math.max(1, x1 - x0 + 120), vh / Math.max(1, y1 - y0 + 120))));
      updateView({ z, x: vw / (2 * z) - (x0 + x1) / 2, y: vh / (2 * z) - (y0 + y1) / 2 });
      return;
    }
    if (syncRef.current.fitDone) return;
    const hasContent = cardItems.length > 0 || elements.some(e => !e.isDeleted) || (backdrop && backdrop.url);
    if (hasContent) {
      syncRef.current.fitDone = true;
      fitContent(1);
    }
  }, [cardItems.length, elements.length, size.w, backdrop, fitContent, apiRef, updateView]);

  // Clear stale imperative methods on unmount so cross-view showBoardArea queues pendingShow cleanly
  useEffect(() => () => {
    if (apiRef && apiRef.current && apiRef.current.boardId === boardId) {
      delete apiRef.current.show;
      delete apiRef.current.at;
    }
  }, [apiRef, boardId]);

  // Reset link picking on linkMode change
  useEffect(() => {
    setLinkStartId(null);
    if (linkMode) { setSelCards(new Set()); setSelEls(new Set()); setStyleOpen(false); }
  }, [linkMode]);

  // --- Coordinate helpers ---
  const screenToWorld = useCallback((cx, cy) => {
    const host = hostRef.current;
    const r = host ? host.getBoundingClientRect() : { left: 0, top: 0 };
    const v = viewRef.current;
    return { x: (cx - r.left) / v.z - v.x, y: (cy - r.top) / v.z - v.y };
  }, []);

  const worldToScreen = useCallback((wx, wy) => {
    const v = viewRef.current;
    return { x: (wx + v.x) * v.z, y: (wy + v.y) * v.z };
  }, []);

  // --- Natural aspect ratio detection for ref cards ---
  const onRefDims = useCallback((id, w, h) => {
    const prev = dimsRef.current.get(id);
    if (prev && prev.w === w && prev.h === h) return;
    dimsRef.current.set(id, { w, h });
    setDimsVer(v => v + 1);
    const ref = (P.current.cards && P.current.cards.refs || []).find(r => r.id === id);
    const ar = Math.round((w / h) * 1000) / 1000;
    if (ref && (!ref.ar || Math.abs(ref.ar - ar) > 0.02) && !P.current.readOnly && P.current.act) {
      P.current.act.patch('references', id, { ar });
    }
  }, []);

  // --- Group expansion ---
  const expandElGroup = useCallback((ids) => {
    const gids = new Set();
    const list = elementsRef.current.filter(e => !e.isDeleted);
    for (const id of ids) {
      const e = list.find(x => x.id === id);
      if (e && Array.isArray(e.groupIds)) e.groupIds.forEach(g => gids.add(g));
    }
    const out = new Set(ids);
    if (gids.size) {
      for (const e of list) {
        if (Array.isArray(e.groupIds) && e.groupIds.some(g => gids.has(g))) out.add(e.id);
      }
    }
    // Include bound text inside selected shapes
    for (const e of list) {
      if (e.containerId && out.has(e.containerId)) out.add(e.id);
    }
    return out;
  }, []);

  const expandCardGroup = useCallback((id) => {
    const c = cardMap.get(id);
    if (c && c.type === 'ref' && c.r.pdf) {
      const out = new Set();
      for (const it of cardItems) if (it.type === 'ref' && it.r.pdf === c.r.pdf) out.add(it.r.id);
      return out;
    }
    return new Set([id]);
  }, [cardMap, cardItems]);

  // --- Hit testing ---
  const findTargetAt = useCallback((wx, wy, { includeInk = true } = {}) => {
    const pad = 8 / (viewRef.current.z || 1);
    const live = elementsRef.current;
    for (let i = live.length - 1; i >= 0; i--) {
      const e = live[i];
      if (e.isDeleted) continue;
      if (!includeInk && (e.type === 'freedraw' || e.type === 'line' || e.type === 'arrow')) continue;
      if (cbHitElement(e, wx, wy, pad)) return { kind: 'el', id: e.containerId || e.id, el: e };
    }
    for (let i = cardItems.length - 1; i >= 0; i--) {
      const c = cardItems[i];
      if (wx >= c.box.x && wx <= c.box.x + c.box.w && wy >= c.box.y && wy <= c.box.y + c.box.h) {
        return { kind: 'card', id: c.r.id, type: c.type, box: c.box };
      }
    }
    return null;
  }, [cardItems]);

  // --- Undo / Redo ---
  const handleUndo = useCallback(() => {
    if (P.current.readOnly) return;
    const h = histRef.current;
    if (!h.undo.length) return;
    const snap = h.undo.pop();
    h.redo.push({ els: elementsRef.current, cardUndo: snap.cardUndo });
    const prev = elementsRef.current;
    elementsRef.current = snap.els;
    setElements(snap.els);
    syncChangedEls(prev, snap.els);
    if (snap.cardUndo && P.current.act) {
      for (const cu of snap.cardUndo) {
        if (cu.op === 'remove' && P.current.act.back) P.current.act.back(cu.type, cu.id, cu.pos);
        else if (cu.op === 'patch') P.current.act.patch(CB_COLL[cu.type], cu.id, cu.before);
        else if (cu.op === 'link') P.current.act.link(cu.type, cu.id, cu.before);
      }
    }
    setHistVer(v => v + 1);
  }, [syncChangedEls]);

  const handleRedo = useCallback(() => {
    if (P.current.readOnly) return;
    const h = histRef.current;
    if (!h.redo.length) return;
    const snap = h.redo.pop();
    h.undo.push({ els: elementsRef.current, cardUndo: snap.cardUndo });
    const prev = elementsRef.current;
    elementsRef.current = snap.els;
    setElements(snap.els);
    syncChangedEls(prev, snap.els);
    setHistVer(v => v + 1);
  }, [syncChangedEls]);

  // --- Delete selection ---
  const deleteSelection = useCallback(() => {
    if (P.current.readOnly) return;
    if (selLinkRef.current) {
      const sl = selLinkRef.current;
      if (sl.kind === 'el') {
        commitElements(prev => prev.map(e => e.id === sl.id && !e.isDeleted ? cbBump(e, { isDeleted: true }) : e));
      } else if (P.current.act && P.current.act.link) {
        P.current.act.link(sl.type, sl.id, '');
        histRef.current.undo.push({ els: elementsRef.current, cardUndo: [{ op: 'link', type: sl.type, id: sl.id, before: sl.sceneId }] });
        histRef.current.redo = [];
        setHistVer(v => v + 1);
      }
      setSelLink(null);
      return;
    }
    const sc = selCardsRef.current, se = selElsRef.current;
    if (!sc.size && !se.size) return;
    const cardUndo = [];
    if (sc.size && P.current.act) {
      sc.forEach(id => {
        const c = cardMap.get(id);
        if (!c) return;
        cardUndo.push({ op: 'remove', type: c.type, id, pos: { x: c.box.x, y: c.box.y } });
        P.current.act.remove(c.type, id);
      });
    }
    if (se.size || cardUndo.length) {
      commitElements(prev => prev.map(e => se.has(e.id) && !e.isDeleted ? cbBump(e, { isDeleted: true }) : e), {
        recordHistory: true,
        cardUndo: cardUndo.length ? cardUndo : null,
      });
    }
    setSelCards(new Set());
    setSelEls(new Set());
  }, [cardMap, commitElements]);

  // --- Duplicate selection ---
  const duplicateSelection = useCallback((dx = 28, dy = 28) => {
    if (P.current.readOnly) return;
    const sc = selCardsRef.current, se = selElsRef.current;
    const newElIds = new Set();
    if (se.size) {
      const idMap = new Map();
      const groupMap = new Map();
      const copies = [];
      for (const e of elementsRef.current) {
        if (!se.has(e.id) || e.isDeleted) continue;
        const nid = cbNewId('el');
        idMap.set(e.id, nid);
        const ng = (e.groupIds || []).map(g => {
          if (!groupMap.has(g)) groupMap.set(g, cbNewId('g'));
          return groupMap.get(g);
        });
        copies.push(cbNewEl({ ...e, id: nid, x: e.x + dx, y: e.y + dy, groupIds: ng, startBinding: null, endBinding: null }));
        newElIds.add(nid);
      }
      copies.forEach(c => {
        if (c.containerId && idMap.has(c.containerId)) c.containerId = idMap.get(c.containerId);
        if (c.boundElements) {
          c.boundElements = c.boundElements.filter(b => idMap.has(b.id)).map(b => ({ ...b, id: idMap.get(b.id) }));
        }
      });
      if (copies.length) {
        commitElements(prev => [...prev, ...copies]);
        setSelEls(newElIds);
      }
    }
    let warned = false;
    const copiedFrames = [];
    sc.forEach(id => {
      const c = cardMap.get(id);
      if (!c || !P.current.act) return;
      if (c.type === 'sticky') {
        P.current.act.copySticky(id, { x: Math.round(c.box.x + dx), y: Math.round(c.box.y + dy), w: Math.round(c.box.w), h: Math.round(c.box.h) });
      } else if (c.type === 'frame') {
        const n = P.current.act.copyFrame(id, { x: Math.round(c.box.x + dx), y: Math.round(c.box.y + dy), w: Math.round(c.box.w) });
        if (n) copiedFrames.push(n);
      } else {
        warned = true;
      }
    });
    if (warned && P.current.act) {
      P.current.act.toast('Сцены, референсы и документы не копируются — это записи проекта. Копируются стикеры, кадры и нарисованное');
    }
    if (copiedFrames.length && P.current.act) {
      P.current.act.toast(copiedFrames.length === 1
        ? `Копия кадра — ${copiedFrames[0]}, она же добавлена в раскадровку сцены`
        : `Копии кадров — ${copiedFrames.join(', ')}, они же добавлены в раскадровку сцен`);
    }
  }, [cardMap, commitElements]);

  // --- Layer ordering (front / back) ---
  const moveLayer = useCallback((dir) => {
    if (P.current.readOnly) return;
    if (selCardsRef.current.size && P.current.act && P.current.act.layers) {
      const cur = cardItems.map(c => c.r.id);
      const sel = cur.filter(id => selCardsRef.current.has(id));
      const rest = cur.filter(id => !selCardsRef.current.has(id));
      P.current.act.layers(dir > 0 ? [...rest, ...sel] : [...sel, ...rest]);
    }
    if (selElsRef.current.size) {
      commitElements(prev => {
        const sel = prev.filter(e => selElsRef.current.has(e.id));
        const rest = prev.filter(e => !selElsRef.current.has(e.id));
        return dir > 0 ? [...rest, ...sel] : [...sel, ...rest];
      });
    }
  }, [cardItems, commitElements]);

  // --- Group / Ungroup vector elements ---
  const groupSelection = useCallback(() => {
    if (P.current.readOnly || selElsRef.current.size < 2) return;
    const gid = cbNewId('g');
    commitElements(prev => prev.map(e => selElsRef.current.has(e.id) ? cbBump(e, { groupIds: [...(e.groupIds || []), gid] }) : e));
  }, [commitElements]);

  const ungroupSelection = useCallback(() => {
    if (P.current.readOnly || !selElsRef.current.size) return;
    commitElements(prev => prev.map(e => selElsRef.current.has(e.id) && (e.groupIds || []).length ? cbBump(e, { groupIds: [] }) : e));
  }, [commitElements]);

  // --- Style change (updates default tool style AND selected elements live) ---
  const handleStyleChange = useCallback((patch) => {
    setStyle(prev => ({ ...prev, ...patch }));
    if (selElsRef.current.size && !P.current.readOnly) {
      commitElements(prev => prev.map(e => selElsRef.current.has(e.id) ? cbBump(e, patch) : e));
    }
  }, [commitElements]);

  // --- Create cord link between two IDs (card->scene links sceneId, else creates bound Bezier cord) ---
  const makeLinkBetween = useCallback((aId, bId, s1 = null, s2 = null) => {
    if (!aId || !bId || aId === bId || P.current.readOnly) return;
    const ca = cardMap.get(aId), cb = cardMap.get(bId);
    if (ca && cb && (ca.type === 'scene' || cb.type === 'scene') && ca.type !== cb.type) {
      const sc = ca.type === 'scene' ? ca : cb;
      const it = sc === ca ? cb : ca;
      if (P.current.act && P.current.act.link) P.current.act.link(it.type, it.r.id, sc.r.id);
      return;
    }
    const getBox = (id) => {
      if (cardBoxes.has(id)) return cardBoxes.get(id);
      const e = elementsRef.current.find(x => x.id === id && !x.isDeleted);
      return e ? cbRotatedBox(e) : null;
    };
    const ba = getBox(aId), bb = getBox(bId);
    if (!ba || !bb) return;
    const p1 = s1 ? cbPortPoint(ba, s1) : cbEdgePoint(ba, { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 }, 0);
    const p2 = s2 ? cbPortPoint(bb, s2) : cbEdgePoint(bb, { x: ba.x + ba.w / 2, y: ba.y + ba.h / 2 }, 0);
    const cord = cbNewEl({
      id: cbNewId('ln'),
      type: 'arrow',
      x: p1.x, y: p1.y,
      width: Math.abs(p2.x - p1.x), height: Math.abs(p2.y - p1.y),
      points: [[0, 0], [p2.x - p1.x, p2.y - p1.y]],
      strokeColor: CB_ACCENT,
      strokeWidth: 2,
      strokeStyle: 'solid',
      roundness: { type: 2 },
      startArrowhead: null,
      endArrowhead: null,
      startBinding: { elementId: aId, focus: 0, gap: 0 },
      endBinding: { elementId: bId, focus: 0, gap: 0 },
      customData: { cord: 1, ...(s1 ? { s1 } : {}), ...(s2 ? { s2 } : {}) },
    });
    commitElements(prev => [...prev, cord]);
  }, [cardMap, cardBoxes, commitElements]);

  // --- OCR handwriting ---
  const runOcr = useCallback((inkEls, note = '') => {
    if (P.current.readOnly || !P.current.act || !P.current.act.ocr) return false;
    const res = exportInkForOcr(inkEls);
    if (!res) return false;
    setSelEls(new Set());
    P.current.act.ocr(res.url, res.box, note);
    return true;
  }, []);

  const readInkHere = useCallback(() => {
    if (P.current.readOnly || !P.current.act || !P.current.act.ocr) return 'none';
    const live = elementsRef.current.filter(e => !e.isDeleted && e.type === 'freedraw');
    let ink = live.filter(e => selElsRef.current.has(e.id));
    let how = 'sel';
    if (!ink.length) {
      const v = viewRef.current, s = sizeRef.current;
      const vx0 = -v.x, vy0 = -v.y, vx1 = vx0 + s.w / v.z, vy1 = vy0 + s.h / v.z;
      ink = live.filter(e => {
        const b = cbRotatedBox(e);
        return b.x < vx1 && b.x + b.w > vx0 && b.y < vy1 && b.y + b.h > vy0;
      });
      how = 'view';
    }
    if (!ink.length) return 'none';
    runOcr(ink, how === 'view' ? '🔎 Читаю всё, что написано на экране · часть — выделите её рамкой' : '');
    return how;
  }, [runOcr]);

  // --- Imperative API for CineFlow (drop-in match with ExcBoard) ---
  if (apiRef) {
    if (!apiRef.current) apiRef.current = {};
    Object.assign(apiRef.current, {
      api: { __cineboard: true, getSceneElements: () => elementsRef.current.filter(e => !e.isDeleted) },
      boardId,
      view: viewRef.current,
      at: (sx, sy) => {
        const v = viewRef.current;
        return { x: sx / v.z - v.x, y: sy / v.z - v.y };
      },
      center: () => {
        const v = viewRef.current, s = sizeRef.current;
        return { x: (s.w / 2) / v.z - v.x, y: (s.h / 2) / v.z - v.y };
      },
      show: (x0, y0, x1, y1) => {
        const { w: vw, h: vh } = sizeRef.current;
        const z = Math.min(1, Math.max(0.2, Math.min(vw / Math.max(1, x1 - x0 + 120), vh / Math.max(1, y1 - y0 + 120))));
        updateView({ z, x: vw / (2 * z) - (x0 + x1) / 2, y: vh / (2 * z) - (y0 + y1) / 2 });
        return true;
      },
      select: (id) => {
        if (cardMap.has(id)) { setSelCards(new Set([id])); setSelEls(new Set()); }
        else { setSelEls(new Set([id])); setSelCards(new Set()); }
      },
      exportImage: async (kind) => {
        const opts = {
          cards: P.current.cards || {},
          cardOrder: P.current.layers || [],
          dimsMap: dimsRef.current,
          projectRatio: P.current.projectRatio,
          freeEls: elementsRef.current.filter(e => !e.isDeleted),
          backdrop: P.current.backdrop,
          resolveMediaUrl: P.current.resolveMediaUrl,
          bg: CB_BG,
          padding: 28,
        };
        if (kind === 'svg') return exportBoardSvg(opts);
        return exportBoardRaster({ ...opts, format: 'image/png' });
      },
      clearDrawing: () => {
        if (P.current.readOnly) return;
        commitElements(prev => prev.map(e => e.isDeleted ? e : cbBump(e, { isDeleted: true })));
        setSelEls(new Set());
      },
      readInkHere,
      insertFixture: (key, dev) => {
        if (P.current.readOnly) return false;
        const v = viewRef.current, s = sizeRef.current;
        let cx = Math.round((s.w / 2) / v.z - v.x), cy = Math.round((s.h / 2) / v.z - v.y);
        // Cascade gently if another fixture already sits right at viewport center
        const existing = elementsRef.current.filter(e => !e.isDeleted && e.customData && e.customData.fx);
        for (let tries = 0; tries < 8; tries++) {
          const clash = existing.some(e => Math.hypot((e.x || 0) - cx, (e.y || 0) - cy) < 55);
          if (!clash) break;
          cx += 80; cy += 48;
        }
        const els = cbBuildFixture(key, cx, cy, dev);
        if (!els.length) return false;
        commitElements(prev => [...prev, ...els]);
        setSelEls(new Set(els.map(e => e.id)));
        setSelCards(new Set());
        setTool('select');
        return true;
      },
      packFree: () => {
        const st = syncRef.current;
        const known = {};
        st.known.forEach(id => { known[id] = st.synced.get(id) || 0; });
        return { els: elementsRef.current.filter(e => !e.isDeleted && !isCardLikeEl(e)), known };
      },
    });
    window.__cfExc = apiRef.current;
    window.__cfBoard = apiRef.current;
  }

  // --- Wheel zoom & trackpad pan ---
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onWheel = (e) => {
      if (e.target && e.target.closest && e.target.closest('.cf-menu, .cb-popover, .cb-minimap, .cb-overlay-slot, [data-cf="board-picker"]')) return;
      e.preventDefault();
      const v = viewRef.current;
      const r = host.getBoundingClientRect();
      const sx = e.clientX - r.left, sy = e.clientY - r.top;
      if (e.ctrlKey || e.metaKey) {
        // Trackpad pinch or Ctrl+wheel → zoom smoothly around cursor
        const factor = Math.exp(-e.deltaY * 0.006);
        const nz = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.z * factor));
        const wx = sx / v.z - v.x, wy = sy / v.z - v.y;
        updateView({ z: nz, x: sx / nz - wx, y: sy / nz - wy });
      } else {
        // Two-finger trackpad pan
        updateView({ z: v.z, x: v.x - e.deltaX / v.z, y: v.y - e.deltaY / v.z });
      }
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => host.removeEventListener('wheel', onWheel);
  }, [updateView]);

  // --- File drag-and-drop ---
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const over = (ev) => {
      if (ev.dataTransfer && P.current.act && P.current.act.accepts && P.current.act.accepts(ev.dataTransfer)) {
        ev.preventDefault();
      }
    };
    const drop = (ev) => {
      const dt = ev.dataTransfer;
      if (!dt || !P.current.act || !P.current.act.accepts || !P.current.act.accepts(dt)) return;
      ev.preventDefault(); ev.stopPropagation();
      if (P.current.readOnly) return;
      const pt = screenToWorld(ev.clientX, ev.clientY);
      P.current.act.drop(dt, { x: Math.round(pt.x), y: Math.round(pt.y) });
    };
    host.addEventListener('dragover', over, true);
    host.addEventListener('drop', drop, true);
    return () => {
      host.removeEventListener('dragover', over, true);
      host.removeEventListener('drop', drop, true);
    };
  }, [screenToWorld]);

  // --- Keyboard shortcuts ---
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
      if (document.querySelector('[class*="z-[350]"]')) return; // Lightbox open

      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (e.key === ' ') { setSpaceDown(true); e.preventDefault(); return; }
      if (e.key === 'Escape') {
        if (P.current.linkMode && P.current.onLinkMode) { P.current.onLinkMode(false); return; }
        setSelCards(new Set()); setSelEls(new Set()); setStyleOpen(false); setTool('select');
        return;
      }
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) handleRedo(); else handleUndo(); return; }
      if (mod && k === 'y') { e.preventDefault(); handleRedo(); return; }
      if (mod && k === 'd') { e.preventDefault(); duplicateSelection(); return; }
      if (mod && k === 'a') {
        e.preventDefault();
        setSelCards(new Set(cardItems.map(c => c.r.id)));
        setSelEls(new Set(elementsRef.current.filter(x => !x.isDeleted).map(x => x.id)));
        return;
      }
      if (mod && k === '0') { e.preventDefault(); fitContent(1); return; }
      if (mod && k === '1') { e.preventDefault(); updateView({ ...viewRef.current, z: 1 }); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelection(); return; }
      if (mod) return;
      if (k === 'v') setTool('select');
      else if (k === 'h') setTool('pan');
      else if (k === 'p') { prevToolRef.current = 'pen'; setTool('pen'); }
      else if (k === 'm') { prevToolRef.current = 'marker'; setTool('marker'); }
      else if (k === 'e') setTool('eraser');
      else if (k === 'r') setTool('rectangle');
      else if (k === 'o') setTool('ellipse');
      else if (k === 'a') setTool('arrow');
      else if (k === 'l') setTool('line');
      else if (k === 't') setTool('text');
      else if (e.key === ']') moveLayer(1);
      else if (e.key === '[') moveLayer(-1);
    };
    const onKeyUp = (e) => { if (e.key === ' ') setSpaceDown(false); };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); };
  }, [handleUndo, handleRedo, duplicateSelection, deleteSelection, cardItems, fitContent, updateView, moveLayer]);

  // --- Pointer gestures (pan, pinch, pen, marker, eraser, shapes, drag, resize, rotate) ---
  const markPenSeen = useCallback((e) => {
    if (e.pointerType === 'pen' && !penSeen) {
      setPenSeen(true);
      try { localStorage.setItem('cf_pen_seen', '1'); } catch (err) {}
    }
  }, [penSeen]);

  const abortLiveGesture = useCallback(() => {
    gestureRef.current = null;
    syncRef.current.busy = false;
    clearLiveCanvas();
    setDraftShape(null);
    setLiveCord(null);
    setDragPreviewSync(null);
    setMarquee(null);
    setEraserTrail(null);
    setBindHighlight(null);
  }, [clearLiveCanvas, setDragPreviewSync]);

  const beginDragSelection = useCallback((e, cardsSet, elsSet) => {
    const pt = screenToWorld(e.clientX, e.clientY);
    const startCards = {};
    cardsSet.forEach(id => { const b = cardBoxes.get(id); if (b) startCards[id] = { ...b }; });
    const startEls = {};
    elementsRef.current.forEach(el => {
      if (elsSet.has(el.id) && !el.isDeleted) startEls[el.id] = { x: el.x, y: el.y };
    });
    syncRef.current.busy = true;
    gestureRef.current = {
      kind: 'drag',
      pointerId: e.pointerId,
      startPt: pt,
      startCards,
      startEls,
      altDup: e.altKey,
      moved: false,
    };
    try { hostRef.current.setPointerCapture(e.pointerId); } catch (err) {}
  }, [screenToWorld, cardBoxes]);

  const onCardPointerDown = useCallback((e, type, id) => {
    if (e.button === 1 || spaceDown || tool === 'pan') return; // let board pan handle it
    if (tool !== 'select' && !linkMode) return; // drawing/shapes go over cards!
    e.stopPropagation();
    markPenSeen(e);

    if (linkMode && !P.current.readOnly) {
      if (!linkStartId) setLinkStartId(id);
      else if (linkStartId === id) setLinkStartId(null);
      else { makeLinkBetween(linkStartId, id); setLinkStartId(null); }
      return;
    }

    // Touch double-tap detection (iPad doesn't fire reliable dblclick)
    const now = Date.now(), last = syncRef.current.tap;
    if (last && last.id === id && now - last.t < 360 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 22) {
      syncRef.current.tap = null;
      if (type === 'sticky' && !P.current.readOnly) setEditingStickyId(id);
      else if (P.current.act && P.current.act.open) P.current.act.open(type, id);
      return;
    }
    syncRef.current.tap = { id, t: now, x: e.clientX, y: e.clientY };

    if (P.current.readOnly) return;
    setStyleOpen(false);
    let nextCards = new Set(selCardsRef.current);
    let nextEls = new Set(selElsRef.current);
    if (!nextCards.has(id)) {
      const grp = expandCardGroup(id);
      if (e.shiftKey) grp.forEach(g => nextCards.add(g));
      else { nextCards = grp; nextEls = new Set(); }
      setSelCards(nextCards);
      setSelEls(nextEls);
    }
    beginDragSelection(e, nextCards, nextEls);
  }, [spaceDown, tool, linkMode, linkStartId, markPenSeen, makeLinkBetween, expandCardGroup, beginDragSelection]);

  const onCardDoubleClick = useCallback((e, type, id) => {
    e.stopPropagation();
    if (type === 'sticky' && !P.current.readOnly) setEditingStickyId(id);
    else if (P.current.act && P.current.act.open) P.current.act.open(type, id);
  }, []);

  const onPortPointerDown = useCallback((e, type, id, side) => {
    if (P.current.readOnly) return;
    e.stopPropagation();
    const box = cardBoxes.get(id);
    if (!box) return;
    const p1 = cbPortPoint(box, side);
    const pt = screenToWorld(e.clientX, e.clientY);
    setSelLink(null);
    setStyleOpen(false);
    syncRef.current.busy = true;
    const p2 = { x: pt.x, y: pt.y, nx: -p1.nx, ny: -p1.ny };
    gestureRef.current = {
      kind: 'cord',
      pointerId: e.pointerId,
      fromId: id,
      fromType: type,
      fromSide: side,
      p1,
      targetId: null,
      targetSide: null,
    };
    setLiveCord({ p1, p2, targetId: null, snapped: false });
    try { hostRef.current.setPointerCapture(e.pointerId); } catch (err) {}
  }, [cardBoxes, screenToWorld]);

  const onBoardPointerDown = useCallback((e) => {
    if (e.target && e.target.closest && e.target.closest('.cb-rail, .cb-bottom-bar, .cb-ctx-pill, .cb-cord-pill, .cb-minimap, .cb-linkbar, .cb-text-edit, .cb-overlay-slot, .cf-menu, [data-cf="board-picker"]')) return;
    markPenSeen(e);

    // Two-finger pinch/pan capture on touch screens
    if (e.pointerType === 'touch') {
      touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchesRef.current.size === 2) {
        abortLiveGesture();
        const pts = [...touchesRef.current.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
        const r = hostRef.current.getBoundingClientRect();
        const v = viewRef.current;
        pinchRef.current = {
          dist: Math.max(1, dist),
          z0: v.z,
          wx: (mx - r.left) / v.z - v.x,
          wy: (my - r.top) / v.z - v.y,
        };
        return;
      }
      if (pinchRef.current) return;
    }

    setStyleOpen(false);
    const pt = screenToWorld(e.clientX, e.clientY);

    // Link mode click
    if (linkMode && !P.current.readOnly) {
      const hit = findTargetAt(pt.x, pt.y, { includeInk: false });
      const tid = hit ? hit.id : null;
      if (!tid || linkStartId === tid) setLinkStartId(null);
      else if (!linkStartId) setLinkStartId(tid);
      else { makeLinkBetween(linkStartId, tid); setLinkStartId(null); }
      return;
    }

    // Pan: middle mouse, Space+drag, Hand tool, readOnly drag, or palm-rejected single finger when pen has been used
    const wantsPan = e.button === 1 || spaceDown || tool === 'pan' || P.current.readOnly
      || (penSeen && e.pointerType === 'touch' && tool !== 'select');
    if (wantsPan) {
      gestureRef.current = {
        kind: 'pan',
        pointerId: e.pointerId,
        sx: e.clientX, sy: e.clientY,
        vx: viewRef.current.x, vy: viewRef.current.y,
      };
      try { hostRef.current.setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }
    if (e.button !== 0) return;

    // Select tool
    if (tool === 'select') {
      const hit = findTargetAt(pt.x, pt.y, { includeInk: true });
      if (hit && hit.kind === 'el') {
        let nextEls = new Set(selElsRef.current);
        let nextCards = new Set(selCardsRef.current);
        if (!nextEls.has(hit.id)) {
          const grp = expandElGroup([hit.id]);
          if (e.shiftKey) grp.forEach(g => nextEls.add(g));
          else { nextEls = grp; nextCards = new Set(); }
          setSelEls(nextEls);
          setSelCards(nextCards);
        }
        // Sync toolbar style indicator to clicked element
        if (hit.el) {
          setStyle(s => ({
            strokeColor: hit.el.strokeColor || s.strokeColor,
            backgroundColor: hit.el.backgroundColor || 'transparent',
            strokeWidth: hit.el.strokeWidth || s.strokeWidth,
            strokeStyle: hit.el.strokeStyle || 'solid',
            opacity: hit.el.opacity ?? 100,
          }));
        }
        beginDragSelection(e, nextCards, nextEls);
        return;
      }
      if (!e.shiftKey) { setSelCards(new Set()); setSelEls(new Set()); setSelLink(null); }
      gestureRef.current = { kind: 'marquee', pointerId: e.pointerId, x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
      setMarquee({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
      try { hostRef.current.setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }

    // Pen / Marker (zero-React GPU live canvas + Excalidraw-grade perfect-freehand)
    if (tool === 'pen' || tool === 'marker') {
      const isPen = e.pointerType === 'pen';
      const isMarker = tool === 'marker';
      const hasRealPress = isPen && e.pressure > 0 && Math.abs(e.pressure - 0.5) > 0.005;
      const press = hasRealPress ? e.pressure : 0.5;
      const stroke = cbNewEl({
        id: cbNewId('ink'),
        type: 'freedraw',
        x: pt.x, y: pt.y,
        points: [[0, 0]],
        pressures: [press],
        simulatePressure: !hasRealPress,
        strokeColor: isMarker ? (style.strokeColor === CB_TEXT ? '#facc15' : style.strokeColor) : style.strokeColor,
        strokeWidth: isMarker ? Math.max(4, style.strokeWidth * 1.5) : style.strokeWidth,
        opacity: isMarker ? 42 : (style.opacity ?? 100),
        customData: isMarker ? { marker: 1 } : undefined,
      });
      syncRef.current.busy = true;
      const rect = hostRef.current ? hostRef.current.getBoundingClientRect() : { left: 0, top: 0 };
      gestureRef.current = { kind: 'draw', pointerId: e.pointerId, stroke, isPen, rect };
      if (selCardsRef.current.size) setSelCards(new Set());
      if (selElsRef.current.size) setSelEls(new Set());
      if (selLinkRef.current) setSelLink(null);
      renderLiveStroke(stroke);
      try { hostRef.current.setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }

    // Eraser
    if (tool === 'eraser') {
      const hitSet = new Set();
      const rad = 12 / (viewRef.current.z || 1);
      for (const el of elementsRef.current) {
        if (cbSegmentHitsEl(el, pt.x, pt.y, pt.x, pt.y, rad)) hitSet.add(el.id);
      }
      syncRef.current.busy = true;
      gestureRef.current = { kind: 'erase', pointerId: e.pointerId, lastPt: pt, trail: [[pt.x, pt.y]], hitSet };
      setEraserTrail([[pt.x, pt.y]]);
      if (hitSet.size) {
        commitElements(prev => prev.map(el => hitSet.has(el.id) ? cbBump(el, { isDeleted: true }) : el));
      }
      try { hostRef.current.setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }

    // Text tool
    if (tool === 'text') {
      const tel = cbNewEl({
        id: cbNewId('tx'),
        type: 'text',
        x: pt.x, y: pt.y - 10,
        text: '', originalText: '',
        fontSize: 20, fontFamily: 6, textAlign: 'left',
        strokeColor: style.strokeColor, opacity: style.opacity ?? 100,
        width: 240, height: 30, lineHeight: 1.32,
      });
      commitElements(prev => [...prev, tel]);
      setSelEls(new Set([tel.id]));
      setSelCards(new Set());
      setEditingTextId(tel.id);
      setTool('select');
      return;
    }

    // Shape / Line / Arrow tool
    if (['rectangle', 'ellipse', 'diamond', 'line', 'arrow'].includes(tool)) {
      const isLine = tool === 'line' || tool === 'arrow';
      let startBinding = null;
      if (tool === 'arrow') {
        const startHit = findTargetAt(pt.x, pt.y, { includeInk: false });
        if (startHit) startBinding = { elementId: startHit.id, focus: 0, gap: 8 };
      }
      const shape = cbNewEl({
        id: cbNewId('sh'),
        type: tool,
        x: pt.x, y: pt.y,
        width: 0, height: 0,
        points: isLine ? [[0, 0], [0, 0]] : undefined,
        strokeColor: style.strokeColor,
        backgroundColor: isLine ? 'transparent' : style.backgroundColor,
        strokeWidth: style.strokeWidth,
        strokeStyle: style.strokeStyle,
        opacity: style.opacity ?? 100,
        roundness: tool === 'rectangle' ? { type: 3 } : null,
        startArrowhead: null,
        endArrowhead: tool === 'arrow' ? 'arrow' : null,
        startBinding,
        endBinding: null,
      });
      syncRef.current.busy = true;
      gestureRef.current = { kind: 'shape', pointerId: e.pointerId, startPt: pt, shape };
      setDraftShape(shape);
      setSelCards(new Set()); setSelEls(new Set());
      try { hostRef.current.setPointerCapture(e.pointerId); } catch (err) {}
    }
  }, [markPenSeen, abortLiveGesture, screenToWorld, linkMode, linkStartId, findTargetAt, makeLinkBetween,
      spaceDown, tool, penSeen, expandElGroup, beginDragSelection, style, commitElements, renderLiveStroke]);

  const onBoardPointerMove = useCallback((e) => {
    // Handle two-finger pinch/pan
    if (e.pointerType === 'touch' && touchesRef.current.has(e.pointerId)) {
      touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinchRef.current && touchesRef.current.size === 2) {
        const pts = [...touchesRef.current.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
        const r = hostRef.current.getBoundingClientRect();
        const p = pinchRef.current;
        const nz = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, p.z0 * (dist / p.dist)));
        updateView({ z: nz, x: (mx - r.left) / nz - p.wx, y: (my - r.top) / nz - p.wy });
        return;
      }
    }

    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;

    if (g.kind === 'pan') {
      const v = viewRef.current;
      updateView({ z: v.z, x: g.vx + (e.clientX - g.sx) / v.z, y: g.vy + (e.clientY - g.sy) / v.z });
      return;
    }

    const pt = screenToWorld(e.clientX, e.clientY);

    if (g.kind === 'draw') {
      const ne = e.nativeEvent;
      const events = (ne && ne.getCoalescedEvents && ne.getCoalescedEvents().length) ? ne.getCoalescedEvents() : [e];
      const s = g.stroke;
      const v = viewRef.current;
      const z = v.z || 1;
      const rL = g.rect.left, rT = g.rect.top;
      const minStep = 0.25 / z;
      let added = false;
      for (const ev of events) {
        const rx = (ev.clientX - rL) / z - v.x - s.x;
        const ry = (ev.clientY - rT) / z - v.y - s.y;
        const last = s.points[s.points.length - 1];
        if (Math.hypot(rx - last[0], ry - last[1]) < minStep) continue;
        if (g.isPen && ev.pressure > 0 && Math.abs(ev.pressure - 0.5) > 0.005) s.simulatePressure = false;
        s.points.push([rx, ry]);
        s.pressures.push((g.isPen && ev.pressure > 0) ? ev.pressure : 0.5);
        added = true;
      }
      if (added) scheduleLiveStroke();
      return;
    }

    if (g.kind === 'erase') {
      const rad = 12 / (viewRef.current.z || 1);
      const newlyHit = new Set();
      for (const el of elementsRef.current) {
        if (!el.isDeleted && cbSegmentHitsEl(el, g.lastPt.x, g.lastPt.y, pt.x, pt.y, rad)) {
          newlyHit.add(el.id);
        }
      }
      g.lastPt = pt;
      g.trail.push([pt.x, pt.y]);
      if (g.trail.length > 24) g.trail.shift();
      setEraserTrail(g.trail.slice());
      if (newlyHit.size) {
        // Erase whole group if part of a lighting fixture
        const toDel = expandElGroup([...newlyHit]);
        commitElements(prev => prev.map(el => toDel.has(el.id) && !el.isDeleted ? cbBump(el, { isDeleted: true }) : el));
      }
      return;
    }

    if (g.kind === 'shape') {
      const s = g.shape;
      let dx = pt.x - g.startPt.x, dy = pt.y - g.startPt.y;
      if (e.shiftKey) {
        if (s.type === 'line' || s.type === 'arrow') {
          const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(dx, dy);
          dx = Math.cos(ang) * len; dy = Math.sin(ang) * len;
        } else {
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          dx = Math.sign(dx || 1) * side; dy = Math.sign(dy || 1) * side;
        }
      }
      if (s.type === 'line' || s.type === 'arrow') {
        s.points = [[0, 0], [dx, dy]];
        s.width = Math.abs(dx); s.height = Math.abs(dy);
        if (s.type === 'arrow') {
          const over = findTargetAt(pt.x, pt.y, { includeInk: false });
          if (over && (!s.startBinding || over.id !== s.startBinding.elementId)) {
            s.endBinding = { elementId: over.id, focus: 0, gap: 8 };
            setBindHighlight(over.box || cbRotatedBox(over.el));
          } else {
            s.endBinding = null;
            setBindHighlight(null);
          }
        }
      } else {
        s.x = dx < 0 ? g.startPt.x + dx : g.startPt.x;
        s.y = dy < 0 ? g.startPt.y + dy : g.startPt.y;
        s.width = Math.abs(dx);
        s.height = Math.abs(dy);
      }
      setDraftShape({ ...s });
      return;
    }

    if (g.kind === 'drag') {
      const dx = pt.x - g.startPt.x, dy = pt.y - g.startPt.y;
      if (!g.moved && Math.hypot(dx, dy) < 3 / (viewRef.current.z || 1)) return;
      g.moved = true;
      const cardsPatch = {};
      for (const [id, b] of Object.entries(g.startCards)) {
        cardsPatch[id] = { x: Math.round(b.x + dx), y: Math.round(b.y + dy) };
      }
      setDragPreviewSync({ cards: cardsPatch });
      if (Object.keys(g.startEls).length) {
        setElements(prev => prev.map(el => {
          const st = g.startEls[el.id];
          return st ? { ...el, x: st.x + dx, y: st.y + dy } : el;
        }));
      }
      return;
    }

    if (g.kind === 'resize') {
      const dx = pt.x - g.startPt.x, dy = pt.y - g.startPt.y;
      const b0 = g.bounds;
      let nx = b0.x, ny = b0.y, nw = b0.w, nh = b0.h;
      if (g.handle.includes('e')) nw = Math.max(24, b0.w + dx);
      if (g.handle.includes('s')) nh = Math.max(24, b0.h + dy);
      if (g.handle.includes('w')) { nw = Math.max(24, b0.w - dx); nx = b0.x + b0.w - nw; }
      if (g.handle.includes('n')) { nh = Math.max(24, b0.h - dy); ny = b0.y + b0.h - nh; }
      if (g.keepAspect || e.shiftKey) {
        const ar = b0.w / Math.max(1, b0.h);
        if (Math.abs(nw - b0.w) >= Math.abs(nh - b0.h)) {
          nh = nw / ar;
          if (g.handle.includes('n')) ny = b0.y + b0.h - nh;
        } else {
          nw = nh * ar;
          if (g.handle.includes('w')) nx = b0.x + b0.w - nw;
        }
      }
      const sx = nw / Math.max(1, b0.w), sy = nh / Math.max(1, b0.h);
      const cardsPatch = {};
      for (const [id, c] of Object.entries(g.startCards)) {
        const w = Math.max(40, Math.round(c.w * sx));
        const h = Math.max(30, Math.round(c.h * sy));
        cardsPatch[id] = {
          x: Math.round(nx + (c.x - b0.x) * sx),
          y: Math.round(ny + (c.y - b0.y) * sy),
          w,
          ...(c.type === 'ref' || c.type === 'frame' ? { h: Math.round(w / (c.w / Math.max(1, c.h))) } : { h }),
        };
      }
      setDragPreviewSync({ cards: cardsPatch });
      if (Object.keys(g.startEls).length) {
        setElements(prev => prev.map(el => {
          const s0 = g.startEls[el.id];
          if (!s0) return el;
          if (Array.isArray(s0.points)) {
            return {
              ...el,
              x: nx + (s0.x - b0.x) * sx,
              y: ny + (s0.y - b0.y) * sy,
              width: s0.width * sx,
              height: s0.height * sy,
              points: s0.points.map(q => [q[0] * sx, q[1] * sy]),
            };
          }
          return {
            ...el,
            x: nx + (s0.x - b0.x) * sx,
            y: ny + (s0.y - b0.y) * sy,
            width: Math.max(4, s0.width * sx),
            height: Math.max(4, s0.height * sy),
          };
        }));
      }
      return;
    }

    if (g.kind === 'rotate') {
      const ang = Math.atan2(pt.y - g.cy, pt.x - g.cx);
      let delta = ang - g.startAng;
      if (e.shiftKey) delta = Math.round(delta / (Math.PI / 12)) * (Math.PI / 12);
      const cos = Math.cos(delta), sin = Math.sin(delta);
      setElements(prev => prev.map(el => {
        const s0 = g.startEls[el.id];
        if (!s0) return el;
        const dx = s0.cx - g.cx, dy = s0.cy - g.cy;
        const ncx = g.cx + dx * cos - dy * sin;
        const ncy = g.cy + dx * sin + dy * cos;
        return {
          ...el,
          x: s0.x + (ncx - s0.cx),
          y: s0.y + (ncy - s0.cy),
          angle: (s0.angle || 0) + delta,
        };
      }));
      return;
    }

    if (g.kind === 'cord') {
      const over = findTargetAt(pt.x, pt.y, { includeInk: false });
      if (over && over.id !== g.fromId) {
        const tBox = over.box || cbRotatedBox(over.el);
        const p2 = cbClosestPort(tBox, pt);
        g.targetId = over.id;
        g.targetSide = p2.side;
        setLiveCord({ p1: g.p1, p2, targetId: over.id, snapped: true });
      } else {
        g.targetId = null;
        g.targetSide = null;
        const dx = pt.x - g.p1.x, dy = pt.y - g.p1.y;
        const nx = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? -1 : 1) : 0;
        const ny = Math.abs(dx) >= Math.abs(dy) ? 0 : (dy >= 0 ? -1 : 1);
        setLiveCord({ p1: g.p1, p2: { x: pt.x, y: pt.y, nx, ny }, targetId: null, snapped: false });
      }
      return;
    }

    if (g.kind === 'marquee') {
      g.x1 = pt.x; g.y1 = pt.y;
      setMarquee({ x0: g.x0, y0: g.y0, x1: pt.x, y1: pt.y });
    }
  }, [updateView, screenToWorld, expandElGroup, commitElements, findTargetAt, scheduleLiveStroke]);

  const onBoardPointerUp = useCallback((e) => {
    if (e.pointerType === 'touch') {
      touchesRef.current.delete(e.pointerId);
      if (pinchRef.current && touchesRef.current.size < 2) {
        if (touchesRef.current.size === 0) pinchRef.current = null;
        return;
      }
    }
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    syncRef.current.busy = false;
    try { if (hostRef.current.hasPointerCapture(e.pointerId)) hostRef.current.releasePointerCapture(e.pointerId); } catch (err) {}

    if (g.kind === 'draw') {
      const s = g.stroke;
      clearLiveCanvas();
      if (s.points.length === 1) {
        s.points.push([0.4, 0.4]);
        s.pressures.push(s.pressures[0] ?? 0.5);
      }
      if (s.points.length >= 2) {
        const b = cbElBox(s);
        const done = cbBump({ ...s, width: b.w, height: b.h });
        commitElements(prev => [...prev, done]);
      }
    } else if (g.kind === 'erase') {
      setEraserTrail(null);
    } else if (g.kind === 'shape') {
      const s = g.shape;
      setDraftShape(null);
      setBindHighlight(null);
      const bigEnough = (s.type === 'line' || s.type === 'arrow')
        ? Math.hypot(s.points[1][0], s.points[1][1]) >= 8
        : (s.width >= 6 || s.height >= 6);
      if (bigEnough) {
        // Arrow from card to scene => link card to scene instead of keeping loose arrow!
        if (s.type === 'arrow' && s.startBinding && s.endBinding) {
          const ca = cardMap.get(s.startBinding.elementId);
          const cb = cardMap.get(s.endBinding.elementId);
          if (ca && cb && (ca.type === 'scene' || cb.type === 'scene') && ca.type !== cb.type) {
            const sc = ca.type === 'scene' ? ca : cb;
            const it = sc === ca ? cb : ca;
            if (P.current.act && P.current.act.link) P.current.act.link(it.type, it.r.id, sc.r.id);
            setTool('select');
            return;
          }
        }
        const done = cbBump(s);
        commitElements(prev => [...prev, done]);
        setSelEls(new Set([done.id]));
        setTool('select');
      }
    } else if (g.kind === 'drag') {
      const dp = dragPreviewRef.current;
      setDragPreviewSync(null);
      if (g.moved) {
        if (g.altDup) {
          const pt = screenToWorld(e.clientX, e.clientY);
          const dx = Math.round(pt.x - g.startPt.x), dy = Math.round(pt.y - g.startPt.y);
          // Restore originals, create copies at destination
          if (Object.keys(g.startEls).length) {
            setElements(prev => prev.map(el => g.startEls[el.id] ? { ...el, ...g.startEls[el.id] } : el));
          }
          duplicateSelection(dx, dy);
        } else {
          if (dp && dp.cards && P.current.act) {
            for (const [id, patch] of Object.entries(dp.cards)) {
              const c = cardMap.get(id);
              if (c) P.current.act.patch(CB_COLL[c.type], id, { x: patch.x, y: patch.y });
            }
          }
          if (Object.keys(g.startEls).length) {
            const pt = screenToWorld(e.clientX, e.clientY);
            const dx = pt.x - g.startPt.x, dy = pt.y - g.startPt.y;
            const prevWithOrig = elementsRef.current.map(el => g.startEls[el.id] ? { ...el, ...g.startEls[el.id] } : el);
            const nextWithMoved = prevWithOrig.map(el => g.startEls[el.id] ? cbBump(el, { x: g.startEls[el.id].x + dx, y: g.startEls[el.id].y + dy }) : el);
            elementsRef.current = prevWithOrig;
            commitElements(nextWithMoved);
          }
        }
      }
    } else if (g.kind === 'resize') {
      const dp = dragPreviewRef.current;
      setDragPreviewSync(null);
      if (dp && dp.cards && P.current.act) {
        for (const [id, patch] of Object.entries(dp.cards)) {
          const c = cardMap.get(id);
          if (!c) continue;
          const out = { x: patch.x, y: patch.y, w: patch.w };
          if (c.type !== 'ref' && c.type !== 'frame') out.h = patch.h;
          P.current.act.patch(CB_COLL[c.type], id, out);
        }
      }
      if (Object.keys(g.startEls).length) {
        const cur = elementsRef.current;
        const prevWithOrig = cur.map(el => g.startEls[el.id] ? { ...el, ...g.startEls[el.id] } : el);
        const nextBumped = cur.map(el => g.startEls[el.id] ? cbBump(el) : el);
        elementsRef.current = prevWithOrig;
        commitElements(nextBumped);
      }
    } else if (g.kind === 'rotate') {
      const cur = elementsRef.current;
      const prevWithOrig = cur.map(el => g.startEls[el.id] ? { ...el, x: g.startEls[el.id].x, y: g.startEls[el.id].y, angle: g.startEls[el.id].angle } : el);
      const nextBumped = cur.map(el => g.startEls[el.id] ? cbBump(el) : el);
      elementsRef.current = prevWithOrig;
      commitElements(nextBumped);
    } else if (g.kind === 'cord') {
      setLiveCord(null);
      if (g.targetId && g.targetId !== g.fromId) {
        makeLinkBetween(g.fromId, g.targetId, g.fromSide, g.targetSide);
      }
    } else if (g.kind === 'marquee') {
      setMarquee(null);
      const box = {
        x: Math.min(g.x0, g.x1), y: Math.min(g.y0, g.y1),
        w: Math.abs(g.x1 - g.x0), h: Math.abs(g.y1 - g.y0),
      };
      if (box.w > 4 || box.h > 4) {
        const nc = new Set(e.shiftKey ? selCardsRef.current : []);
        const ne = new Set(e.shiftKey ? selElsRef.current : []);
        for (const c of cardItems) if (cbBoxIntersects(box, c.box)) nc.add(c.r.id);
        for (const el of elementsRef.current) if (!el.isDeleted && cbBoxIntersects(box, cbRotatedBox(el))) ne.add(el.id);
        setSelCards(nc);
        setSelEls(expandElGroup([...ne]));
      }
    }

    // Apply any remote cloud updates deferred during gesture
    if (syncRef.current.remoteQueue) {
      const rq = syncRef.current.remoteQueue;
      syncRef.current.remoteQueue = null;
      mergeRemote(rq.els, rq.server);
    }
  }, [commitElements, cardMap, dragPreview, screenToWorld, duplicateSelection, cardItems, expandElGroup, mergeRemote, makeLinkBetween, clearLiveCanvas]);

  // Double-click on empty canvas or shape -> inline text edit
  const onBoardDoubleClick = useCallback((e) => {
    if (P.current.readOnly) return;
    if (e.target && e.target.closest && e.target.closest('.cb-card, .cb-rail, .cb-bottom-bar, .cb-ctx-pill, .cb-cord-pill, .cb-minimap, .cb-overlay-slot, [data-cf="board-picker"]')) return;
    const pt = screenToWorld(e.clientX, e.clientY);
    const hit = findTargetAt(pt.x, pt.y, { includeInk: true });
    if (hit && hit.kind === 'el') {
      const el = elementsRef.current.find(x => x.id === hit.id && !x.isDeleted);
      if (el && el.type === 'text') { setEditingTextId(el.id); return; }
      if (el && ['rectangle', 'ellipse', 'diamond'].includes(el.type)) {
        const existing = elementsRef.current.find(x => x.containerId === el.id && !x.isDeleted);
        if (existing) { setEditingTextId(existing.id); return; }
        const tid = el.id + '~l';
        const labelEl = cbNewEl({
          id: tid, type: 'text', containerId: el.id, text: '', originalText: '',
          x: el.x + 8, y: el.y + el.height / 2 - 12, width: Math.max(40, el.width - 16), height: 24,
          fontSize: 16, fontFamily: 6, textAlign: 'center', verticalAlign: 'middle',
          strokeColor: CB_TEXT, lineHeight: 1.32, groupIds: el.groupIds || [],
        });
        commitElements(prev => [
          ...prev.map(x => x.id === el.id ? cbBump(x, { boundElements: [...(x.boundElements || []), { type: 'text', id: tid }] }) : x),
          labelEl,
        ]);
        setEditingTextId(tid);
        return;
      }
    }
    const tel = cbNewEl({
      id: cbNewId('tx'), type: 'text', x: pt.x, y: pt.y - 10,
      text: '', originalText: '', fontSize: 20, fontFamily: 6, textAlign: 'left',
      strokeColor: style.strokeColor, opacity: style.opacity ?? 100, width: 240, height: 30, lineHeight: 1.32,
    });
    commitElements(prev => [...prev, tel]);
    setSelEls(new Set([tel.id]));
    setEditingTextId(tel.id);
  }, [screenToWorld, findTargetAt, style, commitElements]);

  // --- Selection bounds, resize & rotate handlers ---
  const selectedBounds = useMemo(() => {
    const boxes = [];
    selCards.forEach(id => { const b = liveCardBoxes.get(id); if (b) boxes.push(b); });
    elements.forEach(e => { if (selEls.has(e.id) && !e.isDeleted) boxes.push(cbRotatedBox(e)); });
    return cbUnionBoxes(boxes);
  }, [selCards, selEls, liveCardBoxes, elements]);

  const onHandleDown = useCallback((e, handle) => {
    if (P.current.readOnly || !selectedBounds) return;
    const pt = screenToWorld(e.clientX, e.clientY);
    const startCards = {};
    let hasAspectLocked = false;
    selCardsRef.current.forEach(id => {
      const c = cardMap.get(id);
      if (c) {
        startCards[id] = { ...c.box, type: c.type };
        if (c.type === 'ref' || c.type === 'frame') hasAspectLocked = true;
      }
    });
    const startEls = {};
    elementsRef.current.forEach(el => {
      if (selElsRef.current.has(el.id) && !el.isDeleted) {
        startEls[el.id] = {
          x: el.x, y: el.y, width: el.width, height: el.height,
          points: Array.isArray(el.points) ? el.points.map(q => [q[0], q[1]]) : undefined,
        };
      }
    });
    syncRef.current.busy = true;
    gestureRef.current = {
      kind: 'resize', pointerId: e.pointerId, handle, startPt: pt,
      bounds: { ...selectedBounds }, startCards, startEls, keepAspect: hasAspectLocked,
    };
    try { hostRef.current.setPointerCapture(e.pointerId); } catch (err) {}
  }, [selectedBounds, screenToWorld, cardMap]);

  const onRotateDown = useCallback((e) => {
    if (P.current.readOnly || !selectedBounds || !selElsRef.current.size) return;
    const pt = screenToWorld(e.clientX, e.clientY);
    const cx = selectedBounds.x + selectedBounds.w / 2;
    const cy = selectedBounds.y + selectedBounds.h / 2;
    const startEls = {};
    elementsRef.current.forEach(el => {
      if (selElsRef.current.has(el.id) && !el.isDeleted) {
        const b = cbElBox(el);
        startEls[el.id] = { x: el.x, y: el.y, angle: el.angle || 0, cx: b.x + b.w / 2, cy: b.y + b.h / 2 };
      }
    });
    syncRef.current.busy = true;
    gestureRef.current = {
      kind: 'rotate', pointerId: e.pointerId, cx, cy,
      startAng: Math.atan2(pt.y - cy, pt.x - cx), startEls,
    };
    try { hostRef.current.setPointerCapture(e.pointerId); } catch (err) {}
  }, [selectedBounds, screenToWorld]);

  // --- Contextual action pill state ---
  const ctxState = useMemo(() => {
    if (!selectedBounds || dragPreview || draftShape || marquee || editingTextId || editingStickyId) return null;
    const topCenter = worldToScreen(selectedBounds.x + selectedBounds.w / 2, selectedBounds.y);
    const singleCard = (selCards.size === 1 && selEls.size === 0) ? cardMap.get([...selCards][0]) : null;
    const selLiveEls = elements.filter(e => selEls.has(e.id) && !e.isDeleted);
    const hasInk = selLiveEls.some(e => e.type === 'freedraw');
    const sharedGroups = selLiveEls.length > 0
      ? (selLiveEls[0].groupIds || []).filter(g => selLiveEls.every(e => (e.groupIds || []).includes(g)))
      : [];
    const canUngroup = selLiveEls.some(e => (e.groupIds || []).length > 0);
    const canGroup = selLiveEls.length >= 2 && selCards.size === 0 && sharedGroups.length === 0;
    return {
      anchor: { x: topCenter.x, y: topCenter.y - 16, maxW: size.w },
      singleCard: singleCard ? { type: singleCard.type, id: singleCard.r.id, r: singleCard.r } : null,
      hasInk,
      hasElements: selLiveEls.length > 0,
      canGroup,
      canUngroup,
      inkEls: selLiveEls.filter(e => e.type === 'freedraw'),
    };
  }, [selectedBounds, dragPreview, draftShape, marquee, editingTextId, editingStickyId,
      worldToScreen, selCards, selEls, cardMap, elements, size.w]);

  // --- Inline text commit ---
  const commitTextEdit = useCallback((id, value) => {
    setEditingTextId(null);
    const trimmed = String(value || '');
    commitElements(prev => prev.map(el => {
      if (el.id !== id) return el;
      if (!trimmed.trim()) return cbBump(el, { isDeleted: true });
      const m = cbMeasureText(trimmed, el.fontSize || 20, el.fontFamily || 6);
      return cbBump(el, { text: trimmed, originalText: trimmed, width: m.w, height: m.h });
    }));
  }, [commitElements]);

  const commitStickyEdit = useCallback((id, value) => {
    setEditingStickyId(null);
    if (P.current.act) P.current.act.patch('stickies', id, { text: value });
  }, []);

  const editingTextEl = editingTextId ? elements.find(e => e.id === editingTextId && !e.isDeleted) : null;
  const linkTargetRect = useMemo(() => {
    if (!linkStartId) return null;
    if (liveCardBoxes.has(linkStartId)) return liveCardBoxes.get(linkStartId);
    const e = elements.find(x => x.id === linkStartId && !x.isDeleted);
    return e ? cbRotatedBox(e) : null;
  }, [linkStartId, liveCardBoxes, elements]);

  const boardCursor = spaceDown || tool === 'pan' ? 'grab'
    : (tool === 'pen' || tool === 'marker' || tool === 'eraser' || ['rectangle', 'ellipse', 'diamond', 'arrow', 'line'].includes(tool))
      ? 'var(--cf-cross, crosshair)'
      : tool === 'text' ? 'text' : 'default';

  const gridSize = 28 * view.z;
  const showGrid = gridSize >= 12;

  return (
    <div
      ref={hostRef}
      className="cb-root cf-exc w-full flex-1 min-h-0 relative"
      data-cf="exc-board"
      style={{
        cursor: boardCursor,
        backgroundSize: showGrid ? `${gridSize}px ${gridSize}px` : undefined,
        backgroundPosition: showGrid ? `${view.x * view.z}px ${view.y * view.z}px` : undefined,
        backgroundImage: showGrid ? 'radial-gradient(circle, rgba(240,238,230,0.09) 1px, transparent 1px)' : 'none',
      }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={onBoardPointerDown}
      onPointerMove={onBoardPointerMove}
      onPointerUp={onBoardPointerUp}
      onPointerCancel={onBoardPointerUp}
      onDoubleClick={onBoardDoubleClick}
    >
      {/* Hardware-accelerated DOM Card Layer (native Display P3 <img>!) */}
      <div
        className="cb-world"
        style={{
          transform: `translate3d(${(view.x * view.z).toFixed(2)}px, ${(view.y * view.z).toFixed(2)}px, 0) scale(${view.z})`,
        }}
      >
        <CardLayer
          cardItems={cardItems}
          selectedCards={selCards}
          cordHoverId={liveCord && liveCord.targetId}
          cordActive={!!liveCord}
          canCord={!readOnly && tool === 'select' && !linkMode}
          editingStickyId={editingStickyId}
          interactive={tool === 'select' || linkMode}
          dragPreview={dragPreview}
          backdrop={backdrop}
          resolveMediaUrl={resolveMediaUrl}
          onDims={onRefDims}
          onCardPointerDown={onCardPointerDown}
          onCardDoubleClick={onCardDoubleClick}
          onCommitSticky={commitStickyEdit}
          onPortDown={onPortPointerDown}
        />
      </div>

      {/* Crisp infinite-zoom SVG Vector & Selection Layer */}
      <VectorLayer
        view={view}
        size={size}
        elements={elements}
        cardItems={liveCardItems}
        cardBoxes={liveCardBoxes}
        sceneIds={sceneIds}
        draftShape={draftShape}
        liveCord={liveCord}
        editingTextId={editingTextId}
        selectedBounds={selectedBounds}
        cardOnlySelection={selCards.size > 0 && selEls.size === 0}
        canRotate={selEls.size > 0 && selCards.size === 0 && !readOnly}
        bindHighlight={bindHighlight}
        linkTargetRect={linkTargetRect}
        marquee={marquee}
        eraserTrail={eraserTrail}
        selLinkId={selLink && selLink.id}
        onSelectLink={(info) => { if (!readOnly && tool === 'select') { setSelCards(new Set()); setSelEls(new Set()); setSelLink(info); } }}
        onSelectCordEl={(info) => { if (!readOnly && tool === 'select') { setSelCards(new Set()); setSelEls(new Set()); setSelLink(info); } }}
        onHandleDown={onHandleDown}
        onRotateDown={onRotateDown}
      />

      {/* Dedicated GPU 2D Canvas overlay for zero-React 120Hz live ink drawing */}
      <canvas ref={liveCanvasRef} className="cb-live-canvas" />

      {/* Quick unplug pill when clicking a cord */}
      {selLink && !readOnly && (() => {
        const pos = worldToScreen(selLink.mx || 0, selLink.my || 0);
        return (
          <button
            type="button"
            className="cb-cord-pill"
            data-cf="cb-unplug"
            style={{ left: pos.x, top: pos.y }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={deleteSelection}
          >
            ✕ Отвязать шнур
          </button>
        );
      })()}

      {/* Inline Text Editor overlay */}
      {editingTextEl && (() => {
        const host = editingTextEl.containerId ? elements.find(x => x.id === editingTextEl.containerId) : null;
        const b = host ? cbElBox(host) : cbElBox(editingTextEl);
        const pos = worldToScreen(b.x, b.y);
        const fz = (editingTextEl.fontSize || 20) * view.z;
        return (
          <textarea
            key={editingTextEl.id}
            autoFocus
            defaultValue={editingTextEl.text || ''}
            className="cb-text-edit"
            style={{
              left: pos.x, top: pos.y,
              minWidth: Math.max(120, b.w * view.z),
              minHeight: Math.max(fz * 1.6, b.h * view.z),
              fontSize: fz,
              fontFamily: cbFontCss(editingTextEl.fontFamily),
              color: editingTextEl.strokeColor || CB_TEXT,
              textAlign: editingTextEl.textAlign || 'left',
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onBlur={(e) => commitTextEdit(editingTextEl.id, e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
                e.preventDefault();
                commitTextEdit(editingTextEl.id, e.currentTarget.value);
              }
            }}
          />
        );
      })()}

      {/* Left vertical floating icon-only rail */}
      <LeftToolRail
        tool={tool}
        setTool={(t) => { if (t !== 'eraser') prevToolRef.current = t; setTool(t); }}
        style={style}
        onStyleChange={handleStyleChange}
        phone={phone}
        readOnly={readOnly}
        styleOpen={styleOpen}
        setStyleOpen={setStyleOpen}
        hasElSelection={selEls.size > 0}
      />

      {/* Bottom-left capsule: Undo/Redo, Zoom, Pencil Eraser */}
      <BottomBar
        zoom={view.z}
        canUndo={histRef.current.undo.length > 0}
        canRedo={histRef.current.redo.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onZoomStep={(dir) => {
          const v = viewRef.current, s = sizeRef.current;
          const nz = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.z * (dir > 0 ? 1.25 : 0.8)));
          const wx = (s.w / 2) / v.z - v.x, wy = (s.h / 2) / v.z - v.y;
          updateView({ z: nz, x: (s.w / 2) / nz - wx, y: (s.h / 2) / nz - wy });
        }}
        onZoomFit={() => fitContent(1)}
        onZoomReset={() => {
          const v = viewRef.current, s = sizeRef.current;
          const wx = (s.w / 2) / v.z - v.x, wy = (s.h / 2) / v.z - v.y;
          updateView({ z: 1, x: s.w / 2 - wx, y: s.h / 2 - wy });
        }}
        penSeen={penSeen}
        tool={tool}
        onSetEraser={(on) => setTool(on ? 'eraser' : (prevToolRef.current || 'pen'))}
        readOnly={readOnly}
        phone={phone}
      />

      {/* Contextual action pill above selected card / ink / shapes */}
      {ctxState && (
        <SelectionActionPill
          anchor={ctxState.anchor}
          singleCard={ctxState.singleCard}
          hasInk={ctxState.hasInk}
          hasElements={ctxState.hasElements}
          canGroup={ctxState.canGroup}
          canUngroup={ctxState.canUngroup}
          readOnly={readOnly}
          onOpenCard={(t, id) => P.current.act && P.current.act.open && P.current.act.open(t, id)}
          onOcr={() => runOcr(ctxState.inkEls)}
          onStickyColor={(id, color) => P.current.act && P.current.act.patch('stickies', id, { color })}
          onLayer={moveLayer}
          onDuplicate={() => duplicateSelection()}
          onGroup={groupSelection}
          onUngroup={ungroupSelection}
          onDelete={deleteSelection}
        />
      )}

      {/* Link mode floating banner */}
      {linkMode && <LinkModeBar stage={linkStartId ? 1 : 0} onDone={() => onLinkMode && onLinkMode(false)} />}

      {/* Collapsible Minimap */}
      <MiniMap
        cardItems={liveCardItems}
        elements={elements}
        view={view}
        size={size}
        phone={phone}
        onGo={(bx, by) => {
          const v = viewRef.current, s = sizeRef.current;
          updateView({ z: v.z, x: s.w / (2 * v.z) - bx, y: s.h / (2 * v.z) - by });
        }}
      />

      <div className="cb-overlay-slot"
           onPointerDown={(e) => e.stopPropagation()}
           onWheel={(e) => e.stopPropagation()}
           onDoubleClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
