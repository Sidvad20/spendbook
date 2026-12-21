/* Spendbook logic: reading statements, checking them and sorting transactions.
   No DOM here, so the same file runs in the browser (window.SB) and in Node tests. */
(function (root) {
'use strict';

const CATS = ['Food & dining', 'Groceries', 'Fuel', 'Tolls & FASTag', 'Transport', 'Shopping', 'Bills & utilities',
  'Rent', 'EMI & loans', 'Health', 'Entertainment', 'Travel', 'Education', 'Personal care', 'Investments', 'Cash',
  'Fees & charges', 'Other', 'Transfers', 'Income'];
// Money moving between your own accounts, money coming in, and money set aside are not spending.
const NOT_SPEND = new Set(['Transfers', 'Income', 'Investments']);

/* ---------- dates and amounts ---------- */
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = n => String(n).padStart(2, '0');
function ymd(y, m, d) {
  if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 ? y + '-' + pad(m) + '-' + pad(d) : null;
}
const yr = y => (y < 100 ? 2000 + y : y);
const mon = w => MON[String(w).slice(0, 3).toLowerCase()] || 0;
// Indian statements write day before month, so 05/01/2026 is 5 January.
function parseDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000) { const t = new Date(Math.round((v - 25569) * 864e5)); return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
    return null;
  }
  if (v instanceof Date) return isNaN(v) ? null : ymd(v.getFullYear(), v.getMonth() + 1, v.getDate());
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?!\d)/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4}|\d{2})(?!\d)/);
  if (m) return ymd(yr(+m[3]), +m[2], +m[1]);
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[-\/. ]?([A-Za-z]{3,9})[-\/.,' ]*(\d{4}|\d{2})(?!\d)/);
  if (m && mon(m[2])) return ymd(yr(+m[3]), mon(m[2]), +m[1]);
  m = s.match(/^([A-Za-z]{3,9})[ .-]?(\d{1,2}),? *(\d{4})(?!\d)/);
  if (m && mon(m[1])) return ymd(+m[3], mon(m[1]), +m[2]);
  return null;
}
// "1,23,456.78", "₹ 500", "250.00 Cr", "(120.00)", "-75" -> {n, suffix:'cr'|'dr'|'', minus}
function parseAmount(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? { n: Math.abs(v), suffix: '', minus: v < 0 } : null;
  let s = String(v).trim().replace(/ /g, ' ');
  if (!s) return null;
  let suffix = '', minus = false, m;
  if ((m = s.match(/^(.*\d)\s*\(?(cr|dr)\)?\.?$/i))) { suffix = m[2].toLowerCase(); s = m[1]; }
  s = s.replace(/^(rs\.?|inr|₹)\s*/i, '').trim();
  if (/^\(.*\)$/.test(s)) { minus = true; s = s.slice(1, -1); }
  if (/^-/.test(s)) { minus = true; s = s.slice(1); } else if (/-$/.test(s)) { minus = true; s = s.slice(0, -1); } else if (/^\+/.test(s)) s = s.slice(1);
  s = s.replace(/^(rs\.?|inr|₹)\s*/i, '').replace(/[,\s]/g, '');
  if (/^\.\d{1,2}$/.test(s)) s = "0" + s; // ".35" is 35 paise
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return { n: parseFloat(s), suffix, minus };
}
const r2 = x => Math.round(x * 100) / 100;

/* ---------- column headings ---------- */
const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[()\[\]₹:*]/g, ' ').replace(/\binr\b|\brs\.?/g, ' ').replace(/\s+/g, ' ').trim();
function roleOf(h) {
  const s = norm(h);
  if (!s || s.length > 40) return null;
  if (/balance|\bbal\b/.test(s)) return 'balance';
  if (/^(dr ?\/ ?cr|cr ?\/ ?dr|debit ?\/ ?credit|credit ?\/ ?debit|type|txn type|transaction type|d ?\/ ?c|c ?\/ ?d)$/.test(s)) return 'drcr';
  if (/withdraw|debit|^dr\.?( amount| amt\.?)?$|paid out|money out/.test(s)) return 'debit';
  if (/deposit|credit|^cr\.?( amount| amt\.?)?$|paid in|money in/.test(s)) return 'credit';
  if (/value ?(date|dt)/.test(s)) return 'vdate';
  if (/(^|\s)(date|dt\.?)$|^date\b|^(txn|tran|trans|transaction|posting|post|book|booking)\.? ?(date|dt)/.test(s)) return 'date';
  if (/narration|description|particulars|details|remarks|merchant|transaction$|^transactions?$/.test(s)) return 'desc';
  if (/^(transaction |txn )?(amount|amt)\b|^amount/.test(s)) return 'amount';
  if (/ref|chq|cheque|utr|instrument/.test(s)) return 'ref';
  return null;
}
const ROLES = ['date', 'desc', 'debit', 'credit', 'amount', 'drcr', 'balance', 'ref'];
function mapHeader(cells) {
  const map = {}; ROLES.forEach(r => (map[r] = -1));
  let vdate = -1;
  cells.forEach((c, i) => {
    const r = roleOf(c);
    if (r === 'vdate') { if (vdate < 0) vdate = i; return; }
    if (r && map[r] < 0) map[r] = i;
  });
  if (map.date < 0) map.date = vdate;
  return map;
}
function headerScore(cells) {
  const m = mapHeader(cells);
  if (m.date < 0 || (m.debit < 0 && m.credit < 0 && m.amount < 0)) return 0;
  return ROLES.filter(r => m[r] >= 0).length;
}
// The heading row is the one that names a date column and an amount column; statements often put account details above it.
function findHeader(rows, limit) {
  let best = -1, score = 2;
  for (let i = 0; i < Math.min(rows.length, limit || 80); i++) {
    const s = headerScore(rows[i] || []);
    if (s > score) { score = s; best = i; }
  }
  return best;
}
const sigOf = cells => cells.map(norm).filter(Boolean).join('|');

/* ---------- rows to transactions ---------- */
const cellAt = (r, i) => (i >= 0 && r ? r[i] : '');
const text = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
const SKIP_ROW = /^(opening|closing) balance|^balance (b\/f|c\/f|brought|carried)|^b\/f$|^c\/f$|^total\b/i;
/* mode for a single amount column: 'signed' (minus = money out), 'card' (Cr = money in, minus = money in),
   'auto' (read the direction from the running balance) */
function direction(a, ind, mode) {
  const i = String(ind || '').trim().toLowerCase();
  if (/^(cr|c|credit|deposit)\b/.test(i)) return 'in';
  if (/^(dr|d|debit|withdraw)/.test(i)) return 'out';
  if (a.suffix === 'cr') return 'in';
  if (a.suffix === 'dr') return 'out';
  if (mode === 'card') return a.minus ? 'in' : 'out';
  if (mode === 'signed') return a.minus ? 'out' : 'in';
  return a.minus ? 'out' : null;
}
function rowsToTxns(rows, map, mode) {
  const out = []; let last = null, chain = false, skipped = 0;
  for (const r of rows) {
    if (r.brk) chain = false;
    const date = parseDate(cellAt(r, map.date));
    const desc = text(cellAt(r, map.desc));
    if (!date) {
      // A line with no date and no amount continues the description above it.
      const anyAmt = ['debit', 'credit', 'amount', 'balance'].some(k => { const a = parseAmount(cellAt(r, map[k])); return a && a.n > 0; });
      if (chain && last && desc && !anyAmt && !SKIP_ROW.test(desc)) last.desc = text(last.desc + ' ' + desc);
      else chain = false;
      continue;
    }
    if (SKIP_ROW.test(desc)) { chain = false; continue; }
    let amt = 0, dir = null, neg;
    const d = parseAmount(cellAt(r, map.debit)), c = parseAmount(cellAt(r, map.credit));
    if (d && d.n > 0) { amt = d.n; dir = 'out'; }
    else if (c && c.n > 0) { amt = c.n; dir = 'in'; }
    else {
      const a = parseAmount(cellAt(r, map.amount));
      if (a && a.n > 0) { amt = a.n; dir = direction(a, cellAt(r, map.drcr), mode); neg = a.minus; }
    }
    if (!(amt > 0)) { skipped++; chain = false; continue; }
    const b = parseAmount(cellAt(r, map.balance));
    const t = { date, desc, amt: r2(amt), dir, bal: b ? r2(b.n * (b.suffix === 'dr' || b.minus ? -1 : 1)) : null, ref: text(cellAt(r, map.ref)) };
    if (neg !== undefined) t.neg = neg;
    out.push(t); last = t; chain = true;
  }
  return { txns: out, skipped };
}

