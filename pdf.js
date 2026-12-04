// 問診のまとめを、A4 縦の PDF にする（外部の部品は使わない）。
// スタッフがひと目で読めるように、見出し（【…】）ごとに色分けした枠にし、箇条書きの1つずつを白いカードにして、2列に並べる。
// 1ページずつ <canvas> に描いて JPEG にし、その画像を貼った最小限の PDF を組み立てる。
const W = 1240, H = 1754, M = 64;                   // ページの大きさと余白（px。A4 を 150dpi ほどで描く）
const FONT = '-apple-system, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif';
const NO_HEAD = '、。，．,.）」』】〕！？!?ー・ぁぃぅぇぉっゃゅょァィゥェォッャュョ';     // 行の頭に来ないようにする文字
// 枠の色（地の色・見出しの印の色・カードの線の色）。見出しの言葉で決める
const TONES = {
  blue: ['#e2f3f5', '#2f8f9b', '#c5e3e7'],
  pink: ['#fdebe9', '#c0564a', '#f3cfca'],
  yellow: ['#f8f1d9', '#a17c1d', '#eadfb6'],
  green: ['#e6f4e4', '#4a8c47', '#cbe4c7'],
  gray: ['#efefee', '#666666', '#dcdcda'],
};
const toneOf = head => (/悪|要因|注意|気をつけ/.test(head) ? 'pink'
  : /予定|スケジュール|次回|通院|予約/.test(head) ? 'yellow'
  : /セルフケア|生活|自宅|楽に/.test(head) ? 'green'
  : /やること|アクション|たしかめ|確かめ|宿題|メモ/.test(head) ? 'gray'
  : 'blue');

// 1つの段落を、幅に合わせて行に分ける
function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const ch of [...text]) {
    if (line && ctx.measureText(line + ch).width > width && !NO_HEAD.includes(ch)) { lines.push(line); line = ''; }
    line += ch;
  }
  lines.push(line);
  return lines;
}
function box(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
}

// まとめの文を、題・ひとこと・注意書き・見出しごとの箇条に分ける。
// 「■ 」で始まる最初の行が題、その次の行がひとこと。「※」で始まる行（録音が止まっていた知らせ）は注意書き。
// 箇条が「短い見出し：説明」の形なら、見出し（lead）と説明に分ける
export function parseSummary(body) {
  const out = { title: '', sub: '', notes: [], panels: [] };
  let cur = null;
  const item = raw => {
    const t = raw.replace(/^[・\-－—]\s*/, '').trim();
    const m = t.match(/^([^：。、]{0,17}[^：。、0-9０-９])：\s*(.+)$/);      // 「10：00」のような時刻は、見出しにしない
    return m ? { lead: m[1].trim(), text: m[2] } : { text: t };
  };
  for (const raw of String(body || '').split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    if (!cur && /^※/.test(l)) { out.notes.push(l); continue; }
    const hm = l.match(/^【(.+?)】\s*(.*)$/);
    if (hm) { cur = { head: hm[1], items: [] }; out.panels.push(cur); if (hm[2]) cur.items.push(item(hm[2])); continue; }
    if (!cur) {
      if (/^■/.test(l) && !out.title) { out.title = l.replace(/^■\s*/, ''); continue; }
      if (out.title && !out.sub && !/^[・\-]/.test(l)) { out.sub = l; continue; }
      cur = { head: 'メモ', items: [] }; out.panels.push(cur);
    }
    cur.items.push(item(l));
  }
  out.panels = out.panels.filter(p => p.items.length);
  return out;
}

// title：左上の小さな札（「問診のまとめ」）。meta：日付・患者などの小さな行。body：まとめの文
// 1枚に収まらないときは、字と余白を少し小さくして、もう一度ためす（85% まで）。それでも収まらなければ、もとの大きさで2枚以上にする
export async function makePdf({ title, meta = [], body }) {
  const doc = parseSummary(body);
  let pages = [];
  for (const k of [1, 0.92, 0.85]) {
    const p = render(doc, title, meta, k);
    if (k === 1) pages = p;
    if (p.length === 1) { pages = p; break; }
  }
  pages.forEach((c, i) => {      // ページの番号（1枚だけのときは書かない）
    if (pages.length < 2) return;
    const x = c.getContext('2d');
    x.font = `22px ${FONT}`; x.fillStyle = '#666'; x.textAlign = 'center'; x.textBaseline = 'top';
    x.fillText(`${i + 1} / ${pages.length}`, W / 2, H - M - 20);
  });
  const jpegs = [];
  for (const c of pages) {
    const b = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.9));
    jpegs.push(new Uint8Array(await b.arrayBuffer()));
  }
  return { blob: buildPdf(jpegs), pages: pages.length, canvases: pages };
}

