// 手書きメモ（来院ごと）：線の保存の形、線を canvas に描くこと、書く画面と見るだけの画面。
// 1ページ＝1件（種類 sketches）。{ id, visitId, patientId, n: 来院の中のページの順, strokes: [{ c: 色, w: 太さ, p: 点 }], updated }
// ページは、画面の大きさによらない決まった大きさ（1000×1414。A4 縦）の目盛りで持つ。どの端末でも同じに見える。
// 線の点は、整数の目盛りで、前の点からの差を「,」でつないだ1本の文字列にする（例："120,300,2,1,3,0"）。
export const PW = 1000, PH = 1414;
const LIMIT = 600 * 1024;          // 1ページの大きさの上限（文字数）。Firestore の1件 1MB より十分小さくしておく
const MIN_D2 = 1.5 * 1.5;          // これより近い点は取らない（目盛りで 1.5）
const ERASE_R = 14;                // 消しゴムの半径（目盛り）
export const COLORS = [['#2b2522', '黒'], ['#c0392b', '赤'], ['#1f5fbf', '青']];
const WIDTHS = { thin: 3, thick: 8 };      // 線の太さ（目盛り）。ペンの筆圧で少し変わる

/* ---------- 線の形 ---------- */
// 点の列（[x0, y0, x1, y1, …] 整数）を、差の文字列にする
export function encodePts(pts) {
  const out = [];
  let px = 0, py = 0;
  for (let i = 0; i < pts.length; i += 2) { out.push(pts[i] - px, pts[i + 1] - py); px = pts[i]; py = pts[i + 1]; }
  return out.join(',');
}
export function decodePts(s) {
  const a = s ? String(s).split(',') : [];
  const out = new Array(a.length - (a.length % 2));
  let x = 0, y = 0;
  for (let i = 0; i + 1 < a.length; i += 2) { x += Number(a[i]) || 0; y += Number(a[i + 1]) || 0; out[i] = x; out[i + 1] = y; }
  return out;
}
// 線ごとに、点の列と囲む四角を覚えておく（線は作ったあと変えないので、線のオブジェクトで引ける）
const cache = new WeakMap();
function ptsOf(s) {
  let c = cache.get(s);
  if (!c) {
    const pts = decodePts(s.p);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
    c = { pts, box: [x0, y0, x1, y1] };
    cache.set(s, c);
  }
  return c;
}
const strokesOf = page => (Array.isArray(page && page.strokes) ? page.strokes : []);
export const hasInk = page => strokesOf(page).length > 0;
// 保存したときの大きさの見積もり（JSON の文字数とほぼ同じ）
const bytesOf = page => strokesOf(page).reduce((n, s) => n + String(s.p || '').length + 40, 200);

/* ---------- 描く ---------- */
// ctx は、ページの目盛りで描けるように変換してあること
function drawStroke(ctx, s, pts) {
  pts = pts || ptsOf(s).pts;
  const n = pts.length / 2;
  if (!n) return;
  ctx.strokeStyle = ctx.fillStyle = s.c || COLORS[0][0];
  ctx.lineWidth = s.w || WIDTHS.thin;
  if (n === 1) { ctx.beginPath(); ctx.arc(pts[0], pts[1], ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); return; }
  // 点と点のあいだの中点を通る、なめらかな曲線にする
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  ctx.lineTo((pts[0] + pts[2]) / 2, (pts[1] + pts[3]) / 2);
  for (let i = 1; i < n - 1; i++) {
    const x = pts[i * 2], y = pts[i * 2 + 1];
    ctx.quadraticCurveTo(x, y, (x + pts[i * 2 + 2]) / 2, (y + pts[i * 2 + 3]) / 2);
  }
  ctx.lineTo(pts[n * 2 - 2], pts[n * 2 - 1]);
  ctx.stroke();
}
function prep(ctx) { ctx.lineCap = 'round'; ctx.lineJoin = 'round'; }
// ページを canvas いっぱい（縦横の比はそのまま、まん中）に描く。canvas の大きさは、呼ぶ側で決めておく
export function paint(canvas, page, extra) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const k = Math.min(canvas.width / PW, canvas.height / PH);
  ctx.setTransform(k, 0, 0, k, (canvas.width - PW * k) / 2, (canvas.height - PH * k) / 2);
  prep(ctx);
  for (const s of strokesOf(page)) drawStroke(ctx, s);
  if (extra) drawStroke(ctx, extra, extra.pts);
  return ctx;
}
// PDF 用：決まった大きさの canvas に1ページを描く
export function pageCanvas(page, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c, page);
  return c;
}
// 小さな見本（幅 w px）。同じ中身なら、前に描いたものを使い回す
const thumbs = new Map();
export function thumb(page, w) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const key = `${page.id}:${page.updated || 0}:${strokesOf(page).length}:${w}:${dpr}`;
  let c = thumbs.get(key);
  if (!c) {
    c = document.createElement('canvas');
    const hh = Math.round(w * PH / PW);
    c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr);
    c.style.width = w + 'px'; c.style.height = hh + 'px';
    paint(c, page);
    thumbs.set(key, c);
    if (thumbs.size > 120) thumbs.delete(thumbs.keys().next().value);
  }
  return c;
}