/* ---------- PDF text to lines and rows ---------- */
// items: {s, x, y, w, h} in PDF units (y grows upwards). Returns lines top to bottom, each split into cells.
function groupLines(items) {
  const its = items.filter(i => i.s && i.s.trim()).slice().sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of its) {
    const h = it.h || 8, L = lines[lines.length - 1];
    if (L && Math.abs(L.y - it.y) <= Math.max(1.5, 0.45 * Math.min(h, L.h))) L.items.push(it);
    else lines.push({ y: it.y, h, items: [it] });
  }
  return lines.map(L => {
    const cells = [];
    for (const it of L.items.sort((a, b) => a.x - b.x)) {
      const c = cells[cells.length - 1], gap = c ? it.x - c.x1 : 0;
      if (c && gap < 0.4 * L.h) { c.s += (gap > 0.12 * L.h && !/\s$/.test(c.s) && !/^\s/.test(it.s) ? ' ' : '') + it.s; c.x1 = Math.max(c.x1, it.x + it.w); }
      else cells.push({ s: it.s, x0: it.x, x1: it.x + it.w });
    }
    cells.forEach(c => (c.s = text(c.s)));
    return { y: L.y, h: L.h, cells: cells.filter(c => c.s) };
  });
}
// A heading split over two lines ("Withdrawal" / "Amount") is joined by column position.
function joinLines(a, b) {
  const cells = a.cells.map(c => ({ ...c }));
  for (const d of b.cells) {
    const c = cells.find(c => Math.min(c.x1, d.x1) - Math.max(c.x0, d.x0) > 0);
    if (c) { c.s += ' ' + d.s; c.x0 = Math.min(c.x0, d.x0); c.x1 = Math.max(c.x1, d.x1); } else cells.push({ ...d });
  }
  cells.sort((p, q) => p.x0 - q.x0);
  return { y: a.y, h: a.h, cells };
}
function findLineHeader(lines) {
  let best = null, score = 2;
  for (let i = 0; i < lines.length; i++) {
    const one = headerScore(lines[i].cells.map(c => c.s));
    if (one > score) { score = one; best = { i, end: i, cells: lines[i].cells }; }
    if (i + 1 < lines.length && lines[i].y - lines[i + 1].y < 2.2 * lines[i].h) {
      const j = joinLines(lines[i], lines[i + 1]), two = headerScore(j.cells.map(c => c.s));
      const wordsOnly = !lines[i + 1].cells.some(c => parseDate(c.s) || parseAmount(c.s));
      if (two > score || (wordsOnly && two === score && best && best.i === i)) { score = two; best = { i, end: i + 1, cells: j.cells }; }
    }
  }
  return best;
}
const FOOTER = /page \d+ of \d+|computer generated|does not require (a )?signature|statement summary|end of statement|generated on|^\*+|registered office|call us|customer care|toll free/i;
function assign(cells, cols) {
  const row = cols.map(() => '');
  for (const c of cells) {
    let k = -1, best = 0;
    cols.forEach((h, i) => { const ov = Math.min(c.x1, h.x1) - Math.max(c.x0, h.x0); if (ov > best) { best = ov; k = i; } });
    if (k < 0) {
      const mid = (c.x0 + c.x1) / 2; let dist = Infinity;
      cols.forEach((h, i) => { const dd = mid < h.x0 ? h.x0 - mid : mid > h.x1 ? mid - h.x1 : 0; if (dd < dist) { dist = dd; k = i; } });
    }
    row[k] = row[k] ? row[k] + ' ' + c.s : c.s;
  }
  return row;
}
// pages: array of line arrays. Uses the heading found on each page, or the last one seen.
function pdfTable(pages) {
  let cols = null, header = null, ended = false;
  const rows = [];
  for (const lines of pages) {
    const h = findLineHeader(lines);
    let start = 0;
    // After the summary or the end of the statement, later pages are notes and terms, unless a new table starts.
    if (h) { cols = h.cells; header = h.cells.map(c => c.s); start = h.end + 1; ended = false; }
    if (!cols || ended) continue;
    const pg = [], wide = widen(cols, lines.slice(start));
    for (let i = start; i < lines.length; i++) {
      const L = lines[i], joined = L.cells.map(c => c.s).join(' ');
      if (FOOTER.test(joined)) { if (/statement summary|end of statement/i.test(joined)) ended = true; continue; }
      if (ended) continue;
      const row = assign(L.cells, wide);
      row.y = L.y;
      pg.push(row);
    }
    rows.push(...blockRows(pg, mapHeader(header)));
  }
  return header ? { header, rows } : null;
}
/* Numbers are usually right-aligned under a narrow header, so a short one (a balance under 100) can miss
   its header entirely. Stretch each column over the cells that overlap it alone, never into a neighbour. */
function widen(cols, lines) {
  const w = cols.map(c => ({ x0: c.x0, x1: c.x1 }));
  for (const L of lines) for (const c of L.cells) {
    const hit = cols.map((h, i) => (Math.min(c.x1, h.x1) - Math.max(c.x0, h.x0) > 0 ? i : -1)).filter(i => i >= 0);
    if (hit.length !== 1) continue;
    const k = hit[0], lo = k ? cols[k - 1].x1 : -Infinity, hi = k < cols.length - 1 ? cols[k + 1].x0 : Infinity;
    w[k].x0 = Math.max(lo, Math.min(w[k].x0, c.x0)); w[k].x1 = Math.min(hi, Math.max(w[k].x1, c.x1));
  }
  return w;
}
// A wide gap ends a row's block, a narrow one continues it.
function markBreaks(pg) {
  const gaps = []; for (let i = 1; i < pg.length; i++) gaps.push(pg[i - 1].y - pg[i].y);
  const typical = gaps.length ? gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 14;
  pg.forEach((r, i) => (r.brk = i === 0 || pg[i - 1].y - r.y > 2.4 * typical));
  return pg;
}
/* Many statements wrap a long description over several lines and print the date on any one of them
   (SBI puts it on the last). When rows are spaced wider apart than wrapped lines, each block of lines
   is one transaction, wherever its date sits. Otherwise lines after a dated line continue it. */