// k：字と余白の倍率
function render(doc, title, meta, k) {
  const S = n => Math.round(n * k);
  const PAD = S(22), CPAD = S(16), CGAP = S(10), GAP = S(20);     // 枠の内側の余白・カードの内側の余白・カードどうしのすきま・枠どうしのすきま
  const COL = (W - 2 * M - GAP) / 2;                               // 1列の幅
  const pages = [];
  let ctx, cols;
  const font = (size, bold) => { ctx.font = `${bold ? '600 ' : ''}${S(size)}px ${FONT}`; };
  const newPage = () => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    pages.push(c); cols = [M, M];
  };
  // 幅いっぱいの文を書いて、次の y を返す
  const para = (text, y, size, bold, color) => {
    font(size, bold); ctx.fillStyle = color;
    for (const l of wrap(ctx, text, W - 2 * M)) { ctx.fillText(l, M, y); y += S(size * 1.5); }
    return y;
  };
  newPage();
  // 頭：札・日付と患者・題・ひとこと・注意書き
  let y = M;
  font(22, true);
  const chipW = ctx.measureText(title).width + S(36);
  box(ctx, M, y, chipW, S(40), S(20), '#cfeaec');
  ctx.fillStyle = '#1f5f68'; ctx.fillText(title, M + S(18), y + S(8));
  font(24, false); ctx.fillStyle = '#555';
  ctx.fillText(meta.join('　'), M + chipW + S(18), y + S(6));
  y += S(58);
  if (doc.title) y = para(doc.title, y, 44, true, '#111') + S(4);
  if (doc.sub) y = para(doc.sub, y, 26, true, '#444') + S(4);
  for (const n of doc.notes) y = para(n, y, 22, false, '#b3261e') + S(2);
  y += S(14);
  cols = [y, y];

  // 枠の中身の高さを先に測る
  const TW = COL - 2 * PAD - 2 * CPAD;          // カードの中の、文の幅
  const LH1 = S(36), LH2 = S(34), HLH = S(40);  // 行の高さ：カードの見出し・カードの説明・枠の見出し
  const measure = it => {
    font(25, true); const lead = it.lead ? wrap(ctx, it.lead, TW) : [];
    font(23, false); const text = wrap(ctx, it.text, TW);
    return { lead, text, h: CPAD * 2 + lead.length * LH1 + text.length * LH2 };
  };
  const bottom = H - M - S(40);
  const queue = doc.panels.map(p => {
    font(28, true);
    return { head: wrap(ctx, p.head, COL - 2 * PAD - S(28)), tone: toneOf(p.head), quote: /言葉/.test(p.head), items: p.items.map(measure) };
  });
  while (queue.length) {
    const p = queue.shift();
    const headH = p.head.length * HLH + S(6);
    // 短いほうの列に置く。見出しと最初の1つも入らないときは、もう一方の列、それもだめなら次のページへ
    const need = PAD + headH + p.items[0].h + PAD;
    let c = cols[0] <= cols[1] ? 0 : 1;
    if (cols[c] + need > bottom && cols[c] > M) {
      c = 1 - c;
      if (cols[c] + need > bottom && cols[c] > M) { newPage(); c = 0; }
    }
    // 入るところまで入れ、残りは「つづき」の枠にして次へ回す
    let n = 0, hSum = PAD + headH;
    while (n < p.items.length && (n === 0 || cols[c] + hSum + p.items[n].h + PAD <= bottom)) { hSum += p.items[n].h + CGAP; n++; }
    const mine = p.items.slice(0, n), rest = p.items.slice(n);
    if (rest.length) queue.unshift({ ...p, head: p.cont ? p.head : [...p.head.slice(0, -1), p.head[p.head.length - 1] + '（つづき）'], cont: true, items: rest });
    const x = M + c * (COL + GAP), y0 = cols[c], h = hSum - CGAP + PAD;
    const [bg, mark, line] = TONES[p.tone];
    box(ctx, x, y0, COL, h, S(18), bg);
    ctx.fillStyle = mark; ctx.beginPath(); ctx.arc(x + PAD + S(9), y0 + PAD + S(17), S(9), 0, Math.PI * 2); ctx.fill();
    font(28, true); ctx.fillStyle = '#111';
    p.head.forEach((l, i) => ctx.fillText(l, x + PAD + S(28), y0 + PAD + i * HLH));
    let cy = y0 + PAD + headH;
    for (const it of mine) {
      const cx = x + PAD, cw = COL - 2 * PAD;
      if (p.quote) { ctx.fillStyle = mark; ctx.fillRect(cx, cy + S(4), S(5), it.h - S(8)); }       // 患者さんの言葉は、左に線を引くだけ
      else box(ctx, cx, cy, cw, it.h, S(10), '#fff', line);
      let ty = cy + CPAD;
      font(25, true); ctx.fillStyle = '#111';
      for (const l of it.lead) { ctx.fillText(l, cx + CPAD, ty); ty += LH1; }
      font(23, false); ctx.fillStyle = it.lead.length ? '#444' : '#222';
      for (const l of it.text) { ctx.fillText(l, cx + CPAD, ty + S(3)); ty += LH2; }
      cy += it.h + CGAP;
    }
    cols[c] = y0 + h + GAP;
  }
  return pages;
}

// JPEG を1ページに1枚ずつ貼った PDF を組み立てる
function buildPdf(jpegs) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let size = 0;
  const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (n, body) => { offsets[n] = size; add(`${n} 0 obj\n`); for (const b of [].concat(body)) add(b); add('\nendobj\n'); };
  const pw = 595.28, ph = 841.89;            // A4（pt）
  const n = jpegs.length, kids = jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
  jpegs.forEach((j, i) => {
    const p = 3 + i * 3;
    const draw = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${p + 1} 0 R >> >> /Contents ${p + 2} 0 R >>`);
    obj(p + 1, [`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.length} >>\nstream\n`, j, '\nendstream']);
    obj(p + 2, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  });
  const count = 3 + n * 3, xref = size;
  add(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) add(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  add(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
