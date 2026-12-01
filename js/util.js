/* CekBerkas PPHP — utilitas: angka, terbilang, tanggal, teks */
(function (CB) {
  'use strict';

  // ---------- Terbilang ----------
  const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];

  function terbilang(n) {
    n = Math.floor(Math.abs(Number(n)));
    if (n === 0) return 'nol';
    function t(x) {
      if (x < 12) return SATUAN[x];
      if (x < 20) return SATUAN[x - 10] + ' belas';
      if (x < 100) return SATUAN[Math.floor(x / 10)] + ' puluh' + (x % 10 ? ' ' + t(x % 10) : '');
      if (x < 200) return 'seratus' + (x - 100 ? ' ' + t(x - 100) : '');
      if (x < 1000) return SATUAN[Math.floor(x / 100)] + ' ratus' + (x % 100 ? ' ' + t(x % 100) : '');
      if (x < 2000) return 'seribu' + (x - 1000 ? ' ' + t(x - 1000) : '');
      if (x < 1e6) return t(Math.floor(x / 1000)) + ' ribu' + (x % 1000 ? ' ' + t(x % 1000) : '');
      if (x < 1e9) return t(Math.floor(x / 1e6)) + ' juta' + (x % 1e6 ? ' ' + t(x % 1e6) : '');
      if (x < 1e12) return t(Math.floor(x / 1e9)) + ' miliar' + (x % 1e9 ? ' ' + t(x % 1e9) : '');
      return t(Math.floor(x / 1e12)) + ' triliun' + (x % 1e12 ? ' ' + t(x % 1e12) : '');
    }
    return t(n).replace(/\s+/g, ' ').trim();
  }

  const DIGIT = { satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9 };
  const NUMWORDS = new Set(['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan',
    'sepuluh', 'sebelas', 'belas', 'puluh', 'ratus', 'seratus', 'ribu', 'seribu', 'juta', 'sejuta', 'miliar', 'milyar',
    'triliun', 'trilyun', 'se']);

  function isNumWord(w) { return NUMWORDS.has(String(w).toLowerCase()); }

  /** Ubah kata bilangan Indonesia → angka. Kembalikan null jika tidak ada kata bilangan. */
  function parseTerbilang(str) {
    const toks = String(str).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
    let total = 0, h = 0, d = 0, seen = false;
    const big = { ribu: 1e3, juta: 1e6, miliar: 1e9, milyar: 1e9, triliun: 1e12, trilyun: 1e12 };
    for (const w of toks) {
      if (w === 'rupiah' || w === 'koma') continue;
      if (!isNumWord(w)) return null;
      seen = true;
      if (DIGIT[w] !== undefined) { d = DIGIT[w]; continue; }
      switch (w) {
        case 'nol': break;
        case 'sepuluh': h += 10; break;
        case 'sebelas': h += 11; break;
        case 'belas': h += 10 + d; d = 0; break;
        case 'puluh': h += d * 10; d = 0; break;
        case 'ratus': h += d * 100; d = 0; break;
        case 'seratus': h += 100; break;
        case 'seribu': total += 1000; break;
        case 'sejuta': total += 1e6; break;
        case 'se': d = 1; break;
        default:
          if (big[w]) { const chunk = h + d || 1; total += chunk * big[w]; h = 0; d = 0; }
      }
    }
    if (!seen) return null;
    return total + h + d;
  }

  // ---------- Uang ----------
  /** "37.000.000,-" → 37000000 ; "1.234,50" → 1234.5 ; "1,234,567.00" → 1234567 */
  function parseMoney(s) {
    if (s == null) return null;
    let x = String(s).replace(/rp\.?/ig, '').replace(/[\s ]/g, '').replace(/,-+$|-+$|,?=+$/g, '');
    x = x.replace(/^[.,]+/, '');
    if (!/\d/.test(x)) return null;
    if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(x)) x = x.replace(/,/g, ''); // gaya Inggris
    else {
      x = x.replace(/\.(?=\d{3}(\D|$))/g, ''); // titik ribuan
      x = x.replace(/,(\d{1,2})$/, '.$1').replace(/,/g, '');
    }
    const v = parseFloat(x);
    return isNaN(v) ? null : v;
  }

  function rupiah(n) {
    if (n == null || isNaN(n)) return '-';
    const neg = n < 0; n = Math.abs(n);
    const [i, f] = Number(n).toFixed(2).split('.');
    const s = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (neg ? '-' : '') + 'Rp ' + s + (f !== '00' ? ',' + f : '');
  }

  function angka(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

  // ---------- Tanggal ----------
  const BULAN = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];
  const BULAN_ALIAS = {
    jan: 1, januari: 1, feb: 2, februari: 2, pebruari: 2, mar: 3, maret: 3, apr: 4, april: 4, mei: 5, jun: 6, juni: 6,
    jul: 7, juli: 7, agu: 8, agt: 8, ags: 8, agustus: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10,
    nov: 11, nop: 11, november: 11, nopember: 11, des: 12, desember: 12
  };
  const HARI = ['minggu', 'senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu'];
  const ROMAWI = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

  function monthNum(w) { return BULAN_ALIAS[String(w).toLowerCase().replace(/[^a-z]/g, '')] || null; }
  function hariNum(w) {
    const x = String(w).toLowerCase().replace(/[^a-z]/g, '');
    const i = HARI.indexOf(x === 'ahad' ? 'minggu' : x);
    return i < 0 ? null : i;
  }
  function mkDate(y, m, d) {
    if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const t = new Date(Date.UTC(y, m - 1, d));
    if (t.getUTCMonth() !== m - 1) return null; // 31 Februari dll
    return t;
  }
  function fmtDate(dt) {
    if (!dt) return '-';
    return dt.getUTCDate() + ' ' + cap(BULAN[dt.getUTCMonth()]) + ' ' + dt.getUTCFullYear();
  }
  function fmtHari(dt) { return dt ? cap(HARI[dt.getUTCDay()]) : '-'; }
  function daysBetween(a, b) { return Math.round((b - a) / 864e5); }
  function addDays(a, n) { return new Date(a.getTime() + n * 864e5); }

  const RE_DATE_TXT = /\b(\d{1,2})\s+([A-Za-z]{3,10})\.?\s+(\d{4})\b/g;
  /** Semua tanggal "16 Desember 2026" / "16-12-2026" di teks */
  function findDates(text) {
    const out = [];
    let m;
    RE_DATE_TXT.lastIndex = 0;
    while ((m = RE_DATE_TXT.exec(text))) {
      const mo = monthNum(m[2]);
      if (!mo) continue;
      const dt = mkDate(+m[3], mo, +m[1]);
      if (dt) out.push({ date: dt, raw: m[0], index: m.index });
    }
    const re2 = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/g;
    while ((m = re2.exec(text))) {
      const dt = mkDate(+m[3], +m[2], +m[1]);
      if (dt) out.push({ date: dt, raw: m[0], index: m.index });
    }
    return out.sort((a, b) => a.index - b.index);
  }
  function parseDate(s) { const r = findDates(s); return r.length ? r[0].date : null; }

  // ---------- Teks ----------
  function cap(s) { return String(s).replace(/\b\w/g, c => c.toUpperCase()); }
  function norm(s) { return String(s || '').replace(/[ \t]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function normKey(s) { return norm(s).toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim(); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function snippet(text, idx, len) {
    text = String(text); len = len || 70;
    if (idx == null || idx < 0) return norm(text).slice(0, len * 2);
    const a = Math.max(0, idx - len), b = Math.min(text.length, idx + len);
    return (a > 0 ? '…' : '') + norm(text.slice(a, b)) + (b < text.length ? '…' : '');
  }
  function uniq(arr) { return Array.from(new Set(arr)); }
  function approxEq(a, b, tol) { return Math.abs(a - b) <= (tol == null ? 1 : tol); }

  /** Jarak Levenshtein sederhana (untuk deteksi salah ketik) */
  function lev(a, b) {
    a = a.toLowerCase(); b = b.toLowerCase();
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > 2) return 9;
    const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return dp[m][n];
  }

  CB.util = {
    terbilang, parseTerbilang, isNumWord, parseMoney, rupiah, angka,
    BULAN, HARI, ROMAWI, monthNum, hariNum, mkDate, fmtDate, fmtHari, daysBetween, addDays, findDates, parseDate,
    cap, norm, normKey, esc, snippet, uniq, approxEq, lev
  };
})(globalThis.CB = globalThis.CB || {});
