/* CekBerkas PPHP — aturan pemeriksaan */
(function (CB) {
  'use strict';
  const U = CB.util, M = CB.model;

  const DEFAULT_SETTINGS = {
    ppnTarif: 12, ppnDppFaktor: '11/12', pph22: 1.5, pph23: 2, pbjt: 10,
    materaiBatas: 5000000, dendaPermil: 1,
    ssh: [
      // { kw: 'nasi box', max: 50000, satuan: 'pax' }  ← diisi sendiri di Pengaturan
    ],
  };

  // ---------- konteks & pencatatan temuan ----------
  function makeCtx(docs, category, settings) {
    const ctx = {
      docs, category, cat: M.CAT_BY_ID[category], settings: Object.assign({}, DEFAULT_SETTINGS, settings || {}),
      facts: {}, findings: [], passes: [], _keys: {}, rincian: [], rincianRows: new Set(), rincianLines: new Set(), persons: [],
    };
    const srcOf = {}; docs.forEach(d => { srcOf[d.label] = d.source; });
    const allOcr = docs.length && docs.every(d => d.source === 'ocr');
    ctx.add = (sev, group, title, detail, refs) => {
      refs = (refs || []).filter(Boolean);
      // temuan yang hanya bersumber dari foto bisa saja salah baca OCR → "perlu dicek", bukan "salah"
      if (sev === 'error' && (refs.length ? refs.some(r => srcOf[r.doc] === 'ocr') : allOcr)) {
        sev = 'warn';
        detail = (detail || '') + ' (Dibaca dari foto: cocokkan dulu dengan kertasnya, bisa jadi salah baca.)';
      }
      const key = sev + '|' + title + '|' + (detail || '');
      if (ctx._keys[key]) {
        const f = ctx._keys[key];
        refs.forEach(r => { if (!f.refs.some(x => x.doc === r.doc && x.text === r.text)) f.refs.push(r); });
        return f;
      }
      const f = { sev, group, title, detail: detail || '', refs };
      ctx._keys[key] = f;
      ctx.findings.push(f);
      return f;
    };
    ctx.pass = (group, title, detail) => ctx.passes.push({ sev: 'ok', group, title, detail: detail || '' });
    return ctx;
  }
  function inRincian(ctx, d, l) {
    return l.row >= 0 ? ctx.rincianRows.has(d.idx + ':' + l.block + ':' + l.row) : ctx.rincianLines.has(d.idx + ':' + d.lines.indexOf(l));
  }
  function ref(doc, text, idx) {
    const t = U.snippet(text, idx, 80).replace(/(\s*\/\s*){2,}/g, ' / ').replace(/(\s*\|\s*){2,}/g, ' | ').replace(/^(…?)\s*[/|]\s*/, '$1').replace(/\s*[/|]\s*(…?)$/, '$1');
    const r = { doc: doc.label, docIdx: doc.idx, text: t };
    const loc = locate(doc, text, idx);
    if (loc) r.loc = loc;
    return r;
  }
  // cari baris asal teks → posisi di foto/halaman PDF (untuk dibuka saat temuan diklik)
  const squash = t => String(t).toLowerCase().replace(/[\s|\t…]+/g, '');
  function locate(doc, text, idx) {
    if (!doc || !doc.lines || !doc.blocks) return null;
    const tries = [squash(text)];
    const parts = String(text).split(' — ');
    if (parts.length > 1) tries.push(squash(parts[parts.length - 1]).slice(0, 25));
    if (idx != null) tries.push(squash(String(text).slice(Math.max(0, idx - 5), idx + 20)));
    for (const key of tries) {
      if (key.length < 4) continue;
      let hit = doc.lines.find(l => squash(l.text) === key);
      if (!hit && key.length >= 8) hit = doc.lines.find(l => { const lk = squash(l.text); return lk.includes(key) || (lk.length >= 8 && key.includes(lk)); });
      const b = hit && doc.blocks[hit.block];
      if (b && b.loc && b.loc.b && b.file) return { file: b.file, p: b.loc.p, b: b.loc.b.map(v => Math.round(v * 1000) / 1000) };
    }
    return null;
  }
  function plain(t) { return String(t).replace(/\s*\|\s*/g, ' | ').replace(/[\t ]+/g, ' '); }
  function flat(t) { return String(t).replace(/\s*[|]\s*/g, ' ').replace(/\s+\/\s+/g, ' ').replace(/[\t ]+/g, ' ').replace(/\s+/g, ' '); }
  const docsOf = (ctx, ...types) => ctx.docs.filter(d => types.includes(d.type));
  const refDoc = (ctx) => docsOf(ctx, 'KONTRAK', 'SPK', 'SP')[0] || null;
  const MONTHS_RE = '(januari|februari|pebruari|maret|april|mei|juni|juli|agustus|september|oktober|nopember|november|desember)';

  // ===================== 1. KELENGKAPAN =====================
  function rKelengkapan(ctx) {
    const have = new Set(ctx.docs.map(d => d.type).filter(Boolean));
    const cat = ctx.cat;
    cat.required.forEach(group => {
      if (!group.some(t => have.has(t))) {
        ctx.add('warn', 'Kelengkapan', `Dokumen ${group.map(t => M.shortName(t)).join(' / ')} tidak ditemukan`,
          'Dokumen ini wajib untuk ' + cat.name + '. Jika ada di file lain, upload sekalian agar bisa dicocokkan.');
      }
    });
    const miss = cat.recommended.filter(t => !have.has(t));
    if (miss.length) ctx.add('info', 'Kelengkapan', 'Dokumen pendukung yang belum ada: ' + miss.map(M.shortName).join(', '),
      'Biasanya dilampirkan untuk ' + cat.name + '. Abaikan bila memang disimpan terpisah.');
    const unknown = ctx.docs.filter(d => !d.type);
    if (unknown.length) ctx.add('info', 'Kelengkapan', 'Ada bagian yang jenis dokumennya tidak dikenali',
      'Bagian ini tetap ikut dicek, tetapi tidak bisa dibandingkan per jenis dokumen. Pastikan judul dokumen tertulis jelas.',
      unknown.map(d => ref(d, d.lines.slice(0, 3).map(l => l.text).join(' '))));
    const found = ctx.docs.filter(d => d.type).map(d => d.label);
    if (found.length) ctx.pass('Kelengkapan', `${found.length} dokumen dikenali`, found.join(', '));
  }

  // ===================== 2. RINCIAN (volume × harga) =====================
  function rRincian(ctx) {
    ctx.docs.forEach(doc => {
      const tables = doc.source === 'docx' ? M.rincianTables(doc) : M.rincianFromLines(doc);
      tables.forEach(t => {
        ctx.rincian.push(t);
        if (t.fromText) {
          t.items.forEach(it => ctx.rincianLines.add(doc.idx + ':' + it.line));
          t.totals.forEach(tt => ctx.rincianLines.add(doc.idx + ':' + tt.line));
          if (t.terbilang) ctx.rincianLines.add(doc.idx + ':' + t.terbilang.row);
          return;
        }
        t.items.forEach(it => ctx.rincianRows.add(doc.idx + ':' + t.block + ':' + it.row));
        t.totals.forEach(tt => ctx.rincianRows.add(doc.idx + ':' + t.block + ':' + tt.row));
        if (t.terbilang) ctx.rincianRows.add(doc.idx + ':' + t.block + ':' + t.terbilang.row);
      });
    });

    ctx.rincian.forEach(t => {
      const doc = t.doc;
      // baris hasil baca PDF/foto yang tidak masuk akal (mis. "8 × 2.025 = 26") bukan baris rincian sungguhan
      if (t.fromText) t.items = t.items.filter(it => {
        if (it.jumlah == null || it.jumlah < 1000) return false;
        const h = it.harga.filter(x => x != null);
        if (it.vols.length === 1 && h.length === 1 && it.vols[0]) { const r = it.jumlah / (it.vols[0] * h[0]); return r > 0.33 && r < 3; }
        return true;
      });
      let okRows = 0, sum = 0, sumOk = true;
      t.items.forEach(it => {
        const where = [it.no && 'No. ' + it.no, it.tanggal, it.lokasi].filter(Boolean).join(', ');
        const rowText = [where, it.uraian.join(' + ')].filter(Boolean).join(' — ');
        // harga kosong
        it.harga.forEach((h, i) => {
          if (h == null || h === 0) {
            ctx.add('error', 'Nilai & Perhitungan', 'Harga satuan kosong',
              `Harga untuk "${it.uraian[i] || it.uraian[0] || 'item'}" tidak terisi (tertulis "${it.hargaRaw[i] || ''}").`,
              [ref(doc, rowText)]);
          }
        });
        if (it.jumlah == null) { sumOk = false; ctx.add('warn', 'Nilai & Perhitungan', 'Jumlah (Rp) pada baris rincian kosong', '', [ref(doc, rowText)]); return; }
        sum += it.jumlah;
        const hs = it.harga.filter(h => h != null);
        if (!hs.length) return;
        let exp;
        if (it.vols.length > 1 && it.vols.length === it.harga.length) exp = it.vols.reduce((s, v, i) => s + (v || 0) * (it.harga[i] || 0), 0);
        else exp = (it.vols[0] || 0) * hs.reduce((a, b) => a + b, 0) * (it.malam || 1);
        if (hs.length < it.harga.length) {
          // ada harga kosong → tunjukkan berapa seharusnya
          const known = (it.vols[0] || 0) * hs.reduce((a, b) => a + b, 0);
          if (it.jumlah > known && it.vols[0]) {
            const missing = (it.jumlah - known) / it.vols[0];
            const f = ctx._keys[`error|Harga satuan kosong|Harga untuk "${it.uraian[it.harga.findIndex(h => h == null)] || ''}" tidak terisi (tertulis "${it.hargaRaw[it.harga.findIndex(h => h == null)] || ''}").`];
            if (f && !/seharusnya/i.test(f.detail)) f.detail += ` Dari jumlah ${U.rupiah(it.jumlah)}, seharusnya ${U.rupiah(missing)}.`;
          }
          return;
        }
        if (!U.approxEq(exp, it.jumlah, 1)) {
          ctx.add('error', 'Nilai & Perhitungan', 'Perhitungan baris rincian salah',
            `${it.vols.join('/')} × ${it.harga.map(U.angka).join(' + ')}${it.malam ? ' × ' + it.malam : ''} = ${U.rupiah(exp)}, tetapi tertulis ${U.rupiah(it.jumlah)} (selisih ${U.rupiah(it.jumlah - exp)}).`,
            [ref(doc, rowText)]);
        } else okRows++;
      });
      // total
      let lastTotal = null, addTax = 0;
      t.totals.forEach(tt => {
        const L = tt.label;
        if (/PPN|PBJT|PAJAK RESTORAN|PAJAK HOTEL/.test(L) && !/TOTAL|JUMLAH/.test(L)) { addTax += tt.value; ctx.facts.taxRows = (ctx.facts.taxRows || []).concat([{ doc, label: L, value: tt.value, base: sum }]); return; }
        if (/PPH|POTONGAN|DISKON/.test(L)) { ctx.facts.taxRows = (ctx.facts.taxRows || []).concat([{ doc, label: L, value: tt.value, base: sum }]); return; }
        if (/DPP/.test(L)) { ctx.facts.dpp = tt.value; return; }
        if (!sumOk) { lastTotal = tt.value; return; }
        if (U.approxEq(tt.value, sum, 1) || U.approxEq(tt.value, sum + addTax, 1)) {
          lastTotal = tt.value;
        } else {
          ctx.add(t.fromText ? 'warn' : 'error', 'Nilai & Perhitungan', 'Total rincian tidak sama dengan jumlah baris',
            `Penjumlahan semua baris = ${U.rupiah(sum)}${addTax ? ' (+ pajak ' + U.rupiah(addTax) + ' = ' + U.rupiah(sum + addTax) + ')' : ''}, tetapi baris "${U.cap(L.toLowerCase())}" tertulis ${U.rupiah(tt.value)}.` +
            (t.fromText ? ' (Dari PDF/foto: mungkin ada baris yang tidak terbaca — cek "Lihat teks".)' : ''),
            [ref(doc, L + ' ' + U.angka(tt.value))]);
          lastTotal = tt.value;
        }
      });
      if (lastTotal == null && t.items.length && sumOk && !t.fromText) lastTotal = sum;
      t.total = lastTotal; t.sum = sum;
      // terbilang
      if (t.terbilang && lastTotal != null) {
        const v = U.parseTerbilang(t.terbilang.text);
        if (v == null) ctx.add('warn', 'Nilai & Perhitungan', 'Terbilang tidak bisa dibaca', `"${t.terbilang.text}"`, [ref(doc, t.terbilang.text)]);
        else if (!U.approxEq(v, lastTotal, 1)) ctx.add('error', 'Nilai & Perhitungan', 'Terbilang tidak sesuai angka total',
          `Total ${U.rupiah(lastTotal)}, terbilang "${U.norm(t.terbilang.text)}" = ${U.rupiah(v)}. Seharusnya "${U.cap(U.terbilang(lastTotal))} Rupiah".`, [ref(doc, t.terbilang.text)]);
      }
      if (okRows) ctx.pass('Nilai & Perhitungan', `Rincian ${doc.label}: ${okRows} baris benar`, `Total ${U.rupiah(lastTotal)}${t.terbilang ? ', terbilang sesuai' : ''}`);
    });

    // nilai kontrak acuan
    const rd = refDoc(ctx);
    const rt = ctx.rincian.find(t => rd && t.doc === rd && t.total) || ctx.rincian.find(t => t.total);
    if (rt) { ctx.facts.nilai = rt.total; ctx.facts.nilaiFrom = rt.doc.label; ctx.facts.refTable = rt; }
  }

  // ===================== 3. Bandingkan rincian antar dokumen =====================
  function rRincianCompare(ctx) {
    const base = ctx.facts.refTable;
    if (!base) return;
    const key = it => U.normKey(it.uraian.join(' ')) + '|' + U.normKey(it.lokasi) + '|' + U.normKey(it.tanggal);
    const key2 = it => U.normKey(it.uraian.join(' '));
    const bmap = new Map(); base.items.forEach(it => { bmap.set(key(it), it); if (!bmap.has(key2(it))) bmap.set(key2(it), it); });
    ctx.rincian.filter(t => t !== base && !['PENAWARAN', 'BA_NEGOSIASI', 'ADDENDUM', 'HPS'].includes(t.doc.type)).forEach(t => {
      let same = 0;
      const matched = new Set();
      t.items.forEach(it => {
        let b = bmap.get(key(it)) || bmap.get(key2(it));
        if (!b) {
          // nama item ditulis lebih panjang/pendek (mis. "Lemo Hotel - Fullday Meeting Package - Belanja Sewa Hotel …" vs "Belanja Sewa Hotel …")
          const k = key2(it), free = base.items.filter(x => !matched.has(x));
          b = free.find(x => { const kx = key2(x); return Math.min(k.length, kx.length) >= 10 && (k.includes(kx) || kx.includes(k)); })
            || (free.length === 1 && t.items.length === 1 && base.items.length === 1 && it.jumlah === free[0].jumlah ? free[0] : null);
        }
        const label = [it.tanggal, it.lokasi, it.uraian.join(' + ')].filter(Boolean).join(' — ');
        if (!b) {
          ctx.add('warn', 'Konsistensi Antar Dokumen', `Item di ${t.doc.label} tidak ada di ${base.doc.label}`, label, [ref(t.doc, label)]);
          return;
        }
        matched.add(b);
        const diffs = [];
        if (String(it.vols) !== String(b.vols)) diffs.push(`volume ${it.vols.join('/')} ≠ ${b.vols.join('/')}`);
        if (JSON.stringify(it.harga) !== JSON.stringify(b.harga)) diffs.push(`harga ${it.hargaRaw.join(' + ')} ≠ ${b.hargaRaw.join(' + ')}`);
        if (it.jumlah !== b.jumlah) diffs.push(`jumlah ${U.angka(it.jumlah || 0)} ≠ ${U.angka(b.jumlah || 0)}`);
        if (diffs.length) ctx.add('error', 'Konsistensi Antar Dokumen', `Rincian ${t.doc.label} berbeda dengan ${base.doc.label}`, label + ': ' + diffs.join('; '), [ref(t.doc, label)]);
        else same++;
      });
      if (t.items.length >= base.items.length / 2) {
        base.items.filter(b => !matched.has(b)).forEach(b => {
          const label = [b.tanggal, b.lokasi, b.uraian.join(' + ')].filter(Boolean).join(' — ');
          ctx.add('warn', 'Konsistensi Antar Dokumen', `Item di ${base.doc.label} tidak ada di ${t.doc.label}`, label, [ref(t.doc, label)]);
        });
      }
      if (same === t.items.length && t.items.length === base.items.length)
        ctx.pass('Konsistensi Antar Dokumen', `Rincian ${t.doc.label} sama dengan ${base.doc.label}`, `${same} baris identik`);
    });
  }


  // ===================== 3b. Addendum, HPS, penawaran, pagu =====================
  function amountsOfDoc(d) {
    const out = [];
    d.lines.forEach(l => { const t = flat(l.text); amountsInLine(t).forEach(a => out.push(Object.assign(a, { t }))); terbilangRupiah(t).forEach(a => out.push({ value: a.value, index: a.index, t, raw: a.phrase })); });
    return out;
  }
  function labeledAmount(ctx, re, docFilter) {
    // cari nilai Rp yang didahului label tertentu, mis. "HPS", "harga penawaran"
    for (const d of ctx.docs) {
      if (docFilter && !docFilter(d)) continue;
      for (const l of d.lines) {
        const t = flat(l.text);
        const m = t.match(re);
        if (!m) continue;
        const am = amountsInLine(t.slice(m.index)).filter(a => a.value >= 100000);
        if (am.length) return { value: am[0].value, d, t, idx: m.index };
      }
    }
    return null;
  }

  function rKontrakNilai(ctx) {
    // nilai kontrak awal bila belum ada tabel rincian
    if (!ctx.facts.nilai) {
      const rd = refDoc(ctx);
      const lab = rd && labeledAmount(ctx, /(nilai|harga)\s+(kontrak|pesanan|sp|spk|pekerjaan)|jumlah\s+harga|total/i, d => d === rd);
      if (lab) { ctx.facts.nilai = lab.value; ctx.facts.nilaiFrom = rd.label; }
      else {
        const counts = {};
        ctx.docs.filter(d => !['PENAWARAN', 'BA_NEGOSIASI', 'HPS', 'ADDENDUM'].includes(d.type))
          .forEach(d => d.lines.forEach(l => amountsInLine(flat(l.text)).forEach(a => { if (a.value >= 100000) counts[a.value] = (counts[a.value] || 0) + 1; })));
        const best = Object.entries(counts).sort((x, y) => y[1] - x[1])[0];
        if (best) { ctx.facts.nilai = +best[0]; ctx.facts.nilaiFrom = 'nilai yang paling sering muncul'; }
      }
    }
    // --- Addendum / CCO ---
    const adds = docsOf(ctx, 'ADDENDUM');
    if (adds.length) {
      const N0 = ctx.facts.nilai;
      let NA = null;
      const ad = adds[adds.length - 1];
      const lab = labeledAmount(ctx, /(menjadi|setelah\s+(addendum|adendum|perubahan|amandemen)|nilai\s+(kontrak\s+)?(baru|akhir|setelah)|total\s+nilai\s+kontrak)/i, d => d === ad);
      if (lab) NA = lab.value;
      else {
        const t = ctx.rincian.find(x => x.doc === ad && x.total);
        if (t) NA = t.total;
        else {
          const vals = U.uniq(amountsOfDoc(ad).map(a => a.value).filter(v => v >= 1000000 && !(N0 && U.approxEq(v, N0, 1))));
          if (vals.length === 1) NA = vals[0];
        }
      }
      if (NA && N0 && !U.approxEq(NA, N0, 1)) {
        ctx.facts.nilaiAwal = N0; ctx.facts.nilai = NA; ctx.facts.nilaiFrom = ad.label;
        const pct = (NA - N0) / N0 * 100;
        ctx.pass('Addendum', 'Perubahan nilai kontrak lewat addendum', `${U.rupiah(N0)} → ${U.rupiah(NA)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`);
        if (pct > 10 + 1e-9) ctx.add('error', 'Addendum', 'Tambahan nilai addendum melebihi 10% nilai kontrak awal',
          `Naik ${pct.toFixed(2)}% (${U.rupiah(NA - N0)}). Penambahan pekerjaan dibatasi paling tinggi 10% dari harga dalam kontrak awal.`, [ref(ad, lab ? lab.t : ad.label)]);
      } else if (!NA) ctx.add('info', 'Addendum', 'Nilai baru di addendum tidak terbaca',
        'Pastikan addendum menyebut "nilai kontrak menjadi Rp …". Bila addendum hanya mengubah waktu, abaikan catatan ini.', [ref(ad, ad.label)]);
      if (!/(alasan|pertimbangan|karena|dikarenakan|berdasarkan|justifikasi)/i.test(ad.text))
        ctx.add('info', 'Addendum', 'Alasan perubahan kontrak tidak terlihat', 'Addendum sebaiknya memuat dasar/alasan perubahan (mis. BA hasil pemeriksaan lapangan / justifikasi teknis).', [ref(ad, ad.label)]);
    }

    // --- HPS, penawaran, negosiasi, pagu ---
    const N = ctx.facts.nilaiAwal || ctx.facts.nilai;
    if (!N) return;
    const hps = labeledAmount(ctx, /\b(HPS|harga perkiraan sendiri|owner.?s? estimate)\b/i);
    const penDoc = docsOf(ctx, 'PENAWARAN')[0];
    let pen = labeledAmount(ctx, /(harga|nilai|total)\s+penawaran/i);
    if (!pen && penDoc) {
      const t = ctx.rincian.find(x => x.doc === penDoc && x.total);
      if (t) pen = { value: t.total, d: penDoc, t: 'Total penawaran ' + U.angka(t.total) };
      else { const a = amountsOfDoc(penDoc).sort((x, y) => y.value - x.value)[0]; if (a) pen = { value: a.value, d: penDoc, t: a.t, idx: a.index }; }
    }
    const nego = labeledAmount(ctx, /(harga|nilai)\s+(hasil\s+)?(negosiasi|kesepakatan|terkoreksi)/i);
    const pagu = labeledAmount(ctx, /\bpagu\b/i);
    const cmp = (a, aName, b, bName, sev, why) => {
      if (!a || !b) return;
      if (a.value > b.value + 1) ctx.add(sev, 'Nilai & Perhitungan', `${aName} melebihi ${bName}`,
        `${aName} ${U.rupiah(a.value)} > ${bName} ${U.rupiah(b.value)}. ${why}`, [a.d ? ref(a.d, a.t, a.idx) : null, b.d ? ref(b.d, b.t, b.idx) : null]);
      else ctx.pass('Nilai & Perhitungan', `${aName} tidak melebihi ${bName}`, `${U.rupiah(a.value)} ≤ ${U.rupiah(b.value)}`);
    };
    const K = { value: N };
    cmp(K, 'Nilai kontrak', hps, 'HPS', 'error', 'Nilai kontrak tidak boleh melebihi HPS.');
    cmp(pen, 'Harga penawaran', hps, 'HPS', 'error', 'Penawaran di atas HPS seharusnya dinyatakan gugur.');
    cmp(K, 'Nilai kontrak', pen, 'harga penawaran', 'error', 'Negosiasi hanya boleh menurunkan harga, bukan menaikkan.');
    cmp(K, 'Nilai kontrak', pagu, 'pagu anggaran', 'error', 'Nilai kontrak tidak boleh melebihi pagu.');
    if (nego && !U.approxEq(nego.value, N, 1)) ctx.add('error', 'Nilai & Perhitungan', 'Nilai kontrak berbeda dengan harga hasil negosiasi',
      `Hasil negosiasi ${U.rupiah(nego.value)}, nilai kontrak ${U.rupiah(N)}.`, [ref(nego.d, nego.t, nego.idx)]);
    if (hps) ctx.facts.hps = hps.value;
    if (pen) ctx.facts.penawaran = pen.value;

    // harga satuan kontrak vs penawaran per item
    const base = ctx.facts.refTable;
    const pt = penDoc && ctx.rincian.find(x => x.doc === penDoc);
    if (base && pt) {
      const pm = new Map(pt.items.map(it => [U.normKey(it.uraian.join(' ')), it]));
      base.items.forEach(it => {
        const p = pm.get(U.normKey(it.uraian.join(' ')));
        if (!p) return;
        it.harga.forEach((h, i) => {
          if (h != null && p.harga[i] != null && h > p.harga[i]) ctx.add('error', 'Nilai & Perhitungan', 'Harga satuan kontrak lebih tinggi dari penawaran',
            `"${it.uraian[i] || it.uraian[0]}": kontrak ${U.rupiah(h)}, penawaran ${U.rupiah(p.harga[i])}.`, [ref(base.doc, it.uraian.join(' '))]);
        });
      });
    }
  }

  // ===================== 3c. Tabel spesifikasi vs rincian =====================
  function rSpesifikasi(ctx) {
    const base = ctx.facts.refTable;
    if (!base) return;
    let ok = 0;
    base.doc.blocks.forEach(b => {
      if (b.kind !== 't' || !b.rows.length) return;
      const hdr = b.rows[0].map(c => U.normKey(c || ''));
      const iu = hdr.findIndex(h => /URAIAN|PAKET|BARANG|ITEM|JENIS/.test(h));
      const ih = hdr.findIndex(h => /HARGA/.test(h));
      if (iu < 0 || ih < 0 || hdr.some(h => /^VOL|VOLUME|QTY|KUANTITAS/.test(h))) return;
      b.rows.slice(1).forEach(r => {
        const name = U.normKey(r[iu] || ''), price = U.parseMoney(r[ih] || '');
        if (!name || price == null) return;
        base.items.forEach(it => it.uraian.forEach((u, i) => {
          const k = U.normKey(u);
          if (!(k.startsWith(name) || name.startsWith(k))) return;
          const h = it.harga[i] != null ? it.harga[i] : null;
          if (h == null) return;
          if (!U.approxEq(h, price, 0)) ctx.add('error', 'Konsistensi Antar Dokumen', 'Harga di tabel spesifikasi berbeda dengan rincian',
            `"${U.norm(r[iu])}": spesifikasi ${U.rupiah(price)}, rincian ${U.rupiah(h)}.`, [ref(base.doc, U.norm(r[iu]) + ' ' + U.angka(price))]);
          else ok++;
        }));
      });
    });
    if (ok) ctx.pass('Konsistensi Antar Dokumen', 'Harga tabel spesifikasi sama dengan rincian', `${ok} harga dicocokkan`);
  }

  // ===================== 4. Nilai uang konsisten =====================
  const EXCL_CTX = /(ppn|pph|pajak|pbjt|dpp|denda|potongan|diskon|harga satuan|uang muka|termin|retensi|jaminan|pagu|anggaran|hps|owner estimate|per (orang|pax|box|unit|malam)|\bsaldo\b)/i;

  function amountsInLine(text) {
    const out = [];
    const t = text;
    let m;
    const re = /Rp\.?\s*[.]?\s*(\d{1,3}(?:[.]\d{3})+|\d{4,})(?:,\d{2})?/gi;
    while ((m = re.exec(t))) out.push({ value: U.parseMoney(m[1]), index: m.index, raw: m[0] });
    const re2 = /(nilai kuitansi|nilai kontrak|nilai pencairan|harga kontrak|harga pencairan|nilai sp|nilai spk|jumlah uang|nilai pekerjaan|nilai tagihan|total tagihan)\s*[:|]*\s*(?:Rp\.?\s*)?(\d{1,3}(?:\.\d{3})+)/gi;
    while ((m = re2.exec(t))) if (!out.some(o => Math.abs(o.index - m.index) < m[0].length)) out.push({ value: U.parseMoney(m[2]), index: m.index, raw: m[0] });
    return out;
  }

  function terbilangRupiah(text) {
    // cari frasa "... rupiah" yang berisi kata bilangan
    const out = [];
    const toks = [];
    const re = /[A-Za-z]+/g; let m;
    while ((m = re.exec(text))) toks.push({ w: m[0].toLowerCase(), i: m.index });
    toks.forEach((tk, k) => {
      if (tk.w !== 'rupiah') return;
      let j = k - 1; while (j >= 0 && U.isNumWord(toks[j].w)) j--;
      if (j === k - 1) return;
      const phrase = toks.slice(j + 1, k).map(x => x.w).join(' ');
      const v = U.parseTerbilang(phrase);
      if (v != null) out.push({ value: v, index: toks[j + 1].i, phrase });
    });
    return out;
  }

  function rNilai(ctx) {
    // nilai acuan: dari tabel rincian dokumen kontrak/SP, atau nilai Rp yang paling sering muncul
    const counts = {};
    ctx.docs.forEach(d => d.lines.forEach(l => amountsInLine(l.text).forEach(a => { if (a.value >= 100000) counts[a.value] = (counts[a.value] || 0) + 1; })));
    if (!ctx.facts.nilai) {
      const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
      if (best) { ctx.facts.nilai = +best[0]; ctx.facts.nilaiFrom = 'nilai yang paling sering muncul'; }
    }
    if (ctx.facts.nilai && !ctx.facts.nilaiAwal) {
      const docsWith = {};
      ctx.docs.forEach(d => d.lines.forEach(l => {
        if (inRincian(ctx, d, l) || ['PENAWARAN', 'BA_NEGOSIASI', 'HPS'].includes(d.type)) return;
        const t = flat(l.text);
        amountsInLine(t).concat(terbilangRupiah(t)).forEach(a => { if (a.value >= 1000000) (docsWith[a.value] = docsWith[a.value] || new Set()).add(d.idx); });
      }));
      const cur = docsWith[ctx.facts.nilai] ? docsWith[ctx.facts.nilai].size : 0;
      const best = Object.entries(docsWith).sort((a, b) => b[1].size - a[1].size)[0];
      if (best && +best[0] !== ctx.facts.nilai && best[1].size >= 2 && cur === 0) {
        ctx.add('warn', 'Nilai & Perhitungan', 'Total tabel rincian berbeda dengan nilai di dokumen lain',
          `Total rincian ${ctx.facts.nilaiFrom} terbaca ${U.rupiah(ctx.facts.nilai)}, sedangkan ${best[1].size} dokumen menulis ${U.rupiah(+best[0])}. Nilai acuan memakai ${U.rupiah(+best[0])}; periksa tabel rinciannya.`);
        ctx.facts.nilai = +best[0]; ctx.facts.nilaiFrom = 'nilai yang konsisten di ' + best[1].size + ' dokumen';
      }
    }
    const N = ctx.facts.nilai;
    if (!N) return;
    const N0 = ctx.facts.nilaiAwal; // nilai sebelum addendum
    const add = ctx.docs.find(x => x.type === 'ADDENDUM');
    const SKIP = ['PENAWARAN', 'BA_NEGOSIASI', 'HPS', 'ADDENDUM'];
    const AFTER = ['BAPHP', 'BAST', 'BAP', 'KUITANSI', 'INVOICE', 'PERMOHONAN', 'RESUME'];
    const okDocs = new Set();
    ctx.docs.forEach(d => d.lines.forEach(l => {
      if (SKIP.includes(d.type)) return;
      if (inRincian(ctx, d, l)) return;
      const t = flat(l.text);
      const seen = new Set();
      const check = (v, idx, how) => {
        if (v == null || v < 1000000 || seen.has(v)) return;
        seen.add(v);
        if (U.approxEq(v, N, 1)) { okDocs.add(d.label); return; }
        const around = t.slice(Math.max(0, idx - 70), idx);
        if (EXCL_CTX.test(around)) return;
        if (N0 && U.approxEq(v, N0, 1)) {
          if (AFTER.includes(d.type) && !(add && add.date && d.date && d.date < add.date))
            ctx.add('error', 'Addendum', `${d.label} masih memakai nilai sebelum addendum`,
              `Tertulis ${U.rupiah(v)}, padahal nilai setelah addendum ${U.rupiah(N)}.`, [ref(d, t, idx)]);
          return;
        }
        const sev = v > N ? 'error' : 'warn';
        ctx.add(sev, 'Nilai & Perhitungan', `Nilai ${U.rupiah(v)} berbeda dengan nilai ${N0 ? 'kontrak setelah addendum' : 'pesanan/kontrak'} ${U.rupiah(N)}`,
          `${how} di ${d.label}. Nilai acuan diambil dari ${ctx.facts.nilaiFrom}.` + (v > N ? ' Nilai ini MELEBIHI nilai kontrak.' : ' Pastikan bukan pembayaran sebagian/termin.'),
          [ref(d, t, idx)]);
      };
      amountsInLine(t).forEach(a => check(a.value, a.index, 'Tertulis ' + a.raw.trim()));
      terbilangRupiah(t).forEach(a => check(a.value, a.index, 'Terbilang "' + a.phrase + ' rupiah"'));
    }));
    if (okDocs.size) ctx.pass('Nilai & Perhitungan', `Nilai ${U.rupiah(N)} sama di ${okDocs.size} dokumen`, Array.from(okDocs).join(', '));
  }

  // ===================== 5. Angka vs terbilang =====================
  function rAngkaTerbilang(ctx) {
    let ok = 0;
    ctx.docs.forEach(d => {
      d.lines.forEach((l, li) => {
        if (inRincian(ctx, d, l)) return;
        const t = flat(l.text);
        const re = /(?:Rp\.?\s*[.]?\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,-|,00|-)?\s*\(\s*([A-Za-z][A-Za-z\s]*?)\s*\)/g;
        let m;
        while ((m = re.exec(t))) {
          const words = m[2];
          const firstWord = words.trim().split(/\s+/)[0];
          if (!U.isNumWord(firstWord)) continue;
          const v = U.parseTerbilang(words);
          if (v == null) continue;
          const n = U.parseMoney(m[1]);
          if (n == null) continue;
          if (U.approxEq(n, v, 0)) { ok++; continue; }
          ctx.add('error', 'Nilai & Perhitungan', 'Angka dan terbilang tidak sama',
            `Tertulis ${m[1]} tetapi terbilang "${U.norm(words)}" = ${U.angka(v)}. Terbilang yang benar: "${U.cap(U.terbilang(n))}".`, [ref(d, t, m.index)]);
        }
        // "Terbilang: ..." di luar tabel → bandingkan dengan nilai Rp terdekat sebelumnya
        const tm = t.match(/terbilang\s*:?\s*["“”']?\s*([A-Za-z][A-Za-z\s]+?)\s*["“”']?\s*$/i);
        if (tm) {
          const v = U.parseTerbilang(tm[1]);
          let near = null;
          for (let k = li; k >= Math.max(0, li - 3) && near == null; k--) {
            const am = amountsInLine(flat(d.lines[k].text));
            if (am.length) near = am[am.length - 1].value;
          }
          if (v != null && near != null) {
            if (U.approxEq(v, near, 0)) ok++;
            else ctx.add('error', 'Nilai & Perhitungan', 'Terbilang tidak sesuai angka', `Angka ${U.rupiah(near)}, terbilang "${U.norm(tm[1])}" = ${U.rupiah(v)}.`, [ref(d, t)]);
          }
        }
      });
      // Kuitansi: "Uang sejumlah (terbilang)" vs angka Rp
      if (d.type === 'KUITANSI') {
        let words = null, amts = [];
        d.lines.forEach(l => {
          const t = flat(l.text);
          const wm = t.match(/(uang sejumlah|banyaknya uang|sejumlah|terbilang)\s*:?\s*([A-Za-z\s]+?rupiah)/i);
          if (wm && words == null) words = { v: U.parseTerbilang(wm[2]), text: wm[2] };
          amountsInLine(t).forEach(a => amts.push(a.value));
        });
        if (words && words.v != null && amts.length) {
          if (amts.some(a => U.approxEq(a, words.v, 0))) ok++;
          else ctx.add('error', 'Nilai & Perhitungan', 'Kuitansi: angka dan "uang sejumlah" berbeda',
            `Uang sejumlah "${U.norm(words.text)}" = ${U.rupiah(words.v)}, tetapi angka di kuitansi ${amts.map(U.rupiah).join(', ')}.`, [ref(d, words.text)]);
        }
      }
    });
    if (ok) ctx.pass('Nilai & Perhitungan', `${ok} penulisan angka & terbilang sesuai`);
  }

  // ===================== 6. Hari & tanggal =====================
  function rHariTanggal(ctx) {
    let ok = 0;
    ctx.docs.forEach(d => {
      d.lines.forEach(l => {
        const t = flat(l.text);
        // "Pada hari ini Selasa tanggal Lima Belas bulan Desember tahun Dua Ribu ... (15-12-2026)"
        const re = /hari\s+ini\s*,?\s*([A-Za-z'’`]+)\s*,?\s*tanggal\s+([A-Za-z\s]+?)\s+bulan\s+([A-Za-z]+)\s+tahun\s+((?:(?:se)?[A-Za-z]+\s*)+?)\s*(?:\(\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4})\s*\)|(?=[^A-Za-z\s])|$|\s+(?=(?:kami|yang|bertempat|di|telah|kita|saya)\b))/i;
        const m = t.match(re);
        if (m) {
          const hari = U.hariNum(m[1]);
          const dW = U.mkDate(U.parseTerbilang(m[4]), U.monthNum(m[3]), U.parseTerbilang(m[2]));
          const dN = m[5] ? U.mkDate(+m[7], +m[6], +m[5]) : null;
          const r = [ref(d, t, m.index)];
          let good = true;
          if (dW && dN && dW.getTime() !== dN.getTime()) {
            good = false;
            const which = hari != null ? (dW.getUTCDay() === hari ? 'Hari "' + m[1] + '" cocok dengan tanggal huruf (' + U.fmtDate(dW) + ').' : dN.getUTCDay() === hari ? 'Hari "' + m[1] + '" cocok dengan tanggal angka (' + U.fmtDate(dN) + ').' : '') : '';
            ctx.add('error', 'Tanggal & Waktu', 'Tanggal huruf dan angka tidak sama',
              `Huruf: ${U.fmtDate(dW)}, angka: (${m[5]}-${m[6]}-${m[7]}) = ${U.fmtDate(dN)}. ${which}`, r);
          }
          [dW, dN].forEach((dd, i) => {
            if (!dd || hari == null) return;
            if (i === 1 && dW && dN && dW.getTime() === dN.getTime()) return;
            if (dd.getUTCDay() !== hari && !(dW && dN && dW.getTime() !== dN.getTime() && ((i === 0 ? dN : dW).getUTCDay() === hari))) {
              good = false;
              ctx.add('error', 'Tanggal & Waktu', 'Nama hari tidak sesuai tanggal',
                `${U.fmtDate(dd)} adalah hari ${U.fmtHari(dd)}, bukan ${U.cap(m[1].toLowerCase())}.`, r);
            }
          });
          // tanggal dokumen: pilih yang cocok dengan nama hari
          const cand = [dW, dN].filter(Boolean);
          d.date = cand.find(x => hari != null && x.getUTCDay() === hari) || dN || dW;
          d.dateSrc = 'hari ini';
          if (good) ok++;
        }
        // "Senin, 14 Desember 2026" / "Hari/Tanggal: Senin, 14 Desember 2026"
        const re2 = /\b(senin|selasa|rabu|kamis|jum['’`]?at|sabtu|minggu)\s*[,/]?\s*(?:tanggal|tgl\.?)?\s*(\d{1,2})\s+([A-Za-z]{3,10})\s+(\d{4})/gi;
        let m2;
        while ((m2 = re2.exec(t))) {
          const dd = U.mkDate(+m2[4], U.monthNum(m2[3]), +m2[2]);
          if (!dd) continue;
          if (dd.getUTCDay() !== U.hariNum(m2[1])) ctx.add('error', 'Tanggal & Waktu', 'Nama hari tidak sesuai tanggal',
            `${U.fmtDate(dd)} adalah hari ${U.fmtHari(dd)}, bukan ${U.cap(m2[1].toLowerCase())}.`, [ref(d, t, m2.index)]);
          else ok++;
        }
      });
    });
    if (ok) ctx.pass('Tanggal & Waktu', `${ok} penulisan hari & tanggal sesuai kalender`);
  }

  // ===================== 7. Tanggal dokumen, tanggal kosong, urutan =====================
  function rTanggalDokumen(ctx) {
    const blankDocs = [];
    ctx.docs.forEach(d => {
      let blanks = 0;
      d.lines.forEach((l, li) => {
        const t = flat(l.text);
        // tanggal tanpa angka hari, mis. "Tigaraksa,     Desember 2026" atau "Tanggal : Desember 2026"
        const re = new RegExp('(^|[,:]|tanggal)\\s*' + MONTHS_RE + '\\s+\\d{4}', 'i');
        if (re.test(t) && !new RegExp('\\d{1,2}\\s+' + MONTHS_RE + '\\s+\\d{4}', 'i').test(t.match(re)[0])) blanks++;
        if (!d.date) {
          // "Tigaraksa, 16 Desember 2026" atau "Tanggal : 16 Desember 2026" di bagian atas/bawah
          const pm = t.match(new RegExp('^\\s*(?:[A-Z][A-Za-z .]{2,25},|tanggal\\s*:?)\\s*(\\d{1,2})\\s+' + MONTHS_RE + '\\s+(\\d{4})', 'i'));
          if (pm) { d.date = U.mkDate(+pm[3], U.monthNum(pm[2]), +pm[1]); d.dateSrc = 'tanggal surat'; }
        }
      });
      if (blanks) blankDocs.push(d.label + (blanks > 1 ? ` (${blanks}×)` : ''));
    });
    if (blankDocs.length) ctx.add('info', 'Tanggal & Waktu', 'Tanggal surat belum diisi (hanya bulan & tahun)',
      'Lengkapi tanggalnya sebelum ditandatangani: ' + blankDocs.join(', '));

    // tanggal SP/kontrak dari rujukan di dokumen lain
    const rd = refDoc(ctx);
    if (rd && !rd.date) {
      for (const d of ctx.docs) for (const l of d.lines) {
        const t = flat(l.text);
        const m = t.match(new RegExp('(surat pesanan|spk|kontrak|surat perjanjian)[^\\n]{0,120}?(\\d{1,2})\\s+' + MONTHS_RE + '\\s+(\\d{4})', 'i'));
        if (m && /nomor|tanggal|tgl/i.test(t)) { rd.date = U.mkDate(+m[4], U.monthNum(m[3]), +m[2]); rd.dateSrc = 'rujukan di ' + d.label; break; }
      }
    }

    // urutan
    const order = [['SP', 'SPK', 'KONTRAK'], ['SPMK'], ['BAKP'], ['BAPHP'], ['BAST'], ['BAP', 'PERMOHONAN']];
    const names = { 0: 'Surat Pesanan/Kontrak', 1: 'SPMK', 2: 'BA Kemajuan', 3: 'BA Pemeriksaan/Penyelesaian', 4: 'BAST', 5: 'BA Pembayaran' };
    const dated = [];
    order.forEach((g, gi) => ctx.docs.filter(d => g.includes(d.type) && d.date).forEach(d => dated.push({ d, gi })));
    let bad = false;
    for (let i = 0; i < dated.length; i++) for (let j = 0; j < dated.length; j++) {
      const a = dated[i], b = dated[j];
      if (a.gi < b.gi && a.d.date > b.d.date) {
        bad = true;
        const sev = a.gi === 0 ? 'error' : 'warn';
        ctx.add(sev, 'Tanggal & Waktu', 'Urutan tanggal dokumen tidak logis',
          `${a.d.label} (${U.fmtDate(a.d.date)}) seharusnya tidak lebih lambat dari ${b.d.label} (${U.fmtDate(b.d.date)}). Urutan wajar: ${order.map((g, k) => names[k]).join(' → ')}.`,
          [ref(a.d, a.d.label + ': ' + U.fmtDate(a.d.date)), ref(b.d, b.d.label + ': ' + U.fmtDate(b.d.date))]);
      }
    }
    if (dated.length > 1 && !bad) ctx.pass('Tanggal & Waktu', 'Urutan tanggal dokumen logis', dated.map(x => x.d.label + ' ' + U.fmtDate(x.d.date)).join(' → '));
    ctx.facts.docDates = dated.map(x => ({ label: x.d.label, date: x.d.date }));
  }

  // ===================== 8. Jangka waktu, periode, keterlambatan =====================
  function rWaktu(ctx) {
    const jangka = [], periods = [], addJ = [], addP = [];
    let penyelesaian = null, batas = null;
    ctx.docs.forEach(d => d.lines.forEach(l => {
      const t = flat(l.text);
      const isAdd = d.type === 'ADDENDUM';
      const jangka_ = isAdd ? addJ : jangka, periods_ = isAdd ? addP : periods;
      let m;
      const rj = /(\d{1,3})\s*\(\s*([A-Za-z\s]+?)\s*\)\s*hari\s*(kalender|kerja)?/gi;
      while ((m = rj.exec(t))) {
        if (/rangkap/i.test(t.slice(Math.max(0, m.index - 12), m.index))) continue;
        // hanya jangka waktu pekerjaan, bukan tenggat di syarat-syarat umum (pembayaran 14 hari kerja, kesempatan 50 hari, dst.)
        const pre = t.slice(Math.max(0, m.index - 70), m.index);
        const labelled = /(jangka\s+waktu|waktu\s+(pelaksanaan|penyelesaian|pekerjaan)|lama\s+pekerjaan|\bselama)\b[^.;]*$/i.test(pre);
        if (!labelled && !(t.length < 60 && !/selambat|paling\s+lambat|kesempatan|sejak|setelah|sebelum|denda/i.test(t))) continue;
        jangka_.push({ n: +m[1], kerja: /kerja/i.test(m[3] || ''), d, t, idx: m.index });
      }
      const rp = new RegExp('(\\d{1,2})\\s*(?:' + MONTHS_RE + ')?\\s*(\\d{4})?\\s*(?:s\\.?\\s*\\/?\\s*d\\.?|sampai(?:\\s+dengan)?|hingga|sd)\\s*(\\d{1,2})\\s+' + MONTHS_RE + '\\s+(\\d{4})', 'gi');
      while ((m = rp.exec(t))) {
        const endM = U.monthNum(m[5]), endY = +m[6];
        const startM = m[2] ? U.monthNum(m[2]) : endM, startY = m[3] ? +m[3] : endY;
        const s = U.mkDate(startY, startM, +m[1]), e = U.mkDate(endY, endM, +m[4]);
        if (s && e && e >= s) periods_.push({ s, e, d, t, idx: m.index });
      }
      const pm = t.match(new RegExp('tanggal\\s+penyelesaian(?:\\s+pekerjaan)?\\s*:?\\s*(\\d{1,2})\\s+' + MONTHS_RE + '\\s+(\\d{4})', 'i'));
      if (pm && !penyelesaian) penyelesaian = { date: U.mkDate(+pm[3], U.monthNum(pm[2]), +pm[1]), d, t };
      const bm = t.match(new RegExp('batas\\s+waktu[^:]{0,40}:?\\s*(\\d{1,2})\\s+' + MONTHS_RE + '\\s+(\\d{4})', 'i'));
      if (bm && !batas) batas = { date: U.mkDate(+bm[3], U.monthNum(bm[2]), +bm[1]), d, t };
    }));

    // angka vs huruf jangka waktu sudah dicek di rAngkaTerbilang
    const distinctJ = U.uniq(jangka.map(j => j.n));
    if (distinctJ.length > 1) ctx.add('error', 'Tanggal & Waktu', 'Jangka waktu berbeda antar dokumen',
      'Ditemukan: ' + distinctJ.map(n => n + ' hari').join(', '), jangka.map(j => ref(j.d, j.t, j.idx)));

    const pKey = p => p.s.getTime() + '-' + p.e.getTime();
    const pc = {}; periods.forEach(p => { pc[pKey(p)] = (pc[pKey(p)] || 0) + 1; });
    const distinctP = Object.keys(pc);
    if (distinctP.length > 1) {
      const ex = distinctP.map(k => periods.find(p => pKey(p) === k));
      ctx.add('warn', 'Tanggal & Waktu', 'Periode pelaksanaan berbeda antar dokumen',
        ex.map(p => `${U.fmtDate(p.s)} s.d ${U.fmtDate(p.e)} (${p.d.label})`).join('; '), ex.map(p => ref(p.d, p.t, p.idx)));
    }
    const P = distinctP.length ? periods.find(p => pKey(p) === distinctP.sort((a, b) => pc[b] - pc[a])[0]) : null;
    const J = jangka.length ? jangka.sort((a, b) => jangka.filter(x => x.n === b.n).length - jangka.filter(x => x.n === a.n).length)[0] : null;
    if (P) ctx.facts.periode = { s: P.s, e: P.e };
    if (J) ctx.facts.jangka = J.n;

    if (P && J) {
      let days;
      if (J.kerja) { days = 0; for (let x = P.s; x <= P.e; x = U.addDays(x, 1)) { const w = x.getUTCDay(); if (w !== 0 && w !== 6) days++; } }
      else days = U.daysBetween(P.s, P.e) + 1;
      if (days !== J.n) {
        const endByJ = U.addDays(P.s, J.n - 1);
        ctx.add('error', 'Tanggal & Waktu', 'Jangka waktu tidak sama dengan periode pelaksanaan',
          `Tertulis ${J.n} hari ${J.kerja ? 'kerja' : 'kalender'}, padahal ${U.fmtDate(P.s)} s.d ${U.fmtDate(P.e)} = ${days} hari ${J.kerja ? 'kerja' : 'kalender'}.` +
          (J.kerja ? '' : ` Jika ${J.n} hari dihitung dari ${U.fmtDate(P.s)}, batas akhirnya ${U.fmtDate(endByJ)}.`),
          [ref(J.d, J.t, J.idx), ref(P.d, P.t, P.idx)]);
      } else ctx.pass('Tanggal & Waktu', `Jangka waktu ${J.n} hari sesuai periode`, `${U.fmtDate(P.s)} s.d ${U.fmtDate(P.e)}`);
    }

    // addendum waktu
    let PA = null;
    if (addP.length) {
      PA = addP[addP.length - 1];
      ctx.facts.periodeAddendum = { s: PA.s, e: PA.e };
      const JA = addJ.length ? addJ[addJ.length - 1] : null;
      if (JA) {
        const days = U.daysBetween(PA.s, PA.e) + 1;
        if (!JA.kerja && days !== JA.n) ctx.add('error', 'Addendum', 'Jangka waktu addendum tidak sama dengan periodenya',
          `Tertulis ${JA.n} hari, padahal ${U.fmtDate(PA.s)} s.d ${U.fmtDate(PA.e)} = ${days} hari kalender.`, [ref(JA.d, JA.t, JA.idx)]);
      }
      if (P && PA.e > P.e) ctx.pass('Addendum', 'Perpanjangan waktu lewat addendum', `${U.fmtDate(P.e)} → ${U.fmtDate(PA.e)} (+${U.daysBetween(P.e, PA.e)} hari)`);
      const ad = ctx.docs.find(x => x.type === 'ADDENDUM' && x.date);
      if (ad && P && ad.date > P.e) ctx.add('error', 'Addendum', 'Addendum dibuat setelah masa kontrak berakhir',
        `Addendum bertanggal ${U.fmtDate(ad.date)}, sedangkan kontrak awal berakhir ${U.fmtDate(P.e)}. Perubahan kontrak harus disepakati selama kontrak masih berlaku.`, [ref(ad, ad.label + ' ' + U.fmtDate(ad.date))]);
    }
    const PP = PA || P; // periode yang berlaku

    // tanggal rincian di luar periode / hari libur
    if (PP) {
      const P = PP;
      ctx.rincian.forEach(t => t.items.forEach(it => {
        const dd = it.tanggal && U.parseDate(it.tanggal.replace(/\s*\/\s*/g, ' '));
        if (!dd) return;
        if (dd < P.s || dd > P.e) ctx.add('error', 'Tanggal & Waktu', 'Tanggal rincian di luar periode pelaksanaan',
          `${U.fmtDate(dd)} di luar ${U.fmtDate(P.s)} s.d ${U.fmtDate(P.e)}.`, [ref(t.doc, it.tanggal + ' ' + it.lokasi)]);
      }));
    }

    const deadline = PP ? PP.e : null;
    if (batas && deadline && batas.date.getTime() !== deadline.getTime()) {
      ctx.add('warn', 'Tanggal & Waktu', 'Batas waktu penyelesaian berbeda dengan akhir periode',
        `Batas waktu tertulis ${U.fmtDate(batas.date)}, sedangkan periode pelaksanaan berakhir ${U.fmtDate(deadline)}.`, [ref(batas.d, batas.t), ref(PP.d, PP.t, PP.idx)]);
    }
    if (penyelesaian && deadline && penyelesaian.date > deadline) {
      const late = U.daysBetween(deadline, penyelesaian.date);
      const N = ctx.facts.nilai;
      const permil = ctx.settings.dendaPermil || 1;
      const denda = N ? N * permil / 1000 * late : null;
      ctx.facts.terlambat = late; ctx.facts.denda = denda;
      ctx.add('warn', 'Tanggal & Waktu', `Pekerjaan selesai ${late} hari setelah batas waktu`,
        `Tanggal penyelesaian ${U.fmtDate(penyelesaian.date)}, periode berakhir ${U.fmtDate(deadline)}.` +
        (denda ? ` Bila memang terlambat, denda ${permil}/1000 × ${U.rupiah(N)} × ${late} hari ≈ ${U.rupiah(denda)} (hitung dari nilai sebelum PPN). Periksa apakah denda sudah diperhitungkan di BA Pembayaran.` : ''),
        [ref(penyelesaian.d, penyelesaian.t), ref(PP.d, PP.t, PP.idx)]);
    } else if (penyelesaian && deadline) ctx.pass('Tanggal & Waktu', 'Penyelesaian pekerjaan tepat waktu', U.fmtDate(penyelesaian.date));
  }

  // ===================== 9. NIP & nama pejabat =====================
  const NAME_REJECT = /\b(PEMILIK|DIREKTUR|CV|PT|RM|UD|PEJABAT|KEPALA|PENERIMA|SELANJUTNYA|JABATAN|PIHAK|PENGGUNA|ANGGARAN|DINAS|NIP|NAMA|PANGKAT|GOLONGAN|MENGETAHUI|SELAKU|KUASA|BENDAHARA|PEMBUAT|KOMITMEN|PELAKSANA|TEKNIS|KEGIATAN|PEMERIKSA|HASIL|PEKERJAAN|KABUPATEN|KOTA|PROVINSI|MANAGER|MANAJER|GENERAL|DIRECTOR|OWNER|SUPERVISOR|MARKETING|SALES|HOTEL|ADMINISTRASI)\b/i;

  function nameKey(name) {
    let n = U.norm(name).replace(/^(H|HJ|DR|DRS|IR|PROF|KH|R|RA|DRA)\.?\s+/i, '').replace(/^(H|HJ)\.\s*/i, '');
    n = n.split(',')[0];
    const words = n.replace(/\./g, ' ').split(/\s+/).filter(w => /^[A-Za-z']{2,}$/.test(w) && !/^(S|M|SE|MM|SH|MH|ST|MT|SP|MSI|SIP|STR|IP|SKM|SPD|MPD|AMD|AP|SSTP|MAP)$/i.test(w));
    return words.slice(0, 2).join(' ').toUpperCase();
  }

  function rNip(ctx) {
    const persons = {};
    ctx.docs.forEach(d => d.lines.forEach((l, li) => {
      const t = l.text;
      const re = /\b((?:19|20)\d{2}[ ]?\d{2}[ ]?\d{2}[ ]?\d{4}[ ]?\d{2}[ ]?\d[ ]?\d{3,4})\b/g;
      let m;
      while ((m = re.exec(t))) {
        const nip = m[1].replace(/\s/g, '');
        if (nip.length < 17 || nip.length > 20) continue;
        // cari nama sebelum NIP — hanya di kolom yang sama (tanda tangan dua kolom di PDF)
        const sgN = l.segs && l.segs.find(g => m.index >= g.c0 && m.index < g.c1);
        const off = sgN ? sgN.c0 : 0;
        const before = t.slice(off, m.index);
        let segs = before.split(/\s*(?:\||\s\/\s|\t+| {3,}|\n)\s*/).map(s => s.replace(/\bNIP\.?\s*:?/i, '').replace(/^[\s/:|.]+|[\s/:|]+$/g, '').trim()).filter(Boolean);
        let name = null;
        for (let k = segs.length - 1; k >= 0 && k >= segs.length - 3; k--) {
          const s = segs[k];
          if (/[A-Za-z]{3,}/.test(s) && !NAME_REJECT.test(s) && !/^[:.\s]+$/.test(s) && s.length < 60) { name = s; break; }
          if (NAME_REJECT.test(s) && s.length > 3) continue;
        }
        if (!name && li > 0) {
          const prevL = d.lines[li - 1];
          let c = null;
          if (l.segs && prevL.segs && prevL.segs.length > 1) {
            // tanda tangan dua kolom (PDF): ambil kolom di atas NIP
            const sg = l.segs.find(g => m.index >= g.c0 && m.index < g.c1) || l.segs[l.segs.length - 1];
            const near = prevL.segs.slice().sort((a, b) => Math.abs(a.xc - sg.xc) - Math.abs(b.xc - sg.xc))[0];
            c = prevL.text.slice(near.c0, near.c1).trim();
          } else {
            // tanpa posisi (foto): ambil kolom dengan urutan yang sama dengan kolom NIP
            const prev = prevL.text.split(/\t+| {3,}| \| | \/ /).map(s => s.trim()).filter(Boolean);
            const col = before.split(/\t+| {3,}/).length - 1;
            const cur = t.split(/\t+| {3,}/).map(s => s.trim()).filter(Boolean);
            c = cur.length > 1 || col > 0 ? prev[Math.min(col, prev.length - 1)] : prev[prev.length - 1];
          }
          if (c && !NAME_REJECT.test(c) && /[A-Za-z]{3,}/.test(c)) name = c;
        }
        if (!name) continue;
        name = name.replace(/^\s*(nama\s*)?[:.]\s*/i, '').trim();
        const key = nameKey(name);
        if (!key) continue;
        (persons[key] = persons[key] || { key, names: new Set(), nips: {}, occ: [] });
        persons[key].occ.push({ d, li, nameIdx: before.lastIndexOf(name.split(/\s+/)[0]) >= 0 ? off + before.lastIndexOf(name.split(/\s+/)[0]) : -1, nipIdx: m.index, nipEnd: m.index + m[0].length, nip });
        persons[key].names.add(U.norm(name).replace(/\s+,/g, ','));
        (persons[key].nips[nip] = persons[key].nips[nip] || []).push(ref(d, t, m.index));
      }
    }));
    ctx.persons = Object.values(persons);
    let okCount = 0;
    ctx.persons.forEach(p => {
      const nips = Object.keys(p.nips);
      const display = Array.from(p.names)[0];
      if (nips.length > 1) {
        ctx.add('error', 'Identitas', `NIP ${display} berbeda antar dokumen`,
          nips.map(n => `${fmtNip(n)} (${p.nips[n].length}×: ${U.uniq(p.nips[n].map(r => r.doc)).join(', ')})`).join(' vs '),
          [].concat(...nips.map(n => p.nips[n].slice(0, 2))));
      }
      nips.forEach(n => {
        const v = validateNip(n, display);
        if (v.length) ctx.add(v.some(x => x.sev === 'error') ? 'error' : 'warn', 'Identitas', `NIP ${fmtNip(n)} (${display}) perlu dicek`, v.map(x => x.msg).join(' '), p.nips[n].slice(0, 1));
        else if (nips.length === 1) okCount++;
      });
    });
    if (okCount) ctx.pass('Identitas', `${okCount} NIP valid & konsisten`, ctx.persons.filter(p => { const n = Object.keys(p.nips); return n.length === 1 && !validateNip(n[0], Array.from(p.names)[0]).length; }).map(p => Array.from(p.names)[0]).join(', '));
  }

  function fmtNip(n) { return n.length === 18 ? `${n.slice(0, 8)} ${n.slice(8, 14)} ${n[14]} ${n.slice(15)}` : n; }

  function validateNip(n, name) {
    const out = [];
    if (n.length !== 18) { out.push({ sev: 'error', msg: `NIP harus 18 digit, ini ${n.length} digit.` }); return out; }
    const lahir = U.mkDate(+n.slice(0, 4), +n.slice(4, 6), +n.slice(6, 8));
    if (!lahir) out.push({ sev: 'error', msg: `8 digit pertama (tanggal lahir ${n.slice(0, 8)}) bukan tanggal yang valid.` });
    const tmtY = +n.slice(8, 12), tmtM = +n.slice(12, 14);
    if (tmtM < 1 || tmtM > 12 || tmtY < 1960) out.push({ sev: 'error', msg: `Digit 9–14 (TMT ${n.slice(8, 14)}) tidak valid.` });
    else if (lahir && tmtY - lahir.getUTCFullYear() < 17) out.push({ sev: 'warn', msg: `TMT ${tmtY} terlalu dekat dengan tahun lahir ${lahir.getUTCFullYear()}.` });
    const g = n[14];
    if (g !== '1' && g !== '2') out.push({ sev: 'error', msg: `Digit ke-15 (jenis kelamin) harus 1 atau 2, ini ${g}.` });
    else if (/^\s*hj\.?\s/i.test(name) && g === '1') out.push({ sev: 'warn', msg: 'Gelar "Hj." (perempuan) tetapi kode jenis kelamin NIP = 1 (laki-laki).' });
    else if (/^\s*h\.\s/i.test(name) && g === '2') out.push({ sev: 'warn', msg: 'Gelar "H." (laki-laki) tetapi kode jenis kelamin NIP = 2 (perempuan).' });
    return out;
  }


  // ===================== 9b. Pejabat penanda tangan =====================
  const ROLES = [
    { id: 'KPA', name: 'Kuasa Pengguna Anggaran', re: /kuasa\s+pengguna\s+anggaran|\bKPA\b/gi },
    { id: 'PA', name: 'Pengguna Anggaran', re: /(?<!kuasa\s)pengguna\s+anggaran/gi },
    { id: 'PPK', name: 'Pejabat Pembuat Komitmen', re: /pejabat\s+pembuat\s+komitmen|\bPPK\b/gi },
    { id: 'PPTK', name: 'PPTK', re: /pejabat\s+pelaksana\s+teknis\s+kegiatan|\bPPTK\b/gi },
    { id: 'PPHP', name: 'Pejabat Pemeriksa/Penerima Hasil Pekerjaan', re: /(pejabat\s+)?(pemeriksa\s*\/?\s*)?(penerima|pemeriksa)\s+hasil\s+pekerjaan|\bP[Jj]?PHP\b/gi },
    { id: 'PP', name: 'Pejabat Pengadaan', re: /pejabat\s+pengadaan/gi },
    { id: 'BEND', name: 'Bendahara', re: /bendahara(\s+pengeluaran)?/gi },
  ];
  function rolesIn(text) {
    const out = [];
    text = String(text).replace(/ \/ /g, '   '); // "Pejabat Pelaksana / Teknis Kegiatan" (baris sel Word) — panjang tetap sama
    ROLES.forEach(r => { r.re.lastIndex = 0; let m; while ((m = r.re.exec(text))) out.push({ id: r.id, start: m.index, end: m.index + m[0].length }); });
    // buang yang tumpang tindih (mis. "pemeriksa/penerima hasil pekerjaan" vs "penerima hasil pekerjaan")
    return out.sort((a, b) => a.start - b.start || b.end - a.end).filter((x, i, arr) => !arr.some((y, j) => j !== i && y.start <= x.start && y.end >= x.end && (y.end - y.start) > (x.end - x.start)));
  }
  function roleOf(o) {
    const lines = o.d.lines, t = lines[o.li].text;
    const pos = o.nameIdx >= 0 ? o.nameIdx : o.nipIdx;
    // 1) dalam sel tabel yang sama
    const a = t.lastIndexOf(' | ', pos), b = t.indexOf(' | ', o.nipEnd);
    let cs = a < 0 ? 0 : a + 3, ce = b < 0 ? t.length : b;
    const sg0 = lines[o.li].segs && lines[o.li].segs.find(g => o.nipIdx >= g.c0 && o.nipIdx < g.c1);
    if (sg0) { cs = sg0.c0; ce = sg0.c1; }
    const cell = rolesIn(t.slice(cs, ce)).map(r => ({ id: r.id, dist: r.end + cs <= pos ? pos - (r.end + cs) : r.start + cs >= o.nipEnd ? r.start + cs - o.nipEnd : 1e9 }));
    const best = cell.filter(x => x.dist < 1e9).sort((x, y) => x.dist - y.dist)[0];
    if (best) return best.id;
    // 2) baris di atas (blok tanda tangan), 3) baris di bawah
    const L0 = lines[o.li];
    const sg = L0.segs && L0.segs.find(g => o.nipIdx >= g.c0 && o.nipIdx < g.c1);
    const pick = (k, last) => {
      const L = lines[k];
      const rs = rolesIn(L.text);
      if (!rs.length) return null;
      if (sg && L.segs && L.segs.length) {
        // pilih jabatan yang kolomnya sejajar dengan NIP (toleransi ±110 pt)
        const withX = rs.map(r => { const g = L.segs.find(g => r.start >= g.c0 && r.start < g.c1) || L.segs[0]; return { id: r.id, dx: Math.abs(g.xc - sg.xc) }; }).sort((a, b) => a.dx - b.dx);
        return withX[0].dx <= 110 ? withX[0].id : null;
      }
      return last ? rs[rs.length - 1].id : rs[0].id;
    };
    for (let k = o.li - 1; k >= Math.max(0, o.li - 4); k--) { const r = pick(k, true); if (r) return r; }
    for (let k = o.li + 1; k <= Math.min(lines.length - 1, o.li + 3); k++) { const r = pick(k, false); if (r) return r; }
    return null;
  }
  const RNAME = Object.fromEntries(ROLES.map(r => [r.id, r.name]));

  function rPejabat(ctx) {
    const byRole = {};
    const list = [];
    ctx.persons.forEach(p => {
      p.roles = {};
      p.occ.forEach(o => { const r = roleOf(o); if (r) (p.roles[r] = p.roles[r] || []).push(ref(o.d, o.d.lines[o.li].text, o.nipIdx)); });
      const name = Array.from(p.names)[0];
      const rk = Object.keys(p.roles);
      rk.forEach(r => (byRole[r] = byRole[r] || []).push(p));
      list.push({ name, nip: Object.keys(p.nips)[0], roles: rk.map(r => RNAME[r]) });
      // satu orang, beberapa jabatan
      const ALLOWED = [['PA', 'PPK'], ['KPA', 'PPK'], ['PA', 'KPA'], ['PA', 'PPTK'], ['KPA', 'PPTK']];
      for (let i = 0; i < rk.length; i++) for (let j = i + 1; j < rk.length; j++) {
        const pair = [rk[i], rk[j]];
        if (ALLOWED.some(x => x.includes(pair[0]) && x.includes(pair[1]))) continue;
        const conflict = pair.includes('PPHP') && pair.some(x => ['PPK', 'PP', 'BEND', 'PPTK'].includes(x));
        ctx.add(conflict ? 'warn' : 'warn', 'Pejabat', `${name} disebut dengan jabatan berbeda`,
          `Sebagai ${RNAME[pair[0]]} (${U.uniq(p.roles[pair[0]].map(r => r.doc)).join(', ')}) dan ${RNAME[pair[1]]} (${U.uniq(p.roles[pair[1]].map(r => r.doc)).join(', ')}).` +
          (conflict ? ' Pemeriksa hasil pekerjaan sebaiknya tidak merangkap pejabat yang membuat/mengelola kontrak atau pembayaran (pemisahan tugas).' : ' Pastikan sesuai SK penunjukan.'),
          [p.roles[pair[0]][0], p.roles[pair[1]][0]]);
      }
    });
    // satu jabatan, beberapa orang
    Object.keys(byRole).forEach(r => {
      const ps = byRole[r];
      if (ps.length > 1 && r !== 'BEND') ctx.add('warn', 'Pejabat', `${RNAME[r]} ditulis dengan nama berbeda`,
        ps.map(p => `${Array.from(p.names)[0]} (${U.uniq(p.roles[r].map(x => x.doc)).join(', ')})`).join(' vs ') + '. Dalam satu paket biasanya hanya satu orang per jabatan.',
        ps.map(p => p.roles[r][0]));
    });
    // dokumen kontrak/SP ditandatangani pejabat yang berwenang
    docsOf(ctx, 'SP', 'SPK', 'KONTRAK', 'ADDENDUM').forEach(d => {
      const has = ctx.persons.some(p => ['PA', 'KPA', 'PPK'].some(r => (p.roles[r] || []).some(x => x.doc === d.label)));
      const any = ctx.persons.some(p => Object.values(p.roles).some(rs => rs.some(x => x.doc === d.label)));
      if (any && !has) ctx.add('warn', 'Pejabat', `${d.label} tidak ditandatangani PA/KPA/PPK`, 'Surat pesanan/kontrak/addendum ditandatangani oleh pejabat yang berwenang mengikat kontrak (PPK, atau PA/KPA bila tidak ada PPK).', [ref(d, d.label)]);
    });
    // PPHP di dokumen vs identitas di Pengaturan
    const me = ctx.settings.nama && nameKey(ctx.settings.nama);
    if (me && byRole.PPHP && !byRole.PPHP.some(p => p.key === me))
      ctx.add('info', 'Pejabat', 'Nama PPHP di dokumen berbeda dengan identitas Anda', `Di dokumen: ${byRole.PPHP.map(p => Array.from(p.names)[0]).join(', ')}; di Pengaturan: ${ctx.settings.nama}.`);
    const assigned = list.filter(x => x.roles.length);
    ctx.facts.pejabat = list;
    if (assigned.length) ctx.pass('Pejabat', 'Pejabat yang dikenali', assigned.map(x => `${x.name} — ${x.roles.join(' & ')}`).join('; '));
  }

  // ===================== 10. NPWP, penyedia, rekening =====================
  function rPenyedia(ctx) {
    // NPWP
    const npwps = {};
    ctx.docs.forEach(d => d.lines.forEach(l => {
      const t = flat(l.text);
      const re = /\b(\d{2}\.\d{3}\.\d{3}\.\d-\d{3}\.\d{3})\b|NPWP[^0-9]{0,15}(\d{15,16})\b/gi;
      let m;
      while ((m = re.exec(t))) {
        const raw = m[1] || m[2];
        const n = raw.replace(/\D/g, '');
        (npwps[n] = npwps[n] || { raw, refs: [] }).refs.push(ref(d, t, m.index));
      }
    }));
    const nk = Object.keys(npwps);
    if (nk.length > 1) ctx.add('error', 'Identitas', 'NPWP penyedia berbeda antar dokumen', nk.map(k => npwps[k].raw).join(' vs '), [].concat(...nk.map(k => npwps[k].refs.slice(0, 2))));
    nk.forEach(k => { if (k.length !== 15 && k.length !== 16) ctx.add('error', 'Identitas', 'Format NPWP tidak valid', `${npwps[k].raw} (${k.length} digit; seharusnya 15 atau 16 digit)`, npwps[k].refs.slice(0, 1)); });
    if (nk.length === 1) { ctx.facts.npwp = npwps[nk[0]].raw; ctx.pass('Identitas', 'NPWP konsisten', npwps[nk[0]].raw + ` (${npwps[nk[0]].refs.length}×)`); }

    // Nama badan usaha
    const firms = {};
    ctx.docs.forEach(d => d.lines.forEach(l => {
      const t = flat(l.text);
      const re = /\b(CV|PT|RM|UD|PD|Toko|TOKO|Koperasi|KOPERASI|Rumah Makan|RUMAH MAKAN|Hotel|HOTEL|Catering|CATERING|Katering|KATERING)\.?\s+((?:[A-Z][A-Za-z&'-]*)(?: [A-Z][A-Za-z&'-]*){0,4})/g;
      let m;
      while ((m = re.exec(t))) {
        const nm = m[2].replace(/\s+(NIP|Pemilik|Direktur|Kab|Kec|Kel|Jl|Alamat|PIHAK|Pihak|Rp|Selaku|Yang|Dengan|Nomor|Tanggal|Tahun)\b.*$/, '').trim();
        if (nm.length < 3) continue;
        const k = U.normKey(nm);
        const pre = m[1].length <= 3 ? m[1].toUpperCase() : U.cap(m[1].toLowerCase());
        (firms[k] = firms[k] || { name: nm, pre: {}, refs: [] });
        (firms[k].pre[pre] = firms[k].pre[pre] || []).push(ref(d, t, m.index));
      }
    }));
    const fk = Object.keys(firms).sort((a, b) => count(firms[b]) - count(firms[a]));
    function count(f) { return Object.values(f.pre).reduce((s, r) => s + r.length, 0); }
    if (fk.length) {
      const main = firms[fk[0]];
      ctx.facts.penyedia = Object.keys(main.pre).sort((a, b) => main.pre[b].length - main.pre[a].length)[0] + ' ' + main.name;
      const pres = Object.keys(main.pre);
      if (pres.length > 1) ctx.add('warn', 'Identitas', 'Bentuk usaha penyedia ditulis berbeda-beda',
        pres.map(p => `"${p} ${main.name}" (${main.pre[p].length}×)`).join(', ') + '. Gunakan satu sebutan sesuai akta/NIB.',
        [].concat(...pres.map(p => main.pre[p].slice(0, 2))));
      else ctx.pass('Identitas', 'Nama penyedia konsisten', ctx.facts.penyedia);
      // nama mirip tapi beda ejaan
      fk.slice(1).forEach(k => {
        if (k.startsWith(fk[0]) || fk[0].startsWith(k)) return;
        if (U.lev(k, fk[0]) <= 2) {
          ctx.add('warn', 'Identitas', 'Nama penyedia ditulis berbeda', `"${firms[fk[0]].name}" vs "${firms[k].name}"`, [].concat(...Object.values(firms[k].pre)).slice(0, 2));
        }
      });
    }

    // Rekening
    ctx.docs.forEach(d => d.lines.forEach(l => {
      const t = flat(l.text);
      const m = t.match(/rekening[^:]*:\s*(.+)$/i);
      if (!m || !/\d{5,}/.test(m[1].replace(/\s/g, ''))) return;
      const v = m[1];
      if (/['`"]\s*\d/.test(v)) ctx.add('info', 'Penulisan', 'Ada karakter nyasar di nomor rekening', `"${U.norm(v)}" — hapus tanda petik sebelum angka.`, [ref(d, t)]);
      const main = fk.length ? firms[fk[0]].name : null;
      if (main && !U.normKey(v).includes(U.normKey(main))) {
        const holder = U.norm(v.split(/\/|:|\b(BJB|BRI|BNI|BCA|MANDIRI|BSI|BTN|BANK|CIMB|DANAMON|PERMATA)\b/i)[0]);
        ctx.add('warn', 'Identitas', 'Rekening bukan atas nama badan usaha penyedia',
          `Rekening atas nama "${holder || U.norm(v)}", sedangkan penyedia "${ctx.facts.penyedia}". Untuk CV/PT, pembayaran LS umumnya ke rekening atas nama badan usaha — pastikan sesuai ketentuan dinas.`, [ref(d, t)]);
      }
    }));
  }

  // ===================== 11. Nomor surat =====================
  function nomorTokens(v) {
    // potong di tanggal / bulan
    v = String(v).split(new RegExp('\\s+(?:\\d{1,2}\\s+)?' + MONTHS_RE + '\\b', 'i'))[0];
    v = v.split(/\s{2,}(?=\d{1,2}\s)/)[0];
    v = v.replace(/\s+(\d{4})\s*$/, '/$1'); // "-DPMPD 2026" → "-DPMPD/2026"
    return v.split('/').map(s => s.replace(/\s+/g, '').trim()).filter(Boolean);
  }

  function rNomor(ctx) {
    const own = {}; // nomor milik tiap dokumen
    const blank = [];
    ctx.docs.forEach(d => {
      d.lines.forEach((l, li) => {
        const t = flat(l.text);
        const nm = t.match(/^\s*(?:nomor|no\.?)(?:\s+kuitansi|\s+kwitansi|\s+surat)?\s*:?\s*([0-9A-Za-z./\-\s]*\/[0-9A-Za-z./\-\s]*)$/i);
        if (nm && !own[d.idx] && li < 12) own[d.idx] = { v: nm[1], t };
        // nomor kosong
        const vm = t.match(/\b(?:nomor|no\.?)\b[^:]{0,40}:\s*((?:\d{0,4})\s*\/[^|]*?\/\s*\d{4})/i);
        if (vm && (/\/\s{3,}|^\s*\/|\s{4,}-|\/\s*\//.test(vm[1]) || /^\s*\//.test(vm[1]))) blank.push(d.label);
        // pemisah tahun hilang: "-DPMPD 2026"
        const sm = t.match(/-([A-Z]{2,})\s+(\d{4})\b/);
        if (sm && /nomor|no\.|\//i.test(t)) ctx.add('info', 'Nomor Surat', 'Format nomor surat kurang garis miring', `"${sm[0]}" → seharusnya "-${sm[1]}/${sm[2]}".`, [ref(d, t, sm.index)]);
        // bulan romawi
        const rm = /\/\s*(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\s*\/\s*(\d{4})/g;
        let r;
        while ((r = rm.exec(t))) {
          const mon = U.ROMAWI.indexOf(r[1]);
          // tahun nomor jauh dari tahun berkas → hampir pasti sisa nomor lama dari template
          const yDoc = d.date ? d.date.getUTCFullYear() : (ctx.facts.periode ? ctx.facts.periode.e.getUTCFullYear() : null);
          if (yDoc && +r[2] !== yDoc && +r[2] !== yDoc - 1) {
            const full = (t.slice(0, r.index).match(/[A-Za-z0-9.\-\/]*$/) || [''])[0] + r[0];
            ctx.add('warn', 'Nomor Surat', 'Nomor surat memakai tahun lain (sisa nomor lama?)',
              `Tertulis "${full.trim()}" di ${d.label}, padahal berkas tahun ${yDoc}. Kemungkinan sisa nomor dari template lama. Bila di halaman tidak terlihat, tulisannya tersembunyi (mis. berwarna putih) tetapi tetap terbaca komputer dan ikut tersalin. Hapus atau ganti nomornya.`, [ref(d, t, r.index)]);
            continue;
          }
          let expect;
          if (d.date) expect = d.date.getUTCMonth() + 1;
          else {
            // dokumen tanpa tanggal sendiri: bandingkan dengan bulan yang disebut di dokumen
            const ms = monthsMentioned(d);
            if (!ms.length && ctx.facts.periode) ms.push(ctx.facts.periode.e.getUTCMonth() + 1);
            if (!ms.length || ms.includes(mon) || (Math.min(...ms) - mon >= 1 && Math.min(...ms) - mon <= 2)) continue;
            expect = Math.max(...ms);
          }
          if (expect && mon !== expect) ctx.add('warn', 'Nomor Surat', 'Bulan romawi di nomor surat tidak sesuai',
            `"/${r[1]}/" berarti bulan ${U.cap(U.BULAN[mon - 1])}, padahal dokumen bertanggal bulan ${U.cap(U.BULAN[expect - 1])} (seharusnya /${U.ROMAWI[expect]}/).`, [ref(d, t, r.index)]);
        }
      });
    });
    const bl = U.uniq(blank);
    if (bl.length) ctx.add('info', 'Nomor Surat', 'Nomor surat belum lengkap (masih ada bagian kosong)', 'Isi nomor sebelum ditandatangani: ' + bl.join(', '));

    // rujukan nomor (Resume / dokumen lain) vs nomor asli dokumen
    const MAP = [[/surat pesanan|\bsp\b/i, ['SP']], [/\bspk\b|perintah kerja/i, ['SPK']], [/kontrak|perjanjian/i, ['KONTRAK']], [/bast|serah terima/i, ['BAST']],
      [/penyelesaian|pemeriksaan/i, ['BAPHP']], [/pembayaran/i, ['BAP']], [/ku?w?itansi/i, ['KUITANSI']]];
    ctx.docs.forEach(d => d.lines.forEach(l => {
      const t = String(l.text).replace(/\s*[|\t]\s*/g, ' ').replace(/\s+/g, ' '); // garis miring dipertahankan
      const m = t.match(/^\s*(?:\d+\s+)?((?:nomor|no\.?)[^:]{3,60}):\s*(.+)$/i);
      if (!m) return;
      const label = m[1];
      const hit = MAP.find(([re]) => re.test(label));
      if (!hit) return;
      const targets = ctx.docs.filter(x => hit[1].includes(x.type) && x !== d && own[x.idx]);
      if (!targets.length) return;
      // buang bagian tanggal yang ikut di belakang nomor ("; 16 November 2026", "Tanggal ...")
      const nv = m[2].replace(/\s*(?:[;,]|\b(?:tanggal|tgl\.?)\b).*$/i, '').replace(/\s*\/\s*/g, '/');
      if (!nv.includes('/')) return; // bukan nomor surat (mis. hanya tanggal)
      const a = nomorTokens(nv);
      targets.forEach(x => {
        const b = nomorTokens(own[x.idx].v);
        if (!a.length || !b.length) return;
        // selisih 1–2 huruf pada foto hampir pasti salah baca OCR
        if ((d.source === 'ocr' || x.source === 'ocr') && U.lev(a.join('/').toUpperCase(), b.join('/').toUpperCase()) <= 2) return;
        const diffs = [];
        for (let i = 1; i <= Math.min(a.length, b.length); i++) {
          const pa = a[a.length - i], pb = b[b.length - i];
          if (pa.toUpperCase() !== pb.toUpperCase()) diffs.push(`"${pa}" vs "${pb}"`);
        }
        if (diffs.length) ctx.add('error', 'Nomor Surat', `Nomor ${x.label} di ${d.label} tidak sama dengan dokumennya`,
          `Di ${d.label}: "${U.norm(nv).slice(0, 60)}"; di ${x.label}: "${U.norm(own[x.idx].v)}". Beda: ${diffs.join(', ')}.`, [ref(d, t), ref(x, own[x.idx].t)]);
        else if (a.length !== b.length) ctx.add('info', 'Nomor Surat', `Nomor ${x.label} ditulis tidak lengkap di salah satu dokumen`,
          `Di ${d.label}: "${a.join('/')}"; di ${x.label}: "${b.join('/')}".`, [ref(d, t), ref(x, own[x.idx].t)]);
      });
    }));
  }
  function monthsMentioned(d) {
    return U.uniq((d.text.match(new RegExp(MONTHS_RE + '\\s+\\d{4}', 'gi')) || []).map(x => U.monthNum(x.split(/\s+/)[0])).filter(Boolean));
  }

  // ===================== 12. Rumus pembayaran =====================
  function rPembayaran(ctx) {
    let payPct = null;
    ctx.docs.forEach(d => d.lines.forEach(l => {
      const t = flat(l.text);
      let m = t.match(/(\d+(?:[.,]\d+)?)\s*%?\s*\/\s*(\d+)\s*%?\s*[xX×*]\s*Rp\.?\s*([\d.]+)[,\-0-9]*\s*=\s*Rp\.?\s*([\d.]+)/);
      let a, b, c, r;
      if (m) { a = parseFloat(m[1].replace(',', '.')); b = parseFloat(m[2]); c = U.parseMoney(m[3]); r = U.parseMoney(m[4]); }
      else {
        m = t.match(/(\d+(?:[.,]\d+)?)\s*%\s*[xX×*]\s*Rp\.?\s*([\d.]+)[,\-0-9]*\s*=\s*Rp\.?\s*([\d.]+)/);
        if (m) { a = parseFloat(m[1].replace(',', '.')); b = 100; c = U.parseMoney(m[2]); r = U.parseMoney(m[3]); }
      }
      if (!m || !c || r == null) return;
      const exp = a / b * c;
      if (d.type === 'BAP' || /pembayaran/i.test(d.title)) { payPct = a / b * 100; ctx.facts.bayar = r; }
      if (!U.approxEq(exp, r, 1)) ctx.add('error', 'Nilai & Perhitungan', 'Rumus pembayaran salah', `${a}/${b} × ${U.rupiah(c)} = ${U.rupiah(exp)}, tertulis ${U.rupiah(r)}.`, [ref(d, t, m.index)]);
      else ctx.pass('Nilai & Perhitungan', `Rumus pembayaran di ${d.label} benar`, `${a}/${b} × ${U.rupiah(c)} = ${U.rupiah(r)}`);
      if (ctx.facts.nilai && !U.approxEq(c, ctx.facts.nilai, 1)) ctx.add('error', 'Nilai & Perhitungan', 'Nilai dasar pembayaran berbeda dengan nilai kontrak', `${U.rupiah(c)} vs ${U.rupiah(ctx.facts.nilai)}`, [ref(d, t, m.index)]);
    }));
    // progres fisik vs pembayaran
    let prog = null, progRef = null;
    ctx.docs.forEach(d => d.lines.forEach(l => {
      const t = flat(l.text);
      const m = t.match(/(volume\s*\/\s*hasil pekerjaan|prestasi|progres|kemajuan|bobot|realisasi fisik)[^%]{0,40}?(\d{1,3}(?:[.,]\d+)?)\s*%/i);
      if (m && (d.type === 'BAPHP' || d.type === 'BAKP')) { prog = parseFloat(m[2].replace(',', '.')); progRef = ref(d, t, m.index); }
    }));
    ctx.facts.progres = prog;
    if (prog != null && payPct != null && payPct > prog + 0.01) ctx.add('error', 'Nilai & Perhitungan', 'Pembayaran melebihi progres pekerjaan',
      `Pembayaran ${payPct.toFixed(2)}% sedangkan progres/hasil pekerjaan ${prog}%.`, [progRef]);
    if (ctx.facts.terlambat && payPct >= 100 && !ctx.docs.some(d => d.type === 'BAP' && /denda/i.test(d.text)))
      ctx.add('warn', 'Nilai & Perhitungan', 'Ada indikasi terlambat, tetapi BA Pembayaran tidak memuat denda',
        `Terlambat ${ctx.facts.terlambat} hari (lihat temuan tanggal). Pembayaran tertulis ${payPct}%. Pastikan keterlambatan memang ada/tidak, lalu sesuaikan.`);
  }

  // ===================== 13. Pajak =====================
  function taxLabel(k) {
    const x = k.toUpperCase().replace(/\s+/g, ' ');
    if (/PPN/.test(x)) return 'PPN';
    if (/PPH/.test(x)) { const n = (x.match(/22|23|21/) || [])[0]; return n ? 'PPh ' + n : 'PPh 4(2)'; }
    return U.cap(k.toLowerCase()).replace('Pbjt', 'PBJT');
  }
  function rPajak(ctx) {
    const s = ctx.settings, N = ctx.facts.nilai;
    const isPBJT = ctx.category === 'mamin' || ctx.category === 'hotel';
    const taxes = [];
    ctx.docs.forEach(d => d.lines.forEach(l => {
      const t = flat(l.text);
      const m = t.match(/\b(PPN|PPh\s*(?:Pasal\s*)?(?:22|23|21|4\s*(?:ayat)?\s*\(?\s*2\s*\)?)|PBJT|Pajak Restoran|Pajak Hotel|Pajak Daerah)\b[^R\d]{0,30}?(?:(\d{1,2}(?:[.,]\d+)?)\s*%)?[^R\d]{0,20}?Rp\.?\s*([\d.]+)/i);
      if (m) taxes.push({ kind: taxLabel(m[1]), pct: m[2] ? parseFloat(m[2].replace(',', '.')) : null, amount: U.parseMoney(m[3]), d, t, idx: m.index });
      if (isPBJT && /\bPPN\b[^.]{0,25}(\d+\s*%|Rp\.?\s*\d)/i.test(t)) ctx.add('warn', 'Pajak', 'Ada penyebutan PPN untuk ' + ctx.cat.name,
        'Makanan/minuman dan jasa perhotelan adalah objek PBJT (pajak daerah), bukan objek PPN. Pastikan tidak dipungut PPN.', [ref(d, t, t.search(/\bPPN\b/))]);
    }));
    (ctx.facts.taxRows || []).forEach(r => taxes.push({ kind: taxLabel(r.label), pct: null, amount: r.value, d: r.doc, t: r.label + ' ' + U.angka(r.value), base: r.base }));
    const dpp = ctx.facts.dpp;
    taxes.forEach(tx => {
      if (!tx.amount) return;
      const pay = ctx.facts.bayar;
      const bases = U.uniq([tx.base, dpp, pay, pay && pay * 100 / 111, N, N && N * 100 / 111, N && N * 100 / 110, N && N * 11 / 12].filter(Boolean));
      let rates;
      if (/PPN/.test(tx.kind)) rates = [11, s.ppnTarif * 11 / 12];
      else if (/22/.test(tx.kind)) rates = [s.pph22];
      else if (/23/.test(tx.kind)) rates = [s.pph23];
      else if (/4/.test(tx.kind)) rates = [1.75, 2.65, 4, 3.5, 6, 10];
      else if (/PBJT|RESTORAN|HOTEL|DAERAH/.test(tx.kind)) rates = [s.pbjt];
      else return;
      if (tx.pct) rates = [tx.pct].concat(rates);
      const ok = bases.some(b => rates.some(r => U.approxEq(b * r / 100, tx.amount, Math.max(2, tx.amount * 0.002))));
      if (/PPN/.test(tx.kind) && bases.some(b => U.approxEq(b * s.ppnTarif / 100, tx.amount, 2)) && !bases.some(b => U.approxEq(b * 11 / 100, tx.amount, 2)))
        ctx.add('warn', 'Pajak', `PPN dihitung ${s.ppnTarif}% penuh`, `PPN ${U.rupiah(tx.amount)}. Untuk barang/jasa non-mewah, PPN efektif 11% (tarif ${s.ppnTarif}% × DPP nilai lain 11/12).`, [ref(tx.d, tx.t, tx.idx)]);
      else if (!ok) ctx.add('warn', 'Pajak', `Nilai ${tx.kind} perlu dicek`,
        `${tx.kind} tertulis ${U.rupiah(tx.amount)}. Perkiraan: ` + U.uniq(rates).slice(0, 3).map(r => `${r}% × ${U.rupiah(bases[0])} = ${U.rupiah(bases[0] * r / 100)}`).join('; ') + '.', [ref(tx.d, tx.t, tx.idx)]);
      else ctx.pass('Pajak', `${tx.kind} ${U.rupiah(tx.amount)} sesuai tarif`, tx.d.label);
    });
    ctx.add('info', 'Pajak', 'Ketentuan pajak untuk ' + ctx.cat.name, ctx.cat.tax + (N ? ` Nilai pesanan: ${U.rupiah(N)}.` : ''));
    if (N && N > s.materaiBatas) ctx.add('info', 'Kelengkapan', 'Kuitansi wajib bermaterai Rp10.000', `Nilai ${U.rupiah(N)} > ${U.rupiah(s.materaiBatas)}. Cek fisik materai pada kuitansi.`);
  }

  // ===================== 14. Standar harga (SSH) =====================
  function rSsh(ctx) {
    const list = (ctx.settings.ssh || []).filter(x => x && x.kw && x.max);
    if (!list.length) return;
    const t = ctx.facts.refTable;
    const tables = t ? [t] : ctx.rincian;
    let checked = 0;
    tables.forEach(tb => tb.items.forEach(it => it.uraian.forEach((u, i) => {
      const h = it.harga[i] != null ? it.harga[i] : (it.harga.length === 1 ? it.harga[0] : null);
      if (h == null) return;
      list.forEach(s => {
        if (!u.toLowerCase().includes(s.kw.toLowerCase())) return;
        checked++;
        if (h > s.max) ctx.add('error', 'Standar Harga', `Harga "${u}" melebihi standar harga`,
          `${U.rupiah(h)} > batas ${U.rupiah(s.max)}${s.satuan ? '/' + s.satuan : ''} (Pengaturan → Standar Harga).`, [ref(tb.doc, u + ' ' + U.angka(h))]);
      });
    })));
    if (checked) ctx.pass('Standar Harga', 'Harga satuan dibandingkan dengan standar harga', `${checked} item dicek`);
  }

  // ===================== 15. Khusus jenis belanja =====================
  function rKhusus(ctx) {
    const base = ctx.facts.refTable;
    const totalVol = base ? base.items.reduce((s, it) => s + (it.vols[0] || 0), 0) : null;
    // volume di BA Pemeriksaan/Penyelesaian
    if (base && totalVol) {
      docsOf(ctx, 'BAPHP', 'BAST').forEach(d => d.lines.forEach(l => {
        if (l.row < 0 || !l.cells) return;
        if (inRincian(ctx, d, l)) return;
        const m = l.text.match(/\|\s*(\d{1,3}(?:\.\d{3})*|\d+)\s*\|\s*(orang|pax|box|paket|porsi|ob|orang\s*\/\s*box|kotak|unit|buah|kamar|malam|kali|kegiatan|eksemplar|lembar)\b/i);
        if (!m) return;
        const v = U.parseMoney(m[1]);
        if (v === totalVol) {
          ctx.pass('Konsistensi Antar Dokumen', `Volume di ${d.label} (${v} ${m[2]}) sama dengan total pesanan`);
          if (/\//.test(m[2]) && base.items.some(it => it.harga.length > 1))
            ctx.add('info', 'Penulisan', `Satuan "${m[2]}" di ${d.label} kurang jelas`,
              `${v} adalah jumlah orang; tiap orang mendapat ${base.items[0].uraian.length} item (${base.items[0].uraian.join(' + ')}), jadi total ${v * base.items[0].uraian.length} kotak. Sebaiknya tulis "${v} Orang" atau rinci per item.`, [ref(d, l.text, m.index)]);
        } else if (v > 0) ctx.add('warn', 'Konsistensi Antar Dokumen', `Volume di ${d.label} berbeda dengan total pesanan`,
          `${d.label}: ${v} ${m[2]}; total volume rincian ${base.doc.label}: ${totalVol}.`, [ref(d, l.text, m.index)]);
      }));
    }

    if (ctx.category === 'mamin') {
      // daftar hadir
      const dh = docsOf(ctx, 'DAFTAR_HADIR');
      if (dh.length && totalVol) {
        let n = 0;
        dh.forEach(d => d.blocks.forEach(b => { if (b.kind === 't') b.rows.forEach(r => { const c = r.find(x => x != null); if (c && /^\s*\d{1,4}\.?\s*$/.test(c)) n++; }); }));
        if (!n) dh.forEach(d => d.lines.forEach(l => { if (/^\s*\d{1,4}[.)]\s+[A-Za-z]/.test(l.text)) n++; }));
        if (n && n < totalVol) ctx.add('warn', 'Kelengkapan', 'Jumlah peserta di daftar hadir lebih sedikit dari pesanan', `Daftar hadir: ${n} orang; pesanan: ${totalVol} pax.`);
        else if (n) ctx.pass('Kelengkapan', 'Jumlah daftar hadir sesuai pesanan', `${n} orang`);
      }
      // hari libur
      const libur = [];
      ctx.rincian.filter(t => t === base).forEach(t => t.items.forEach(it => {
        const dd = it.tanggal && U.parseDate(it.tanggal.replace(/\s*\/\s*/g, ' '));
        if (dd && (dd.getUTCDay() === 0 || dd.getUTCDay() === 6)) libur.push(U.fmtHari(dd) + ' ' + U.fmtDate(dd));
      }));
      if (libur.length) ctx.add('info', 'Tanggal & Waktu', 'Ada kegiatan pada hari Sabtu/Minggu', libur.join(', ') + '. Pastikan memang ada kegiatan di hari tersebut.');
    }

    if (ctx.category === 'hotel') {
      let ci = null, co = null;
      ctx.docs.forEach(d => d.lines.forEach(l => {
        const t = flat(l.text);
        const a = t.match(/check.?in[^0-9]{0,20}(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i); if (a && !ci) ci = { date: U.parseDate(a[1]), d, t };
        const b = t.match(/check.?out[^0-9]{0,20}(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i); if (b && !co) co = { date: U.parseDate(b[1]), d, t };
      }));
      if (ci && co && ci.date && co.date) {
        const nights = U.daysBetween(ci.date, co.date);
        ctx.facts.malam = nights;
        if (nights <= 0) ctx.add('error', 'Tanggal & Waktu', 'Tanggal check-out tidak setelah check-in', `${U.fmtDate(ci.date)} → ${U.fmtDate(co.date)}`, [ref(ci.d, ci.t)]);
        else {
          ctx.pass('Tanggal & Waktu', `Lama menginap ${nights} malam`, `${U.fmtDate(ci.date)} → ${U.fmtDate(co.date)}`);
          ctx.rincian.forEach(t => t.items.forEach(it => {
            if (/malam|night|\bmn\b/i.test(it.satuan) && it.vols[0] && it.malam == null && it.vols[0] % nights !== 0)
              ctx.add('warn', 'Nilai & Perhitungan', 'Volume kamar tidak sesuai jumlah malam', `Volume ${it.vols[0]} ${it.satuan} tidak habis dibagi ${nights} malam.`, [ref(t.doc, it.uraian.join(' '))]);
            if (it.malam != null && it.malam !== nights && /kamar|room|full ?board|inap|hotel|twin|single|double/i.test(it.uraian.join(' ')))
              ctx.add('warn', 'Nilai & Perhitungan', 'Jumlah malam di rincian berbeda dengan tanggal menginap', `Rincian: ${it.malam} malam; check-in/out: ${nights} malam.`, [ref(t.doc, it.uraian.join(' '))]);
          }));
        }
      }
      if (/full ?board/i.test(ctx.docs.map(d => d.text).join(' ')) && ctx.facts.malam === 0)
        ctx.add('warn', 'Nilai & Perhitungan', 'Paket fullboard tanpa menginap', 'Fullboard berarti menginap; untuk kegiatan tanpa menginap gunakan paket fullday/halfday.');
    }

    if (ctx.category === 'konstruksi' || ctx.category === 'konsultansi') {
      const all = ctx.docs.map(d => d.text).join(' ');
      if (!/jaminan pemeliharaan|retensi/i.test(all) && ctx.category === 'konstruksi')
        ctx.add('info', 'Kelengkapan', 'Jaminan pemeliharaan / retensi tidak disebut', 'Untuk pembayaran 100% pekerjaan konstruksi, pastikan ada jaminan pemeliharaan atau retensi 5% ditahan sampai masa pemeliharaan selesai.');
      if (/uang muka/i.test(all)) ctx.add('info', 'Nilai & Perhitungan', 'Ada uang muka', 'Pastikan pengembalian uang muka sudah dipotong secara proporsional pada pembayaran termin.');
    }
  }

  // ===================== 16. Penulisan =====================
  function rPenulisan(ctx) {
    // isian yang masih titik-titik (mis. "Kapasitas : ..........")
    const blanks = [];
    ctx.docs.forEach(d => d.lines.forEach(l => {
      const t = plain(l.text);
      const re = /([A-Za-z][A-Za-z ]{1,30}?)\s*:\s*(?:\.{6,}|…{2,}|_{6,})/g;
      let m;
      while ((m = re.exec(t))) blanks.push({ label: U.norm(m[1]), d, t, idx: m.index });
    }));
    if (blanks.length) {
      const byDoc = {};
      blanks.forEach(b => { (byDoc[b.d.label] = byDoc[b.d.label] || new Set()).add(b.label); });
      ctx.add('warn', 'Penulisan', 'Masih ada isian titik-titik yang belum diisi',
        Object.keys(byDoc).map(k => `${k}: ${Array.from(byDoc[k]).join(', ')}`).join('; ') + '.', blanks.slice(0, 6).map(b => ref(b.d, b.t, b.idx)));
    }
    // variasi penulisan nama pejabat
    ctx.persons.forEach(p => {
      const variants = U.uniq(Array.from(p.names).map(n => U.norm(n)));
      const normed = U.uniq(variants.map(v => v.toUpperCase().replace(/\s+/g, ' ')));
      if (normed.length > 1) ctx.add('info', 'Penulisan', `Penulisan nama/gelar ${p.key} tidak seragam`, normed.map(v => `"${v}"`).join(', '));
    });
    // salah ketik berbasis frekuensi kata di berkas
    const freq = {};
    ctx.docs.forEach(d => (d.text.match(/[A-Za-z]{5,}/g) || []).forEach(w => { const k = w.toLowerCase(); freq[k] = (freq[k] || 0) + 1; }));
    const words = Object.keys(freq);
    const typos = [];
    words.forEach(w => {
      if (freq[w] > 8 || w.length < 6) return;
      // hanya huruf hilang/berlebih (mis. "Prsarana" vs "Prasarana"), bukan kata lain yang sah
      const best = words.find(o => o !== w && freq[o] >= 3 && freq[o] >= freq[w] * 1.5 && Math.abs(o.length - w.length) === 1 && U.lev(o, w) === 1 && !(o.startsWith(w) || w.startsWith(o)) && !(o.endsWith(w) || w.endsWith(o)));
      if (best) typos.push(`"${w}" → "${best}"`);
    });
    // salah ketik yang sering muncul di berkas dinas
    const KNOWN = [[/\bprosentas[ei]\b|\bpresentasi(?=\s+sebesar)/gi, 'persentase'], [/\bpemerintahahan\b/gi, 'Pemerintahan'], [/\bperkantotan\b/gi, 'Perkantoran'],
      [/\bbertandatangan\b/gi, 'bertanda tangan'], [/\bkwitansi\b/gi, 'kuitansi'], [/\bijin\b/gi, 'izin'], [/\bnopember\b/gi, 'November'], [/\bpebruari\b/gi, 'Februari'], [/\bpengesyahan\b/gi, 'pengesahan']];
    const kref = [];
    KNOWN.forEach(([re, fix]) => ctx.docs.forEach(d => d.lines.forEach(l => {
      re.lastIndex = 0; const m = re.exec(l.text);
      if (m) { const k = `"${m[0]}" → "${fix}"`; if (!typos.includes(k)) typos.push(k); if (kref.length < 6) kref.push(ref(d, l.text, m.index)); }
    })));
    if (typos.length) ctx.add('info', 'Penulisan', 'Kemungkinan salah ketik', typos.slice(0, 15).join(', '), kref);
    // kata tanpa spasi
    const glued = [];
    ctx.docs.forEach(d => (d.text.match(/\b[a-z]{4,}[A-Z][a-z]{3,}\b/g) || []).forEach(w => glued.push(w)));
    if (glued.length) ctx.add('info', 'Penulisan', 'Kata menempel tanpa spasi', U.uniq(glued).slice(0, 10).map(w => `"${w}"`).join(', '));
  }

  // ===================== Jalankan =====================
  const RULES = [rKelengkapan, rRincian, rKontrakNilai, rRincianCompare, rSpesifikasi, rNilai, rAngkaTerbilang, rHariTanggal, rTanggalDokumen, rWaktu, rNip, rPejabat, rPenyedia, rNomor, rPembayaran, rPajak, rSsh, rKhusus, rPenulisan];

  function analyze(docs, category, settings) {
    const ctx = makeCtx(docs, category, settings);
    const errors = [];
    RULES.forEach(r => {
      try { r(ctx); } catch (e) { errors.push(r.name + ': ' + e.message); console.error(r.name, e); }
    });
    const order = { error: 0, warn: 1, info: 2 };
    ctx.findings.sort((a, b) => order[a.sev] - order[b.sev]);
    return {
      category, categoryName: ctx.cat.name, facts: ctx.facts, findings: ctx.findings, passes: ctx.passes, ruleErrors: errors,
      docs: docs.map(d => ({ idx: d.idx, label: d.label, type: d.type, title: d.title, file: d.file, source: d.source, date: d.date || null, lines: d.lines.length })),
      manual: M.MANUAL_COMMON.concat(ctx.cat.manual),
    };
  }

  CB.rules = { analyze, DEFAULT_SETTINGS, validateNip, nameKey };
})(globalThis.CB = globalThis.CB || {});
