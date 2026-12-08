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

// 問診のまとめだけの PDF。title：左上の小さな札（「問診のまとめ」）。meta：日付・患者などの小さな行。body：まとめの文
// 1枚に収まらないときは、字と余白を少し小さくして、もう一度ためす（85% まで）。それでも収まらなければ、もとの大きさで2枚以上にする
export function makePdf({ title, meta = [], body }) {
  const doc = parseSummary(body);
  return finish(fit(k => render({ chip: title, meta, big: doc.title, lines: doc.sub ? [doc.sub] : [], doc }, k), [1, 0.92, 0.85], 1));
}

// 1日分の施術の記録の PDF（GoodNotes の、その患者のノートに足していく用）。上に問診のまとめとメモ、下に使ったツボの表。
// big：大きく書く行（日付と何回目）。lines：その下の行（患者・担当者・症状）。summary：問診のまとめの文。memo：メモ。
// rows：使ったツボ（{ name, side, pio, symptom, aim, effect }。symptom は、症状を分けて記録しているときだけ）。legend：表の下の説明
// 1枚に収まるように 70% まで縮めてためし、だめなら 85% で2枚以上にする
export function makeDayPdf({ title, meta = [], big, lines = [], summary, memo, rows = [], legend = '' }) {
  const doc = parseSummary(summary);
  return finish(fit(k => render({ chip: title, meta, big, lines, doc, docHead: true, memo, table: { rows, legend } }, k), [1, 0.92, 0.85, 0.78, 0.7], 0.85));
}