/* ---------- 画面の部品 ---------- */
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return e;
}
const svg = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = d; return s; };
const ICON = {
  eraser: '<path d="M4 16l9-9 6 6-6 6H8z"/><path d="M9 11l6 6M8 19h12"/>',
  undo: '<path d="M9 7L5 11l4 4"/><path d="M5 11h9a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="M15 7l4 4-4 4"/><path d="M19 11h-9a5 5 0 0 0 0 10h3"/>',
  add: '<path d="M6 3h8l4 4v14H6z"/><path d="M12 10v7M8.5 13.5h7"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
};
const btn = (props, ...kids) => el('button', { type: 'button', class: 'btn', ...props }, ...kids);

// 重ねて出す、全画面の画面の骨組み（書く画面と見るだけの画面で同じ）
function frame(bar, onClosed) {
  const cv = el('canvas', { class: 'tg-paper' });
  const stage = el('div', { class: 'tg-stage' }, cv);
  const msg = el('div', { class: 'tg-msg', role: 'status', hidden: true });
  const dlg = el('dialog', { class: 'tegaki' }, bar, stage, msg);
  let draw = () => {}, msgTimer;
  const layout = () => {
    const cs = getComputedStyle(stage);
    const aw = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const ah = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const k = Math.max(0.05, Math.min(aw / PW, ah / PH));
    const w = Math.max(1, Math.floor(PW * k)), hh = Math.max(1, Math.floor(PH * k));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.style.width = w + 'px'; cv.style.height = hh + 'px';
    cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr);
    draw();
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => layout()) : null;
  if (ro) ro.observe(stage); else window.addEventListener('resize', layout);
  dlg.addEventListener('close', async () => {
    if (ro) ro.disconnect(); else window.removeEventListener('resize', layout);
    clearTimeout(msgTimer);
    try { await onClosed(); } finally { dlg.remove(); cv.width = cv.height = 0; }      // canvas を手放す（iPad の Safari は、canvas に使える量が少ない）
  });
  // 書いているあいだ、ページが動いたり、文字が選ばれたり、虫めがねが出たりしないようにする
  for (const ev of ['touchstart', 'touchmove']) cv.addEventListener(ev, e => e.preventDefault(), { passive: false });
  for (const ev of ['selectstart', 'contextmenu', 'dblclick']) dlg.addEventListener(ev, e => { if (e.target === cv) e.preventDefault(); });
  document.body.append(dlg);
  dlg.showModal();
  return {
    dlg, cv,
    setDraw(fn) { draw = fn; layout(); },
    say(t) { msg.textContent = t; msg.hidden = false; clearTimeout(msgTimer); msgTimer = setTimeout(() => { msg.hidden = true; }, 3200); },
  };
}