function blockRows(pg, map) {
  if (pg.length < 3 || map.date < 0) return markBreaks(pg);
  const gaps = []; for (let i = 1; i < pg.length; i++) gaps.push(pg[i - 1].y - pg[i].y);
  const tight = gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length * 0.2)], cut = tight * 1.25;
  const blocks = []; let cur = [pg[0]];
  for (let i = 1; i < pg.length; i++) { if (gaps[i - 1] > cut) { blocks.push(cur); cur = []; } cur.push(pg[i]); }
  blocks.push(cur);
  const isDated = r => !!parseDate(r[map.date]);
  const counts = blocks.map(b => b.filter(isDated).length);
  const withDate = counts.filter(n => n > 0).length, single = counts.filter(n => n === 1).length;
  if (!blocks.some(b => b.length > 1) || withDate < 2 || single < 0.85 * withDate) return markBreaks(pg);
  const own = ['date', 'debit', 'credit', 'amount', 'drcr', 'balance'].map(k => map[k]).filter(i => i >= 0);
  const out = [];
  blocks.forEach((b, n) => {
    if (counts[n] !== 1) { markBreaks(b).forEach(r => out.push(r)); return; }
    const d = b.find(isDated), row = d.map((v, k) => own.includes(k) ? v : b.map(r => r[k]).filter(Boolean).join(' '));
    row.brk = true;
    out.push(row);
  });
  return out;
}
// Statements with no heading row: a date at the start, amounts with two decimals at the end.
const FOREIGN = /(^|\s)(usd|eur|gbp|aed|sgd|aud|cad|jpy|chf|thb|myr|hkd|cny|nzd|sar|qar|omr|kwd|bhd|lkr|npr|idr|vnd|krw|zar|sek|nok|dkk)$/i;
const TAIL_AMT = /\s+(-?[\d,]+\.\d{2})\s*(cr|dr)?\.?$/i;
function pdfLooseLines(pages, mode) {
  const out = []; let last = null;
  for (const lines of pages) {
    let prevY = null;
    for (const L of lines) {
      let s = L.cells.map(c => c.s).join('  ');
      const brk = prevY == null || prevY - L.y > 2.6 * L.h; prevY = L.y;
      if (FOOTER.test(s)) { last = null; continue; }
      const words = s.split(/\s+/);
      let date = null, used = 0;
      // The fewest words that make a date: "05/11/2026 AMAZON PAY" is one word of date, "15 Nov 2026" three.
      for (let k = 1; k <= 3 && !date; k++) { const d = parseDate(words.slice(0, k).join(' ')); if (d) { date = d; used = k; } }
      if (!date) { if (last && !brk && !TAIL_AMT.test(' ' + s)) last.desc = text(last.desc + ' ' + s); else last = null; continue; }
      s = ' ' + words.slice(used).join(' ');
      const amts = []; let m;
      while (amts.length < 3 && (m = s.match(TAIL_AMT))) { amts.unshift(m); s = s.slice(0, m.index); }
      if (!amts.length) { last = null; continue; }
      s = s.trim();
      const vw = s.split(/\s+/); for (let k = 1; k <= 3; k++) if (parseDate(vw.slice(0, k).join(' '))) { s = vw.slice(k).join(' '); break; }
      // A card line abroad shows the foreign amount after its currency code, then the rupee amount: "UBER USD 12.50 1,050.00".
      if (amts.length > 1 && FOREIGN.test(s)) { s += ' ' + amts[0][1]; amts.shift(); }
      const a = parseAmount(amts.length > 1 ? amts[amts.length - 2][1] + (amts[amts.length - 2][2] || '') : amts[0][1] + (amts[0][2] || ''));
      const b = amts.length > 1 ? parseAmount(amts[amts.length - 1][1] + (amts[amts.length - 1][2] || '')) : null;
      if (!a || !(a.n > 0) || SKIP_ROW.test(s)) { last = null; continue; }
      const t = { date, desc: text(s), amt: r2(a.n), dir: direction(a, '', mode), bal: b ? r2(b.n * (b.suffix === 'dr' || b.minus ? -1 : 1)) : null, ref: '' };
      if (mode === 'auto') t.neg = a.minus;
      out.push(t); last = t;
    }
  }
  return out;
}

/* ---------- running balance check ---------- */
// Each row's balance should equal the one before it plus or minus the amount. That confirms the row was read
// correctly and tells money in from money out when the statement has a single amount column.
function checkBalance(txns) {
  const tol = 0.011, near = (a, b) => Math.abs(a - b) < tol;
  const has = txns.filter(t => t.bal != null).length;
  txns.forEach(t => (t.chk = ''));
  if (has < 2) {
    // With no balance to check against: when some amounts carry a minus sign, the column is signed and the rest are money in.
    // Otherwise the direction is a guess, and the guessed rows are counted so the review can say so.
    const signed = txns.some(t => t.neg === true), guessed = signed ? 0 : txns.filter(t => !t.dir).length;
    txns.forEach(t => { if (!t.dir) t.dir = signed ? 'in' : 'out'; delete t.neg; });
    return { has: false, guessed };
  }
  txns.forEach(t => delete t.neg);
  let f = 0, b = 0;
  for (let i = 1; i < txns.length; i++) {
    const p = txns[i - 1], c = txns[i];
    if (p.bal == null || c.bal == null) continue;
    if (near(Math.abs(c.bal - p.bal), c.amt)) f++;
    if (near(Math.abs(p.bal - c.bal), p.amt)) b++;
  }
  const fwd = f >= b;
  let ok = 0, bad = 0, fixed = 0;
  for (let i = 0; i < txns.length; i++) {
    const t = txns[i], o = fwd ? txns[i - 1] : txns[i + 1];
    if (!o || t.bal == null || o.bal == null) continue;
    const ch = t.bal - o.bal;
    if (near(Math.abs(ch), t.amt)) {
      const d = ch > 0 ? 'in' : 'out';
      if (t.dir && t.dir !== d) fixed++;
      t.dir = d; t.chk = 'ok'; ok++;
    } else { t.chk = 'bad'; bad++; }
  }
  const guessed = txns.filter(t => !t.dir).length;
  txns.forEach(t => { if (!t.dir) t.dir = 'out'; });
  return { has: true, ok, bad, fixed, guessed, newestFirst: !fwd };
}

/* ---------- merchant names ---------- */
const STOP = new Set(['upi', 'dr', 'cr', 'p2a', 'p2m', 'p2p', 'pay', 'payment', 'paid', 'to', 'from', 'by', 'transfer', 'trf', 'sent', 'received',
  'collect', 'request', 'na', 'imps', 'neft', 'rtgs', 'mb', 'ib', 'inb', 'mob', 'upiar', 'upiint', 'rev', 'ref', 'txn', 'bank', 'ltd', 'pvt',
  'limited', 'private', 'india', 'yes', 'no', 'note', 'pos', 'ecom', 'atm', 'bil', 'onl', 'ach', 'nach', 'si', 'debit', 'credit', 'card',
  'purchase', 'mmt', 'ift', 'ft', 'tpt', 'oth', 'other', 'others', 'remarks', 'bhim', 'via', 'the', 'and', 'for', 'of', 'okaxis', 'okhdfcbank',
  'oksbi', 'okicici', 'ybl', 'paytm', 'apl', 'ibl', 'axl', 'cc', 'cybs', 'payu', 'rzp', 'razorpay', 'ccavenue', 'billdesk']);