// 倍率を順にためして、1枚に収まった最初のものを返す。どれも収まらなければ、fallback の倍率のもの
function fit(draw, scales, fallback) {
  for (const k of scales) { const p = draw(k); if (p.length === 1) return p; }
  return draw(fallback);
}
async function finish(pages) {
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

// 1つの PDF を描く。k：字と余白の倍率。
// 上から順に：札と小さな行 → 大きな行（big）と、その下の行（lines）→ 注意書き → 問診のまとめ（色分けした枠を2列）→ メモ → 使ったツボの表
function render({ chip, meta, big, lines, doc, docHead, memo, table }, k) {
  const S = n => Math.round(n * k);
  const PAD = S(22), CPAD = S(16), CGAP = S(10), GAP = S(20);     // 枠の内側の余白・カードの内側の余白・カードどうしのすきま・枠どうしのすきま
  const COL = (W - 2 * M - GAP) / 2;                               // 1列の幅
  const FULL = W - 2 * M;
  const bottom = H - M - S(40);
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
    for (const l of wrap(ctx, text, FULL)) { ctx.fillText(l, M, y); y += S(size * 1.5); }
    return y;
  };
  newPage();
  // 頭：札・日付と患者・大きな行・その下の行・注意書き
  let y = M;
  font(22, true);
  const chipW = ctx.measureText(chip).width + S(36);
  box(ctx, M, y, chipW, S(40), S(20), '#cfeaec');
  ctx.fillStyle = '#1f5f68'; ctx.fillText(chip, M + S(18), y + S(8));
  font(24, false); ctx.fillStyle = '#555';
  ctx.fillText(meta.join('　'), M + chipW + S(18), y + S(6));
  y += S(58);
  if (big) y = para(big, y, 44, true, '#111') + S(4);
  for (const l of lines) y = para(l, y, 26, true, '#444') + S(4);
  for (const n of doc.notes) y = para(n, y, 22, false, '#b3261e') + S(2);
  y += S(14);
  // 幅いっぱいの区切りの見出し（「問診のまとめ」「メモ」「使ったツボ」）。入らなければ次のページへ。need：見出しのあとに最低これだけは続けて置きたい高さ
  const section = (label, y, need) => {
    if (y + S(48) + need > bottom && y > M) { newPage(); y = M; }
    font(26, true); ctx.fillStyle = '#1f5f68'; ctx.fillText(label, M, y);
    ctx.fillStyle = '#cfeaec'; ctx.fillRect(M, y + S(38), FULL, S(3));
    return y + S(54);
  };
  const hasDoc = doc.panels.length > 0 || (docHead && (doc.title || doc.sub));
  if (docHead && hasDoc) {
    y = section('問診のまとめ', y, S(120));
    if (doc.title) y = para(doc.title, y, 30, true, '#111') + S(2);
    if (doc.sub) y = para(doc.sub, y, 23, false, '#444') + S(2);
    y += S(10);
  }
  cols = [y, y];

  // 枠の中身の高さを先に測る
  const TW = COL - 2 * PAD - 2 * CPAD;          // カードの中の、文の幅
  const LH1 = S(36), LH2 = S(34), HLH = S(40);  // 行の高さ：カードの見出し・カードの説明・枠の見出し
  const measure = it => {
    font(25, true); const lead = it.lead ? wrap(ctx, it.lead, TW) : [];
    font(23, false); const text = wrap(ctx, it.text, TW);
    return { lead, text, h: CPAD * 2 + lead.length * LH1 + text.length * LH2 };
  };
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
  y = Math.max(cols[0], cols[1]);

  // メモ：幅いっぱいに、行ごとに流す（長ければ次のページへ続く）
  if (memo && memo.trim()) {
    y = section('メモ', y + (y > M ? S(6) : 0), S(40));
    font(24, false);
    for (const raw of memo.trim().split(/\r?\n/)) {
      for (const l of raw.trim() ? wrap(ctx, raw.trimEnd(), FULL) : ['']) {
        if (y + S(38) > bottom) { newPage(); y = M; font(24, false); }
        ctx.fillStyle = '#222'; ctx.fillText(l, M, y); y += S(38);
      }
    }
    y += S(16);
  }

  // 使ったツボの表：番号・ツボ（側と「パ」）・（症状）・ねらい・効果。行が次のページにまたがるときは、見出しの行を書き直す
  if (table) {
    const rows = table.rows, withSym = rows.some(r => r.symptom);
    const cw = [S(60), S(300), withSym ? S(210) : 0, 0, S(110)];
    cw[3] = FULL - cw[0] - cw[1] - cw[2] - cw[4];
    const cx = [M]; for (let i = 0; i < 4; i++) cx.push(cx[i] + cw[i]);
    const TP = S(12), TLH = S(34), HEADH = S(46);
    const LINE = '#bdbdbd';
    const cells = rows.map(r => {
      font(25, true); const side = r.side ? ' ' + r.side : '';
      const name = wrap(ctx, r.name + side, cw[1] - 2 * TP - (r.pio ? S(40) : 0));
      font(23, false);
      const sym = withSym ? wrap(ctx, r.symptom || '', cw[2] - 2 * TP) : [];
      const aim = wrap(ctx, r.aim || '', cw[3] - 2 * TP);
      return { r, name, sym, aim, h: Math.max(name.length, sym.length, aim.length, 1) * TLH + 2 * TP };
    });
    const headRow = y0 => {
      ctx.fillStyle = '#f1efea'; ctx.fillRect(M, y0, FULL, HEADH);
      font(22, true); ctx.fillStyle = '#333'; ctx.textAlign = 'center';
      ['', 'ツボ', withSym ? '症状' : '', 'ねらい', '効果'].forEach((t, i) => { if (cw[i]) ctx.fillText(t, cx[i] + cw[i] / 2, y0 + S(10)); });
      ctx.textAlign = 'left';
      return y0 + HEADH;
    };
    const grid = (top, bot, ys) => {       // 外わくと、たて・よこの線
      ctx.strokeStyle = LINE; ctx.lineWidth = 2;
      ctx.strokeRect(M, top, FULL, bot - top);
      ctx.beginPath();
      for (let i = 1; i < 5; i++) if (cw[i]) { ctx.moveTo(cx[i], top); ctx.lineTo(cx[i], bot); }
      for (const yy of ys) { ctx.moveTo(M, yy); ctx.lineTo(M + FULL, yy); }
      ctx.stroke();
    };
    y = section('使ったツボ', y + (y > M ? S(6) : 0), HEADH + (cells[0] ? cells[0].h : S(60)));
    if (!cells.length) { font(24, false); ctx.fillStyle = '#666'; ctx.fillText('ツボの記録はありません。', M, y); y += S(40); }
    else {
      let top = y, ys = [];
      y = headRow(y); ys.push(y);
      cells.forEach((c, i) => {
        if (y + c.h > bottom) { ys.pop(); grid(top, y, ys); newPage(); y = M; top = y; ys = []; y = headRow(y); ys.push(y); }
        font(22, false); ctx.fillStyle = '#666'; ctx.textAlign = 'center';
        ctx.fillText(String(i + 1), cx[0] + cw[0] / 2, y + TP + S(3));
        ctx.textAlign = 'left';
        font(25, true); ctx.fillStyle = '#111';
        c.name.forEach((l, j) => ctx.fillText(l, cx[1] + TP, y + TP + j * TLH));
        if (c.r.pio) {           // 「パ」：パイオネックス（置き鍼）もした
          const lw = ctx.measureText(c.name[c.name.length - 1]).width;
          const bx = cx[1] + TP + lw + S(10), by = y + TP + (c.name.length - 1) * TLH + S(2);
          box(ctx, bx, by, S(32), S(30), S(7), '#c0563c');
          font(19, true); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText('パ', bx + S(16), by + S(4)); ctx.textAlign = 'left';
        }
        font(23, false); ctx.fillStyle = '#333';
        c.sym.forEach((l, j) => ctx.fillText(l, cx[2] + TP, y + TP + S(2) + j * TLH));
        c.aim.forEach((l, j) => ctx.fillText(l, cx[3] + TP, y + TP + S(2) + j * TLH));
        font(30, true); ctx.fillStyle = '#111'; ctx.textAlign = 'center';
        ctx.fillText(c.r.effect || '', cx[4] + cw[4] / 2, y + (c.h - S(38)) / 2);
        ctx.textAlign = 'left';
        y += c.h; ys.push(y);
      });
      ys.pop(); grid(top, y, ys);
      y += S(12);
    }
    if (table.legend) { font(19, false); ctx.fillStyle = '#666'; for (const l of wrap(ctx, table.legend, FULL)) { if (y + S(28) > bottom) break; ctx.fillText(l, M, y); y += S(28); } }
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