/* ---------- 書く画面 ---------- */
// o = {
//   pages: この来院のページ（n の順）, start: 開くページの番号（省くと最後のページ）,
//   make(n): 新しいページ（まだ保存しない）, put(page): 保存, remove(page): 消す,
//   meta: { get(k), set(k, v) }（端末ごとの設定）, confirm(文, OK の文字, 危ないか): Promise<bool>, onClose()
// }
// 線を書き終えるたびに 0.8 秒待って保存し、ページを替えるときと閉じるときは、すぐ保存する。
// 開いているあいだは、ほかの端末からの変化で、書いているページを置きかえない（あとに保存したほうが残る）。
let penColor = COLORS[0][0], penWidth = 'thin';      // 次に開いたときも同じペンにする（ページを開き直すまで）
export function openEditor(o) {
  const pages = o.pages.slice();
  const stored = new Set(pages.map(p => p.id));           // 保存先にあるページ
  const nextN = () => pages.reduce((m, p) => Math.max(m, p.n || 0), 0) + 1;
  if (!pages.length) pages.push(o.make(1));
  let at = o.start == null ? pages.length - 1 : Math.max(0, Math.min(pages.length - 1, o.start));
  let tool = 'pen';
  let penSeen = !!o.meta.get('tegakiPen');
  const fingerPref = () => { const v = o.meta.get('tegakiFinger'); return typeof v === 'boolean' ? v : !penSeen; };     // 決めていなければ、ペンを見るまでは指で書ける
  let finger = fingerPref();
  const hist = new Map();                                  // ページの id → { undo: [], redo: [] }（この画面を開いているあいだだけ）
  const histOf = p => { if (!hist.has(p.id)) hist.set(p.id, { undo: [], redo: [] }); return hist.get(p.id); };
  const dirty = new Set();
  let saveTimer = null;
  const page = () => pages[at];

  // 保存：線のあるページは保存し、線がなくなったページは消す
  let saving = Promise.resolve();
  const flush = () => {
    clearTimeout(saveTimer); saveTimer = null;
    const todo = [...dirty]; dirty.clear();
    saving = saving.then(async () => {
      for (const p of todo) {
        if (hasInk(p)) { stored.add(p.id); await o.put(p); }
        else if (stored.has(p.id)) { stored.delete(p.id); await o.remove(p); }
      }
    }).catch(e => console.error(e));
    return saving;
  };
  const touched = p => { dirty.add(p); clearTimeout(saveTimer); saveTimer = setTimeout(flush, 800); };

  /* 道具のボタン */
  const colorBtns = COLORS.map(([c, label]) => btn({ 'aria-label': label, title: label, onclick: () => { penColor = c; tool = 'pen'; sync(); } }, el('span', { class: 'tg-sw', style: `background:${c}` })));
  const widthBtn = btn({ title: '押すと、線の太さが変わります', onclick: () => { penWidth = penWidth === 'thin' ? 'thick' : 'thin'; tool = 'pen'; sync(); } });
  const eraserBtn = btn({ 'aria-label': '消しゴム', title: '消しゴム（さわった線を1本ずつ消します）', onclick: () => { tool = tool === 'eraser' ? 'pen' : 'eraser'; sync(); } }, svg(ICON.eraser));
  const undoBtn = btn({ 'aria-label': '元に戻す', title: '元に戻す', onclick: () => step('undo') }, svg(ICON.undo));
  const redoBtn = btn({ 'aria-label': 'やり直す', title: 'やり直す', onclick: () => step('redo') }, svg(ICON.redo));
  const prevBtn = btn({ 'aria-label': '前のページ', class: 'btn tg-arrow', onclick: () => goPage(at - 1) }, '‹');
  const ind = el('span', { class: 'tg-ind', 'aria-live': 'polite' });
  const nextBtn = btn({ 'aria-label': '次のページ', class: 'btn tg-arrow', onclick: () => goPage(at + 1) }, '›');
  const addBtn = btn({ 'aria-label': 'ページを足す', title: 'ページを足す', onclick: () => {
    const last = pages[pages.length - 1];
    if (!hasInk(last)) { goPage(pages.length - 1); return; }      // 最後のページが白紙なら、そこへ
    pages.push(o.make(nextN())); goPage(pages.length - 1);
  } }, svg(ICON.add));
  const delBtn = btn({ 'aria-label': 'このページを消す', title: 'このページを消す', class: 'btn danger', onclick: async () => {
    const p = page();
    if (hasInk(p) && !await o.confirm(`この手書きメモ（${at + 1}ページ目）を消します。元に戻せません。`, '消す', true)) return;
    dirty.delete(p); hist.delete(p.id);
    p.strokes = [];
    if (stored.has(p.id)) { dirty.add(p); flush(); }
    pages.splice(pages.indexOf(p), 1);
    if (!pages.length) pages.push(o.make(nextN()));
    at = Math.min(at, pages.length - 1);
    sync(); redraw();
  } }, svg(ICON.trash));
  const fingerBtn = btn({ 'aria-label': '指で書く', title: '指で書く（切ると、ペンだけで書けます）', onclick: () => { finger = !finger; o.meta.set('tegakiFinger', finger); sync(); } }, '指');
  const doneBtn = btn({ class: 'btn primary', onclick: () => f.dlg.close() }, '完了');
  const bar = el('div', { class: 'tg-bar' },
    el('div', { class: 'tg-group', role: 'group', 'aria-label': 'ペン' }, colorBtns, widthBtn, eraserBtn, undoBtn, redoBtn),
    el('div', { class: 'tg-group', role: 'group', 'aria-label': 'ページ' }, prevBtn, ind, nextBtn, addBtn, delBtn, fingerBtn, doneBtn));

  function sync() {
    COLORS.forEach(([c], i) => colorBtns[i].setAttribute('aria-pressed', String(tool === 'pen' && penColor === c)));
    widthBtn.textContent = penWidth === 'thin' ? '細い' : '太い';
    widthBtn.setAttribute('aria-label', `線の太さ：${widthBtn.textContent}`);
    eraserBtn.setAttribute('aria-pressed', String(tool === 'eraser'));
    const hs = histOf(page());
    undoBtn.disabled = !hs.undo.length; redoBtn.disabled = !hs.redo.length;
    prevBtn.disabled = at <= 0; nextBtn.disabled = at >= pages.length - 1;
    ind.textContent = `${at + 1} / ${pages.length}`;
    fingerBtn.setAttribute('aria-pressed', String(finger));
    f.cv.style.cursor = tool === 'eraser' ? 'cell' : 'crosshair';
  }
  function goPage(i) {
    if (i < 0 || i >= pages.length || i === at) { sync(); return; }
    if (cur) cur = null;
    flush();
    // 白紙のまま離れるページ（保存していない）は、残さない
    const p = page();
    if (!hasInk(p) && !stored.has(p.id) && pages.length > 1) { pages.splice(at, 1); if (i > at) i--; }
    at = i; sync(); redraw();
  }
  function step(kind) {
    const p = page(), hs = histOf(p), op = hs[kind].pop();
    if (!op) return;
    const s = p.strokes;
    if (op.t === 'add') { if (kind === 'undo') s.splice(s.indexOf(op.s), 1); else s.splice(Math.min(op.i, s.length), 0, op.s); }
    else if (kind === 'undo') for (const it of op.items.slice().reverse()) s.splice(Math.min(it.i, s.length), 0, it.s);
    else for (const it of op.items) { const j = s.indexOf(it.s); if (j >= 0) s.splice(j, 1); }
    hs[kind === 'undo' ? 'redo' : 'undo'].push(op);
    touched(p); sync(); redraw();
  }

  /* 描く */
  const f = frame(bar, async () => {
    cur = null;
    await flush();
    o.onClose();
  });
  let cur = null, rect = null;           // cur：書いている（消している）途中の線
  const ctxOf = () => {
    const ctx = f.cv.getContext('2d'), k = f.cv.width / PW;
    ctx.setTransform(k, 0, 0, k, 0, 0); prep(ctx);
    return ctx;
  };
  function redraw() { paint(f.cv, page(), cur && !cur.erase && cur.pts.length ? { c: cur.color, w: cur.w, pts: cur.pts } : null); }
  const toPage = e => [Math.round(Math.max(0, Math.min(PW, (e.clientX - rect.left) / rect.width * PW))), Math.round(Math.max(0, Math.min(PH, (e.clientY - rect.top) / rect.height * PH)))];
  const pressOf = e => (e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5);
  const widthOf = c => Math.round(WIDTHS[c.width] * (0.55 + 0.9 * (c.ps / c.np)) * 10) / 10;      // 筆圧の平均で、線ごとに1つの太さ（筆圧 0.5 で、ちょうど決めた太さ）
  // 書いている線に1点足し、その分だけを描く（全体は描き直さない）
  function addPoint(e) {
    const [x, y] = toPage(e), pts = cur.pts, n = pts.length;
    if (n) { const dx = x - pts[n - 2], dy = y - pts[n - 1]; if (dx * dx + dy * dy < MIN_D2) return; }
    pts.push(x, y); cur.ps += pressOf(e); cur.np++;
    cur.w = widthOf(cur);
    const m = pts.length / 2, ctx = ctxOf();
    ctx.strokeStyle = ctx.fillStyle = cur.color; ctx.lineWidth = cur.w;
    ctx.beginPath();
    if (m === 1) { ctx.arc(x, y, cur.w / 2, 0, Math.PI * 2); ctx.fill(); return; }
    if (m === 2) { ctx.moveTo(pts[0], pts[1]); ctx.lineTo((pts[0] + x) / 2, (pts[1] + y) / 2); }
    else {
      const ax = pts[n - 4], ay = pts[n - 3], bx = pts[n - 2], by = pts[n - 1];
      ctx.moveTo((ax + bx) / 2, (ay + by) / 2); ctx.quadraticCurveTo(bx, by, (bx + x) / 2, (by + y) / 2);
    }
    ctx.stroke();
  }
  // 消しゴム：点のまわりにさわった線を、まるごと消す
  function eraseAt(e) {
    const [x, y] = toPage(e), p = page(), list = p.strokes;
    const from = cur.last || [x, y];
    cur.last = [x, y];
    const len = Math.hypot(x - from[0], y - from[1]), steps = Math.max(1, Math.ceil(len / 4));
    let hit = false;
    for (let k = 0; k <= steps; k++) {
      const px = from[0] + (x - from[0]) * k / steps, py = from[1] + (y - from[1]) * k / steps;
      for (let i = list.length - 1; i >= 0; i--) {
        const s = list[i], { pts, box } = ptsOf(s), r = ERASE_R + (s.w || 3) / 2;
        if (px < box[0] - r || px > box[2] + r || py < box[1] - r || py > box[3] + r) continue;
        if (touches(pts, px, py, r)) { cur.removed.push({ s, i }); list.splice(i, 1); hit = true; }
      }
    }
    if (hit) redraw();
  }
  function touches(pts, px, py, r) {
    const r2 = r * r;
    if (pts.length === 2) return (pts[0] - px) ** 2 + (pts[1] - py) ** 2 <= r2;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
      if ((ax + t * dx - px) ** 2 + (ay + t * dy - py) ** 2 <= r2) return true;
    }
    return false;
  }
  function finish() {
    const c = cur; cur = null;
    if (!c) return;
    const p = page(), hs = histOf(p);
    if (c.erase) {
      if (c.removed.length) { hs.undo.push({ t: 'erase', items: c.removed }); hs.redo = []; touched(p); }
    } else if (c.pts.length) {
      const s = { c: c.color, w: widthOf(c), p: encodePts(c.pts) };
      if (bytesOf(p) + s.p.length + 40 > LIMIT) { f.say('このページはいっぱいです。「ページを足す」で新しいページに書いてください。'); }
      else { p.strokes = strokesOf(p); p.strokes.push(s); hs.undo.push({ t: 'add', s, i: p.strokes.length - 1 }); hs.redo = []; touched(p); }
    }
    sync(); redraw();
  }
  const abort = () => { cur = null; redraw(); };
  const cv = f.cv;
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (e.pointerType === 'pen' && !penSeen) {
      penSeen = true; o.meta.set('tegakiPen', true);
      if (typeof o.meta.get('tegakiFinger') !== 'boolean') finger = false;      // ペンを使う端末では、指（手のひら）では書かないのがはじめの設定
      sync();
    }
    if (cur) {
      if (cur.id === e.pointerId) return;
      if (e.pointerType === 'pen' && cur.type === 'touch') abort();               // 先に手のひらが触れていた：そちらは捨てて、ペンで書く
      else { if (e.pointerType === 'touch' && cur.type === 'touch') abort(); return; }      // ペンで書いている途中の指（手のひら）・2本目の指は使わない
    }
    if (e.pointerType === 'touch' && !finger) { if (!penSeen) f.say('指で書くときは、上の「指」を押してください。'); return; }
    const p = page();
    if (tool === 'pen' && bytesOf(p) > LIMIT - 2000) { f.say('このページはいっぱいです。「ページを足す」で新しいページに書いてください。'); return; }
    rect = cv.getBoundingClientRect();
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    cur = tool === 'eraser' ? { id: e.pointerId, type: e.pointerType, erase: true, removed: [] }
      : { id: e.pointerId, type: e.pointerType, color: penColor, width: penWidth, pts: [], ps: 0, np: 0, w: WIDTHS[penWidth] };
    if (cur.erase) eraseAt(e); else addPoint(e);
  });
  cv.addEventListener('pointermove', e => {
    if (!cur || e.pointerId !== cur.id) return;
    e.preventDefault();
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const ev of evs.length ? evs : [e]) { if (cur.erase) eraseAt(ev); else addPoint(ev); }
  });
  cv.addEventListener('pointerup', e => { if (cur && e.pointerId === cur.id) finish(); });
  // 指の線が途中で取り上げられた（ほかの操作になった）ときは捨てる。ペンとマウスは、そこまでを残す
  cv.addEventListener('pointercancel', e => { if (cur && e.pointerId === cur.id) { if (cur.type === 'touch' && !cur.erase) abort(); else finish(); } });
  cv.addEventListener('lostpointercapture', e => { if (cur && e.pointerId === cur.id) finish(); });

  sync();
  f.setDraw(redraw);
  return f.dlg;
}