const WALLET = new Set(['phonepe', 'gpay', 'googlepay', 'cred', 'mobikwik', 'freecharge', 'bhimupi']);
const BANKCODE = /^[a-z]{4}0[a-z0-9]{6}$|^(hdfc|icic|sbin|utib|kkbk|yesb|punb|barb|cnrb|ubin|idib|indb|fdrl|kvbl|cbin|ioba|mahb|sibl|rbl|idfb|aubl|pytm|airp|jaka|ratn|esfb|ujvn)\w*$/;
// Card gateways glue their name onto the merchant's: ZOMATOCYBS is Zomato through CyberSource.
const GLUED = /([a-z]{4,})(cybs|payu|rzp|razorpay|ccavenue|billdesk)(?![a-z])/gi;
const unglue = s => String(s || '').replace(GLUED, '$1 $2');
const tc = s => s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
function merchantOf(desc) {
  const s = unglue(desc);
  if (/(^|[^a-z])(nwd|atw|atm|cash wdl|cash withdrawal)([^a-z]|$)/i.test(s)) return { name: 'ATM cash', key: 'atm' };
  if (/^(int\.?|interest)\b/i.test(s.trim())) return { name: 'Bank interest', key: 'interest' };
  if (/payment received|thank you for (your )?payment|^payment - thank you|credit ?card (payment|pymt|bill)/i.test(s)) return { name: 'Card payment', key: 'payment received' };
  if (/^(td|rd)\b|term deposit|recurring deposit/i.test(s.trim())) { const rd = /^rd\b|recurring/i.test(s.trim()); return { name: rd ? 'Recurring deposit' : 'Term deposit', key: rd ? 'rd' : 'td' }; }
  // ECS/NACH credits and debits: ACH-CR-COMPANY NAME-NACH-ref
  const ach = s.match(/^ach[- ](?:cr|dr)[- ](.+?)[- ]+nach\b/i);
  if (ach) { const n = ach[1].replace(/\d+/g, ' ').replace(/\b(int|fnl|final|spl|interim)?div(idend)?\b/gi, ' ').replace(/([a-z]{4,})div\b/gi, '$1').replace(/\s+/g, ' ').trim(); if (/[a-z]{3}/i.test(n)) return { name: tc(n.toLowerCase()), key: 'ach ' + n.toLowerCase() }; }
  const vpaM = s.match(/[\w.]{2,}@[a-z]{2,}/i), vpa = vpaM ? vpaM[0].toLowerCase() : '';
  const toks = s.split(/upi/i.test(s) || (s.match(/-/g) || []).length > 2 ? /[\/|:\-]+/ : /[\/|:]+|\s-\s/).map(t => t.trim()).filter(Boolean);
  let name = '';
  const upi = /upi/i.test(s);
  for (const t of toks) {
    if (t.includes('@')) continue;
    if (upi && /^[x*]{2,}\d{3,}$/i.test(t)) { name = 'a/c ' + t.slice(-4); break; }
    const w = t.toLowerCase().replace(/[^a-z0-9&.' ]/g, ' ').replace(/\b\d+\b/g, ' ').replace(/\b[x*]{2,}\d*\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!w || w.length < 3 || !/[a-z]{3}/.test(w) || BANKCODE.test(w.replace(/\s/g, ''))) continue;
    // "PhonePe TGSPDCL electricity bill incl fee 66.71": the app that paid, and the fee note after "incl", are not the payee.
    let words = w.replace(/\b(incl|including|inclusive|incl of)\b.*$/, '').split(' ').filter(x => x.length > 1 && !STOP.has(x) && !/^\d/.test(x) && !/\d{3,}/.test(x));
    if (words.length > 1 && WALLET.has(words[0])) words = words.slice(1);
    while (words.length > 1 && /^(bill|bills|payment|recharge)$/.test(words[words.length - 1])) words.pop();
    if (!words.length || words.join('').length < 3) continue;
    name = words.slice(0, 4).join(' ');
    break;
  }
  if (!name && upi) { const d = toks.slice(3).find(t => /^\d{8,}$/.test(t)); if (d) name = 'payee ' + d.slice(-4); }
  if (!name && vpa) { const local = vpa.split('@')[0]; name = /^\d+$/.test(local) ? local : local.replace(/[._\-]?\d{4,}$/, '').replace(/[._\-]/g, ' '); }
  name = tidyName(name);
  return { name: tc(name || s.slice(0, 30)).trim(), key: vpa || name.toLowerCase().trim() };
}

// Card machines add the web address and the city: NETFLIX.COM MUMBAI is Netflix, BIGBASKET BANGALORE is Bigbasket.
const CITIES = ['mumbai', 'bombay', 'navi mumbai', 'thane', 'delhi', 'new delhi', 'gurgaon', 'gurugram', 'noida', 'bangalore', 'bengaluru',
  'hyderabad', 'secunderabad', 'chennai', 'pune', 'kolkata', 'ahmedabad', 'jaipur', 'lucknow', 'kochi', 'cochin', 'chandigarh', 'indore',
  'coimbatore', 'mysore', 'mysuru', 'visakhapatnam', 'vizag', 'nagpur', 'surat', 'vadodara', 'bhopal', 'patna', 'goa', 'in', 'ind', 'inr', 'mh', 'ka', 'tn', 'ts', 'dl', 'hr'];
const TRAILERS = ['systems', 'services', 'service', 'seller', 'technologies', 'technology', 'solutions', 'online', 'internet', 'enterprises', 'llp', 'inc', 'ltd', 'pvt'];
function tidyName(name) {
  let n = String(name || '').replace(/(\w)\.(com|co\.in|in|net|org|co)\b\.?/g, '$1').replace(/\s+/g, ' ').trim();
  for (let again = true; again;) {
    again = false;
    for (const c of CITIES.concat(TRAILERS)) if (n.endsWith(' ' + c) && n.length - c.length - 1 >= 3) { n = n.slice(0, -c.length - 1).trim(); again = true; }
  }
  return n;
}

/* ---------- categories ---------- */
const BUILTIN = [
  ['Fuel', ['indian oil', 'iocl', 'hpcl', 'hindustan petroleum', 'bpcl', 'bharat petroleum', 'jio-bp', 'jio bp', 'jiobp', 'shell', 'nayara', 'petrol', 'petroleum', 'fuel', 'filling station', 'fuels']],
  ['Tolls & FASTag', ['fastag', 'netc', 'toll', 'nhai']],
  ['Food & dining', ['swiggy', 'zomato', 'dominos', "domino's", 'mcdonald', 'mcdonalds', 'kfc', 'pizza', 'burger', 'restaurant', 'cafe', 'starbucks', 'biryani', 'eatsure', 'chaayos', 'barbeque', 'haldiram', 'bakery', 'sweets', 'restau*', 'tiffin*', 'drive inn', 'burrito', 'udupi']],
  ['Groceries', ['blinkit', 'zepto', 'bigbasket', 'big basket', 'instamart', 'dmart', 'avenue supermarts', 'ratnadeep', 'more retail', 'reliance fresh', 'reliance smart', 'jiomart', 'supermarket', 'kirana', 'grocery', 'groceries', 'vegetables', 'milk', 'dairy', 'spencer', 'nature s basket', 'metro cash', 'metro wholesale', 'super market', 'supermart', 'amul', 'gujarat co']],
  ['Transport', ['uber', 'ola', 'olacabs', 'rapido', 'metro', 'parking', 'namma yatri', 'auto rickshaw', 'blusmart']],
  ['Travel', ['irctc', 'indian railways', 'makemytrip', 'goibibo', 'indigo', 'air india', 'akasa', 'spicejet', 'vistara', 'redbus', 'abhibus', 'confirm ticket', 'confirmtkt', 'paytm travel', 'cleartrip', 'oyo', 'yatra', 'ixigo', 'airbnb', 'hotel']],
  ['Shopping', ['amazon', 'amzn', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'croma', 'reliance digital', 'decathlon', 'ikea', 'tata cliq', 'lifestyle', 'westside', 'pantaloons', 'zudio', 'shoppers stop', 'lenskart', 'vishal mega mart']],
  ['Bills & utilities', ['airtel', 'jio', 'vodafone', 'vi', 'bsnl', 'electricity', 'tsspdcl', 'tgspdcl', 'power distri*', 'apepdcl', 'apcpdcl', 'bescom', 'tneb', 'msedcl', 'apspdcl', 'water', 'gas', 'lpg', 'indane', 'bharat gas', 'hp gas', 'act fibernet', 'atria convergence', 'bharat connect', 'bbps', 'broadband', 'recharge', 'dth', 'tata play', 'postpaid', 'prepaid', 'mobile bill']],
  ['Entertainment', ['netflix', 'spotify', 'hotstar', 'jiohotstar', 'prime video', 'primevideo', 'bookmyshow', 'pvr', 'inox', 'youtube', 'zee5', 'sonyliv', 'apple music', 'apple media', 'apple med', 'district movie*', 'bigtree', 'steam', 'valve', 'playstation', 'google pl*', 'google india digital', 'google ireland']],
  ['Health', ['pharmacy', 'apollo', 'medplus', '1mg', 'tata 1mg', 'pharmeasy', 'hospital', 'clinic', 'diagnostic', 'diagnostics', 'netmeds', 'lab', 'medical', 'dental', 'cult.fit', 'cultfit', 'gym']],
  ['Education', ['school', 'college', 'university', 'tuition', 'udemy', 'coursera', 'byju', 'unacademy', 'books']],
  ['Personal care', ['salon', 'urban company', 'urbanclap', 'spa', 'barber']],
  ['Rent', ['rent', 'nobroker', 'house rent']],
  ['EMI & loans', ['emi', 'loan', 'bajaj fin', 'bajaj finance', 'home loan', 'car loan']],
  ['Investments', ['zerodha', 'groww', 'nextbillion', 'indianclearingcorp*', 'mutual fund', 'sip', 'nps', 'ppf', 'indian clearing corp', 'kuvera', 'coin by zerodha', 'upstox', 'angel one', 'smallcase', 'fixed deposit', 'recurring deposit', 'rd instal', 'fd booking']],
  ['Cash', ['atm', 'cash wdl', 'cash withdrawal', 'atw', 'nwd', 'cash wd']],
  ['Fees & charges', ['charges', 'chgs', 'chg', 'gst', 'annual fee', 'penalty', 'late fee', 'sms alert', 'service charge', 'finance charge', 'interest charged', 'markup fee', 'surcharge', 'uidai']]
];
const TRANSFER = /credit ?card|\bcc (payment|bill|pymt)|card (payment|bill)|ccbill|\bcred\b|cred club|payment received|thank you for (your )?payment|bbps payment received|(card|\bcc\b).*autopay|autopay.*(card|\bcc\b)|auto debit.*card|\bto self\b|\bself transfer\b|own account|sweep (in|out)/i;
const INCOME = /salary|\bsal\b|\binterest\b|int\.? ?pd|int\.? credit|dividend|cashback|refund|reversal|reward/i;
// A word ending in * matches anything that starts with it, because banks cut payee names short: RESTAU, RESTAURAN.
const rx = w => { const p = /^[^*]{3,}\*$/.test(w); return new RegExp('(^|[^a-z0-9])' + w.replace(/\*$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (p ? '' : '($|[^a-z0-9])')); };
const BUILT = BUILTIN.map(([cat, ws]) => [cat, ws.map(rx)]);
/* ---------- you ---------- */
// The account holder's name and account number, read from the lines above a statement's table.
const NOT_NAME = /\b(bank|statement|account|branch|limited|ltd|customer|period|page|ifsc|address|date|savings|current|india|summary|details|holder|nominee|joint)\b/i;
function personName(v) {
  const s = String(v || '').replace(/^(mr|mrs|ms|miss|dr|shri|smt)\.?\s+/i, '').replace(/\s+/g, ' ').trim();
  if (!/^[a-z][a-z .']{4,60}$/i.test(s) || NOT_NAME.test(s)) return '';
  const w = s.replace(/\./g, ' ').split(' ').filter(Boolean);
  if (w.length < 2 || w.length > 5 || !w.some(x => x.length >= 3)) return '';
  return w.join(' ').toLowerCase();
}
function findOwner(texts, fileName) {
  const names = [], accts = [], add = (arr, v) => { if (v && !arr.includes(v)) arr.push(v); };
  texts = (texts || []).map(t => String(t == null ? '' : t).trim()).filter(Boolean);
  for (const s of texts) {
    const m = s.match(/(?:^|[^a-z])name\s*[:\-]+\s*([a-z .']+)/i);
    if (m && !/(nominee|branch|bank|scheme|product|joint|father|mother|spouse|guardian)'?s?\s*name/i.test(s)) add(names, personName(m[1]));
    const a = s.match(/(?:a\/?c|account)\s*(?:no|number|num)?\.?\s*[:\-]?\s*([x*\d][x*\d -]{4,}\d)/i);
    if (a) add(accts, a[1].replace(/\D/g, '').slice(-4));
  }
  if (!names.length && texts.length) add(names, personName(texts[0]));
  const f = String(fileName || '').match(/[x*]{2,}(\d{4})(?!\d)/i);
  if (f) add(accts, f[1]);
  return { names, accts: accts.filter(a => a.length === 4) };
}
// Money to or from an account ending in your digits, or a transfer to a payee whose name is part of yours.
function isOwn(t, own) {
  if (!own) return false;
  const d = String(t.desc || '');
  // A card number (digits, then a mask) or a card purchase is not an account, even when the last digits match.
  if (!/\bpos\b|\becom\b|\bcard\b/i.test(d))
    for (const a of own.accts || []) if (/^\d{4}$/.test(a) && new RegExp('(^|[^\\dx*])[x*]{2,}\\d*' + a + '(?!\\d)', 'i').test(d)) return true;
  if (!/upi|imps|neft|rtgs|\bift\b|\btrf\b|transfer/i.test(d)) return false;
  // Your own UPI handle in the description: vadlamanisiddhartha@okaxis, even when the payee shown is the note ("Top-up").
  const handles = (d.toLowerCase().match(/[a-z][a-z0-9._-]{4,}(?=@)/g) || []).map(h => h.replace(/[^a-z]/g, ''));
  if (handles.some(h => (own.names || []).some(n => { const nw = n.split(' ').filter(w => w.length >= 3); return nw.some((a, i) => nw.some((b, j) => i !== j && h.startsWith(a + b))); }))) return true;
  const m = String(t.merchant || '').toLowerCase().replace(/[^a-z ]/g, ' ').split(' ').filter(w => w.length > 1);
  if (!m.length || !m.some(w => w.length >= 4)) return false;
  // Two of your names, or your whole name: a payee shown only as "Kumar" or "Asha" is often someone else.
  // Banks cut long names short, so the last word may be the start of one of yours: VADLAMANI SIDDHARTH.
  // After two whole names even three letters will do: SIDDHARTHA SAGAR VAD.
  const has = (nw, w, last) => nw.includes(w) || (last && w.length >= (m.length >= 3 ? 3 : 5) && nw.some(x => x.length > w.length && x.startsWith(w)));
  // Some apps glue the name into one handle: vadlamanisiddhartha. Two of your names in a row count.
  const glued = nw => m.length === 1 && nw.some((a, i) => nw.some((b, j) => i !== j && m[0].startsWith(a + b)));
  return (own.names || []).some(n => { const nw = n.split(' '); return glued(nw) || (m.every((w, i) => has(nw, w, i === m.length - 1)) && (m.length >= 2 || nw.length === 1)); });
}
// Payees shown by one word of your name (banks often cut a name to one word). They are not counted as you
// until you say so, because "Kumar" alone is often someone else. Returns [{word, n}], most frequent first.
function ownHints(txns, own) {
  const names = (own && own.names) || [], have = new Set(names), cnt = {};
  for (const t of txns || []) {
    const d = String(t.desc || '');
    if (t.dir !== 'out' && t.dir !== 'in') continue;
    if (!/upi|imps|neft|rtgs|\bift\b|\btrf\b|transfer/i.test(d) || /p2m/i.test(d)) continue;
    const m = String(t.merchant || '').toLowerCase().replace(/[^a-z ]/g, ' ').split(' ').filter(w => w.length > 1);
    if (m.length !== 1 || m[0].length < 4 || have.has(m[0])) continue;
    if (names.some(n => { const nw = n.split(' '); return nw.length > 1 && nw.includes(m[0]); })) cnt[m[0]] = (cnt[m[0]] || 0) + 1;
  }
  return Object.keys(cnt).map(w => ({ word: w, n: cnt[w] })).sort((a, b) => b.n - a.n);
}
// A rule matches whole words, so a rule for "rd" does not catch "CARD" or "ORDER".
const ruleRx = {};
function ruleMatches(r, s) {
  const m = r && r.match ? String(r.match).toLowerCase().trim() : '';
  if (!m) return false;
  return (ruleRx[m] = ruleRx[m] || rx(m)).test(String(s).toLowerCase());
}
// First match wins: your rules, then your own accounts, then other transfers, then the built-in list.
function categorise(t, rules, own) {
  const raw = (t.desc + ' ' + (t.merchant || '')).toLowerCase(), s = unglue(raw);
  for (const r of rules || []) if (ruleMatches(r, raw) || ruleMatches(r, s)) return { cat: r.cat, by: 'rule' };
  if (isOwn(t, own)) return { cat: 'Transfers', by: 'own' };
  if (TRANSFER.test(s)) return { cat: 'Transfers', by: 'auto' };
  if (t.dir === 'in' && /\binterest\b|int\.? ?pd|salary|\bsal\b|dividend|^ach[- ]cr\b|\/google in\//.test(s)) return { cat: 'Income', by: 'auto' };
  if (/^((mbb|mob|inb)[- ])?(td|rd)\b|term deposit|recurring deposit/.test(s.trim())) return { cat: 'Investments', by: 'auto' };
  for (const [cat, res] of BUILT) if (res.some(re => re.test(s))) return { cat, by: 'auto' };
  if (t.dir === 'in' && INCOME.test(s)) return { cat: 'Income', by: 'auto' };
  return { cat: '', by: '' };
}

/* ---------- duplicates ---------- */
const dupKey = (acc, t) => [acc, t.date, t.dir, t.amt.toFixed(2), String(t.desc).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48)].join('|');
// Words that say how money moved rather than who it went to, so they do not make two descriptions look alike.
const DUPSTOP = new Set(['upi', 'pos', 'neft', 'imps', 'rtgs', 'nach', 'ach', 'ecom', 'payment', 'paid', 'purchase', 'transfer', 'debit',
  'credit', 'card', 'bank', 'india', 'ltd', 'pvt', 'limited', 'private', 'the', 'and', 'for', 'from', 'txn', 'ref', 'mob', 'onl', 'inb', 'bil']);
function descTokens(desc) {
  const s = String(desc || '').toLowerCase(), out = new Set();
  for (const v of s.match(/[\w.]{2,}@[a-z]{2,}/g) || []) out.add(v);
  for (const w of s.split(/[^a-z0-9]+/)) if (w.length >= 3 && /[a-z]/.test(w) && !DUPSTOP.has(w) && !/\d{3,}/.test(w) && !/^x+\d*$/.test(w)) out.add(w);
  for (const d of s.match(/\d{9,}/g) || []) out.add('#' + d.slice(-9)); // UPI and bank reference numbers
  return out;
}
// Do two descriptions name the same payment? The same words in a different layout, as a bank's CSV and PDF often show.
function sameDesc(a, b) {
  const x = String(a || '').toLowerCase().replace(/[^a-z0-9]/g, ''), y = String(b || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (x === y || (x.length >= 12 && y.length >= 12 && (x.startsWith(y) || y.startsWith(x)))) return true;
  const A = descTokens(a), B = descTokens(b);
  if (!A.size || !B.size) return false;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both > 0 && both / Math.min(A.size, B.size) >= 0.5;
}
/* Marks the rows of a statement that are already saved, and says why in t.dupKind:
   same: the same row in this account. like: the same date and amount here, worded a little differently (a PDF of a CSV you imported).
   hand: a spend you added by hand on that day for that amount. other: the same row already in another of your accounts,
   which means the statement was imported twice under two names. Two identical rows in one statement are both kept;
   a row is a repeat only if it is already saved as often as it appears. Returns how many were marked. */
function markDuplicates(acc, fresh, existing) {
  const pool = {}, exact = {};
  const amtKey = t => t.date + '|' + t.dir + '|' + (+t.amt).toFixed(2);
  existing.forEach(t => { const k = amtKey(t); (pool[k] = pool[k] || []).push(t); });
  const take = (k, test) => { const L = pool[k] || [], i = L.findIndex(test); return i < 0 ? null : L.splice(i, 1)[0]; };
  fresh.forEach(t => { t.dup = false; t.dupKind = ''; t.dupAcc = ''; });
  // Exact repeats first, so a reworded match cannot use up the row an exact one needs.
  for (const t of fresh) {
    const k = amtKey(t), d = dupKey(acc, t), m = take(k, e => e.acc === acc && dupKey(e.acc, e) === d);
    if (m) { t.dup = true; t.dupKind = 'same'; }
  }
  for (const t of fresh) {
    if (t.dup) continue;
    const k = amtKey(t);
    let m = take(k, e => e.acc === acc && !e.imp && e.manual);
    if (m) { t.dup = true; t.dupKind = 'hand'; continue; }
    m = take(k, e => e.acc === acc && sameDesc(e.desc, t.desc));
    if (m) { t.dup = true; t.dupKind = 'like'; continue; }
    m = take(k, e => e.acc !== acc && !e.manual && sameDesc(e.desc, t.desc));
    if (m) { t.dup = true; t.dupKind = 'other'; t.dupAcc = m.acc; }
  }
  return fresh.filter(t => t.dup).length;
}
/* Saved transactions that look like repeats of another: the same date, direction and amount, with descriptions that
   name the same payment, but from a different import (one import can hold two identical rows, like two teas on one day).
   The one imported first is kept. Returns [{id, of}], id being the repeat to remove and of the one it repeats. */
function findDuplicates(txns) {
  const groups = {}, out = [];
  for (const t of txns) { const k = t.date + '|' + t.dir + '|' + (+t.amt).toFixed(2); (groups[k] = groups[k] || []).push(t); }
  const src = t => t.imp || ('hand:' + t.id);
  for (const k of Object.keys(groups)) {
    const G = groups[k];
    if (G.length < 2) continue;
    G.sort((a, b) => (a.seq || 0) - (b.seq || 0));
    const kept = [], used = new Set();
    for (const t of G) {
      const o = kept.find(e => !used.has(e.id) && src(e) !== src(t) && !e.manual && !t.manual && sameDesc(e.desc, t.desc));
      if (o) { used.add(o.id); out.push({ id: t.id, of: o.id }); } else kept.push(t);
    }
  }
  return out;
}

/* ---------- totals ---------- */
// Spending in a category is money out minus refunds into it.
// Uncategorised money in is neither income nor a refund: it is kept apart as unsortedIn until it gets a category,
// so refunds and friends paying you back do not inflate income.
function monthTotals(txns, ym) {
  const by = {}, merch = {};
  let spent = 0, income = 0, invested = 0, uncat = 0, unsortedIn = 0;
  for (const t of txns) {
    if (t.date.slice(0, 7) !== ym) continue;
    const c = t.cat || '';
    if (!c) uncat++;
    if (!c && t.dir === 'in') { unsortedIn += t.amt; continue; }
    if (c === 'Income') { if (t.dir === 'in') income += t.amt; continue; }
    if (c === 'Transfers') continue;
    const v = t.dir === 'out' ? t.amt : -t.amt;
    if (c === 'Investments') { invested += v; continue; }
    by[c || ''] = (by[c || ''] || 0) + v; spent += v;
    if (t.dir === 'out') { const k = t.merchant || '?'; merch[k] = (merch[k] || 0) + t.amt; }
  }
  const cats = Object.keys(by).map(k => ({ cat: k, amt: r2(by[k]) })).filter(x => Math.abs(x.amt) >= 0.01).sort((a, b) => b.amt - a.amt);
  const top = Object.keys(merch).map(k => ({ name: k, amt: r2(merch[k]) })).sort((a, b) => b.amt - a.amt).slice(0, 5);
  return { spent: r2(spent), income: r2(income), invested: r2(invested), unsortedIn: r2(unsortedIn), uncat, cats, top };
}

/* ---------- budgets ---------- */
// budgets: {category: monthly limit}, with '*' for the whole month. Near means 80% used, or on pace to pass the limit.
const FIXED_CATS = new Set(['Rent', 'EMI & loans', 'Education', 'Investments']);
const daysIn = ym => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
function budgetStatus(totals, budgets, ym, asOf) {
  const out = [], b = budgets || {};
  const days = daysIn(ym), day = asOf && asOf.slice(0, 7) === ym ? +asOf.slice(8, 10) : days;
  const spentOf = k => (k === '*' ? totals.spent : ((totals.cats.find(c => c.cat === k) || {}).amt || 0));
  for (const k of Object.keys(b)) {
    const limit = +b[k];
    if (!(limit > 0)) continue;
    const spent = r2(Math.max(0, spentOf(k))), pct = spent / limit;
    const pace = day < days ? spent / day * days : spent;
    // Rent, EMIs and the like are paid in one go, so paying them in full is not a warning sign and their pace means nothing.
    const fixed = FIXED_CATS.has(k), over = spent > limit + 0.5;
    const state = over ? 'over' : fixed ? 'ok' : pct >= 0.8 || (day >= 7 && day < days && pace > limit * 1.05) ? 'near' : 'ok';
    out.push({ cat: k, limit: r2(limit), spent, left: r2(limit - spent), pct: Math.round(pct * 100), state });
  }
  const rank = { over: 0, near: 1, ok: 2 };
  return out.sort((a, c) => (a.cat === '*' ? -1 : c.cat === '*' ? 1 : rank[a.state] - rank[c.state] || c.pct - a.pct));
}
// One line for Home about each budget that is used up or heading that way, worst first.
function budgetNotes(status) {
  const fmt = n => '₹' + Math.round(n).toLocaleString('en-IN'), out = [];
  for (const b of status) {
    const name = b.cat === '*' ? 'This month' : b.cat;
    if (b.state === 'over') out.push({ tone: 'over', cat: b.cat, text: name + ' is ' + fmt(-b.left) + ' over budget' });
    else if (b.state === 'near') out.push({ tone: 'near', cat: b.cat, text: b.pct >= 80 ? name + ' has used ' + b.pct + '% of its budget' : name + ' is on pace to pass its ' + fmt(b.limit) + ' budget' });
  }
  return out;
}
// A starting budget per category: the typical (median) month of the last few full months, rounded up to ₹500.
function suggestBudgets(txns, ym, months) {
  const per = {}, n = months || 3;
  for (let i = 1; i <= n; i++) {
    const T = monthTotals(txns, addMonth(ym, -i));
    if (!T.spent) continue;
    for (const c of T.cats) if (c.cat && c.amt > 0) (per[c.cat] = per[c.cat] || []).push(c.amt);
  }
  const res = {};
  for (const k of Object.keys(per)) {
    const v = per[k].concat(Array(Math.max(0, n - per[k].length)).fill(0)).sort((a, b) => a - b), mid = v[Math.floor(v.length / 2)];
    if (mid >= 300) res[k] = Math.ceil(mid / 500) * 500;
  }
  return res;
}

/* ---------- recurring payments ---------- */
const DAY = 864e5;
const dnum = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY;
const diso = n => new Date(n * DAY).toISOString().slice(0, 10);
function addMonth(ym, k) { let y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + k; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + pad(m + 1); }
const PERIODS = [['weekly', 7, 2], ['monthly', 30.4, 6], ['quarterly', 91, 12], ['yearly', 365, 20]];
const median = a => { const s = a.slice().sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const SUBS = /netflix|spotify|hotstar|prime|youtube|zee5|sonyliv|apple|google|icloud|microsoft|adobe|openai|chatgpt|linkedin|cult|gym|airtel|jio|vodafone|\bvi\b|act fibernet|broadband|tata play|dth/i;
function kindOf(cat, s) {
  if (cat === 'Rent') return 'Rent';
  if (cat === 'EMI & loans' || /\bemi\b|loan/i.test(s)) return 'EMI';
  if (cat === 'Investments') return /\bsip\b|mutual|groww|zerodha|kuvera|coin/i.test(s) ? 'SIP' : 'Saving';
  if (cat === 'Entertainment' || SUBS.test(s)) return 'Subscription';
  if (cat === 'Bills & utilities') return 'Bill';
  return 'Recurring';
}
function nextDate(last, period, dom) {
  if (period === 'monthly' || period === 'quarterly' || period === 'yearly') {
    const k = period === 'monthly' ? 1 : period === 'quarterly' ? 3 : 12, ym = addMonth(last.slice(0, 7), k);
    return ym + '-' + pad(Math.min(dom, daysIn(ym)));
  }
  return diso(dnum(last) + 7);
}
/* Payments to the same payee, for about the same amount, at a steady interval. Payees are grouped by key,
   then by amount (within 15%), so a ₹199 Prime charge stands apart from other Amazon orders.
   asOf is the newest date you have data for; anything that should have recurred well before it has stopped. */
function detectRecurring(txns, asOf) {
  const groups = {};
  for (const t of txns) {
    if (t.dir !== 'out' || t.cat === 'Transfers' || t.cat === 'Cash' || !(t.amt > 0)) continue;
    const k = (t.mkey || t.merchant || '').toLowerCase().trim();
    if (k) (groups[k] = groups[k] || []).push(t);
  }
  if (!asOf) asOf = txns.reduce((m, t) => (t.date > m ? t.date : m), '');
  const found = [];
  for (const k of Object.keys(groups)) {
    const bySize = groups[k].slice().sort((a, b) => a.amt - b.amt), buckets = [];
    for (const t of bySize) { const b = buckets[buckets.length - 1]; if (b && t.amt <= b[0].amt * 1.15) b.push(t); else buckets.push([t]); }
    for (const b of buckets) {
      // one payment per date; a payee paid twice on one day is not a schedule
      const seen = new Set(), list = b.slice().sort((x, y) => x.date.localeCompare(y.date)).filter(t => !seen.has(t.date) && seen.add(t.date));
      if (list.length < 2) continue;
      const gaps = []; for (let i = 1; i < list.length; i++) gaps.push(dnum(list[i].date) - dnum(list[i - 1].date));
      const g = median(gaps), P = PERIODS.find(([, d, tol]) => Math.abs(g - d) <= tol);
      if (!P || gaps.some(x => Math.abs(x - P[1]) > P[2] + 2)) continue;
      const amts = list.map(t => t.amt), amt = median(amts), steady = amts.every(a => Math.abs(a - amt) <= amt * 0.02);
      const last = list[list.length - 1], s = (last.desc + ' ' + last.merchant).toLowerCase(), kind = kindOf(last.cat, s);
      // Two payments are enough only for a steady amount that looks like a bill; otherwise ask for three.
      // A payee of no known kind (a shop, a person) counts only at a fixed amount, so regular grocery runs are not mistaken for one.
      if (kind === 'Recurring' && !steady) continue;
      if (list.length < 3 && !(steady && (kind !== 'Recurring' || P[0] === 'monthly' && amt >= 1000))) continue;
      if (P[0] === 'weekly' && list.length < 4) continue;
      const dom = median(list.map(t => +t.date.slice(8, 10)));
      const next = nextDate(last.date, P[0], Math.round(dom));
      const active = dnum(asOf) - dnum(last.date) <= P[1] * 1.5 + 5;
      const monthly = r2(amt * 30.4 / P[1]);
      found.push({ key: k, name: last.merchant || k, cat: last.cat || '', kind, period: P[0], amt: r2(amt), steady, count: list.length,
        last: last.date, next, active, monthly });
    }
  }
  return found.sort((a, b) => (b.active - a.active) || a.next.localeCompare(b.next));
}

/* ---------- insights ---------- */
// Spending up to a given day of the month, so a half-finished month is compared fairly.
function spentUpTo(txns, ym, day) {
  const cut = ym + '-' + pad(day);
  return monthTotals(txns.filter(t => t.date.slice(0, 7) !== ym || t.date <= cut), ym);
}
// Short notes on the month: categories well above or below their usual, the total, the biggest spend.
function insights(txns, ym, asOf) {
  const out = [], day = asOf && asOf.slice(0, 7) === ym ? +asOf.slice(8, 10) : daysIn(ym), cur = spentUpTo(txns, ym, day);
  if (!cur.spent && !cur.cats.length) return out;
  const prev = [];
  for (let i = 1; i <= 3; i++) {
    const p = addMonth(ym, -i), T = spentUpTo(txns, p, Math.min(day, daysIn(p)));
    if (txns.some(t => t.date.slice(0, 7) === p)) prev.push(T);
  }
  const partial = day < daysIn(ym);
  const fmt = n => '₹' + Math.round(n).toLocaleString('en-IN');
  if (prev.length) {
    const usual = median(prev.map(T => T.spent)), cats = {}, seenBefore = new Set();
    // Whether a category had any spending in those months at all, not just by this day of the month.
    for (let i = 1; i <= 3; i++) for (const c of monthTotals(txns, addMonth(ym, -i)).cats) if (c.cat && c.amt > 0) seenBefore.add(c.cat);
    prev.forEach(T => T.cats.forEach(c => { if (c.cat) (cats[c.cat] = cats[c.cat] || []).push(c.amt); }));
    const moves = [];
    const allCats = new Set(Object.keys(cats).concat(cur.cats.map(c => c.cat).filter(Boolean)));
    for (const k of allCats) {
      const now = Math.max(0, (cur.cats.find(c => c.cat === k) || {}).amt || 0);
      const v = (cats[k] || []).concat(Array(prev.length - (cats[k] || []).length).fill(0)), was = median(v);
      const diff = now - was;
      if (Math.abs(diff) < Math.max(500, usual * 0.04)) continue;
      if (was > 0 && Math.abs(diff) / was < 0.25) continue;
      if (partial && now <= 0) continue; // not paid yet this month is not a saving
      moves.push({ k, now, was, diff });
    }
    moves.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    for (const m of moves.slice(0, 2)) {
      const pct = m.was > 0 ? Math.round(Math.abs(m.diff) / m.was * 100) : 0;
      if (m.was <= 0) out.push({ tone: 'up', cat: m.k, text: seenBefore.has(m.k) ? m.k + ' is ' + fmt(m.now) + (partial ? ' so far, more than usual by now' : ', more than a usual month') : m.k + ' is new this month: ' + fmt(m.now) });
      else if (m.diff > 0) out.push({ tone: 'up', cat: m.k, text: m.k + ' is up ' + pct + '% on your usual' + (partial ? ' so far' : '') });
      else out.push({ tone: 'down', cat: m.k, text: m.k + ' is down ' + pct + '% on your usual' + (partial ? ' so far' : '') });
    }
    if (usual > 0) {
      const d = Math.round((cur.spent - usual) / usual * 100);
      if (Math.abs(d) >= 10) out.push({ tone: d > 0 ? 'up' : 'down', text: 'Spending is ' + (d > 0 ? 'up ' : 'down ') + Math.abs(d) + '% on a usual month' + (partial ? ' at this point' : '') });
      else out.push({ tone: 'flat', text: 'Spending is in line with a usual month' + (partial ? ' so far' : '') });
    }
  }
  let big = null;
  for (const t of txns) if (t.date.slice(0, 7) === ym && t.date.slice(8, 10) <= pad(day) && t.dir === 'out' && t.cat && !NOT_SPEND.has(t.cat) && (!big || t.amt > big.amt)) big = t;
  if (big && cur.spent > 0 && big.amt >= cur.spent * 0.15) out.push({ tone: 'flat', text: 'Biggest spend: ' + fmt(big.amt) + ' at ' + (big.merchant || 'one payee') });
  return out.slice(0, 3);
}

/* ---------- encrypted backup ---------- */
// AES-GCM with a key from your passphrase (PBKDF2, SHA-256). Without the passphrase the file cannot be read.
const subtle = () => (root.crypto && root.crypto.subtle) || (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle);
const b64 = u => { let s = ''; u = new Uint8Array(u); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function keyFrom(pass, salt, iter) {
  const base = await subtle().importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encryptBackup(obj, pass, iter) {
  const salt = root.crypto.getRandomValues(new Uint8Array(16)), iv = root.crypto.getRandomValues(new Uint8Array(12)), it = iter || 250000;
  const key = await keyFrom(pass, salt, it);
  const data = await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { app: 'spendbook', enc: 'aes-256-gcm', kdf: 'pbkdf2-sha256', iter: it, salt: b64(salt), iv: b64(iv), data: b64(data) };
}
async function decryptBackup(file, pass) {
  const key = await keyFrom(pass, unb64(file.salt), file.iter);
  try { return JSON.parse(new TextDecoder().decode(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(file.iv) }, key, unb64(file.data)))); }
  catch (e) { throw new Error('wrong passphrase'); }
}

/* ---------- merging two copies (sync) ---------- */
/* Lists are joined by id. Anything deleted on either side stays deleted (gone holds the ids).
   Where both copies hold the same item, the one edited last wins (its u time), so an edit made on one phone
   survives a later, unrelated change on the other. Items with no u fall back to the copy changed most recently,
   and so do single settings. Your names and accounts keep a log of adds and removals, so a removal sticks. */
function mergeData(a, b) {
  const newer = (b.changedAt || 0) > (a.changedAt || 0) ? b : a, older = newer === a ? b : a;
  const gone = Array.from(new Set([].concat(a.gone || [], b.gone || [])));
  const goneSet = new Set(gone);
  const join = key => {
    const m = new Map();
    for (const x of older[key] || []) if (x && x.id && !goneSet.has(x.id)) m.set(x.id, x);
    for (const x of newer[key] || []) if (x && x.id && !goneSet.has(x.id)) { const o = m.get(x.id); m.set(x.id, o && (o.u || 0) > (x.u || 0) ? o : x); }
    return Array.from(m.values());
  };
  const uniq = arr => Array.from(new Set(arr));
  const accounts = join('accounts'), accIds = new Set(accounts.map(x => x.id));
  const txns = join('txns').filter(t => accIds.has(t.acc));
  // a rule for the same words keeps only the newest copy's version
  const best = new Map(), order = [];
  for (const r of [].concat(newer.rules || [], older.rules || [])) {
    if (!r || !r.id || goneSet.has(r.id)) continue;
    const o = best.get(r.match);
    if (!o) { best.set(r.match, r); order.push(r.match); } else if ((r.u || 0) > (o.u || 0)) best.set(r.match, r);
  }
  // the newest rule is checked first
  const rules = order.map(k => best.get(k)).map((r, i) => [r, i]).sort((x, y) => (y[0].u || 0) - (x[0].u || 0) || x[1] - y[1]).map(x => x[0]);
  const ownLog = Object.assign({}, older.ownLog || {});
  for (const [k, v] of Object.entries(newer.ownLog || {})) if (!ownLog[k] || (v.u || 0) >= (ownLog[k].u || 0)) ownLog[k] = v;
  const keep = pre => v => !(ownLog[pre + v] && ownLog[pre + v].on === false);
  return {
    v: 1, accounts, txns, rules,
    imports: join('imports'),
    maps: Object.assign({}, older.maps || {}, newer.maps || {}),
    own: { names: uniq([].concat((newer.own || {}).names || [], (older.own || {}).names || [])).filter(keep('n:')),
      accts: uniq([].concat((newer.own || {}).accts || [], (older.own || {}).accts || [])).filter(keep('a:')) },
    ownLog,
    budgets: Object.assign({}, newer.budgets || older.budgets || {}),
    hiddenRec: uniq([].concat(newer.hiddenRec || [], older.hiddenRec || [])),
    gone: gone.slice(-5000),
    changedAt: Math.max(a.changedAt || 0, b.changedAt || 0)
  };
}

/* ---------- CSV ---------- */
function parseCSV(textIn) {
  const t = String(textIn).replace(/^﻿/, '');
  const first = t.split(/\r?\n/).slice(0, 30).join('\n');
  const delim = [',', ';', '\t', '|'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.map(r => r.map(x => x.trim()));
}

/* ---------- views ---------- */
// A period on the Spends list: '' any time, 'd30' last 30 days, 'm3' last three months, 'y2026' a year, '2026-12' a month.
// Relative periods count back from `end`, the newest date in the data, so an old statement still shows something.
function periodRange(p, end) {
  if (!p) return null;
  if (/^\d{4}-\d\d$/.test(p)) return [p + '-01', p + '-31'];
  if (/^y\d{4}$/.test(p)) return [p.slice(1) + '-01-01', p.slice(1) + '-12-31'];
  if (!end) return null;
  if (p === 'm3') return [addMonth(end.slice(0, 7), -2) + '-01', end];
  if (p === 'd30') { const d = new Date(end + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 29); return [d.toISOString().slice(0, 10), end]; }
  return null;
}
function inPeriod(date, p, end) { const r = periodRange(p, end); return !r || (date >= r[0] && date <= r[1]); }
// Rolls rows up by payee or category: how many, money out and in, and the last date seen.
function groupTxns(L, by, sort) {
  const m = new Map();
  for (const t of L) {
    const key = by === 'cat' ? (t.cat || '') : (t.mkey || t.merchant || t.desc);
    let g = m.get(key);
    if (!g) m.set(key, g = { key, name: by === 'cat' ? (t.cat || 'Uncategorised') : (t.merchant || t.desc), n: 0, out: 0, inn: 0, last: '' });
    g.n++; if (t.dir === 'in') g.inn = r2(g.inn + t.amt); else g.out = r2(g.out + t.amt);
    if (t.date > g.last) g.last = t.date;
  }
  const G = [...m.values()], big = g => Math.max(g.out, g.inn);
  const by2 = { big: (a, b) => big(b) - big(a), often: (a, b) => b.n - a.n || big(b) - big(a), new: (a, b) => b.last.localeCompare(a.last), az: (a, b) => a.name.localeCompare(b.name) };
  return G.sort(by2[sort] || by2.big);
}

/* ---------- restore ---------- */
// Checks a decrypted backup before it replaces anything, and says what it holds so the person can confirm.
function backupSummary(j) {
  if (!j || j.app !== 'spendbook' || !Array.isArray(j.txns) || !Array.isArray(j.accounts)) return { ok: false, error: 'not a backup' };
  if (!j.txns.every(t => t && t.id && /^\d{4}-\d\d-\d\d$/.test(t.date) && typeof t.amt === 'number' && (t.dir === 'in' || t.dir === 'out'))) return { ok: false, error: 'damaged' };
  const dates = j.txns.map(t => t.date).sort();
  return { ok: true, n: j.txns.length, accounts: j.accounts.length, from: dates[0] || null, to: dates[dates.length - 1] || null, at: j.exportedAt || null };
}

const SB = { CATS, NOT_SPEND, parseDate, parseAmount, roleOf, mapHeader, headerScore, findHeader, sigOf, rowsToTxns, groupLines,
  findLineHeader, pdfTable, pdfLooseLines, checkBalance, merchantOf, categorise, findOwner, isOwn, ownHints, personName, ruleMatches, markDuplicates, findDuplicates, sameDesc, dupKey, monthTotals, parseCSV, ROLES, r2,
  budgetStatus, budgetNotes, suggestBudgets, detectRecurring, insights, addMonth, encryptBackup, decryptBackup, mergeData, backupSummary, periodRange, inPeriod, groupTxns };
if (typeof module === 'object' && module.exports) module.exports = SB; else root.SB = SB;
})(typeof window !== 'undefined' ? window : globalThis);