/* ---------- 見るだけの画面 ---------- */
// pages：見せるページ（n の順）、start：はじめに出すページ、title：上に出す文字
export function openViewer({ pages, start = 0, title = '' }) {
  let at = Math.max(0, Math.min(pages.length - 1, start));
  const prevBtn = btn({ 'aria-label': '前のページ', class: 'btn tg-arrow', onclick: () => { at = Math.max(0, at - 1); sync(); } }, '‹');
  const ind = el('span', { class: 'tg-ind', 'aria-live': 'polite' });
  const nextBtn = btn({ 'aria-label': '次のページ', class: 'btn tg-arrow', onclick: () => { at = Math.min(pages.length - 1, at + 1); sync(); } }, '›');
  const bar = el('div', { class: 'tg-bar' },
    el('div', { class: 'tg-group tg-title' }, el('b', null, title)),
    el('div', { class: 'tg-group' }, prevBtn, ind, nextBtn, btn({ class: 'btn primary', onclick: () => f.dlg.close() }, '閉じる')));
  const f = frame(bar, () => {});
  const sync = () => {
    prevBtn.disabled = at <= 0; nextBtn.disabled = at >= pages.length - 1;
    ind.textContent = `${at + 1} / ${pages.length}`;
    paint(f.cv, pages[at]);
  };
  f.cv.style.cursor = 'default';
  f.setDraw(sync);
  return f.dlg;
}
