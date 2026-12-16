/* CekBerkas PPHP — model: jenis dokumen, jenis belanja, pemecahan dokumen, tabel rincian */
(function (CB) {
  'use strict';
  const U = CB.util;

  // ---------- Jenis dokumen (dikenali dari judul) ----------
  const DOC_TYPES = [
    { id: 'ADDENDUM', name: 'Addendum / Perubahan Kontrak', re: /^(ADDENDUM|ADENDUM|AMANDEMEN|PERUBAHAN KONTRAK|SURAT PERJANJIAN PERUBAHAN|CONTRACT CHANGE ORDER|CCO)\b/ },
    { id: 'SP', name: 'Surat Pesanan', re: /^SURAT PESANAN\b/ },
    { id: 'SPK', name: 'Surat Perintah Kerja (SPK)', re: /^SURAT PERINTAH KERJA\b|^SPK\b/ },
    { id: 'SPMK', name: 'Surat Perintah Mulai Kerja', re: /^SURAT PERINTAH MULAI KERJA\b|^SPMK\b/ },
    { id: 'KONTRAK', name: 'Surat Perjanjian / Kontrak', re: /^(SURAT PERJANJIAN|PERJANJIAN KERJA|KONTRAK)\b/ },
    { id: 'PENAWARAN', name: 'Surat Penawaran', re: /^SURAT PENAWARAN\b|^PENAWARAN HARGA\b/ },
    { id: 'HPS', name: 'Harga Perkiraan Sendiri (HPS)', re: /^(HARGA PERKIRAAN SENDIRI|HPS)\b/ },
    { id: 'BAKP', name: 'BA Kemajuan / Prestasi Pekerjaan', re: /^BERITA ACARA (KEMAJUAN|PRESTASI|PROGRES)/ },
    { id: 'BAPHP', name: 'BA Pemeriksaan / Penyelesaian Hasil Pekerjaan', re: /^BERITA ACARA (PEMERIKSAAN|PENYELESAIAN|HASIL PEMERIKSAAN|PENERIMAAN HASIL)/ },
    { id: 'BAST', name: 'BA Serah Terima', re: /^BERITA ACARA SERAH TERIMA\b|^BAST\b/ },
    { id: 'BAP', name: 'BA Pembayaran', re: /^BERITA ACARA PEMBAYARAN\b/ },
    { id: 'PERMOHONAN', name: 'Surat Permohonan Pembayaran', re: /^SURAT PERMOHONAN (PEMBAYARAN|PENCAIRAN)|^PERMOHONAN PEMBAYARAN/ },
    { id: 'KUITANSI', name: 'Kuitansi', re: /^(KUITANSI|KWITANSI|KWITANSI\s*\/\s*BUKTI|BUKTI PEMBAYARAN)\b/ },
    { id: 'FAKTUR_PAJAK', name: 'Faktur Pajak', re: /^FAKTUR PAJAK\b/ },
    { id: 'INVOICE', name: 'Invoice / Nota / Faktur Tagihan', re: /^(INVOICE|NOTA( PESANAN| TAGIHAN| PENJUALAN)?|FAKTUR|TAGIHAN|BILL)\b/ },
    { id: 'SURAT_JALAN', name: 'Surat Jalan / Tanda Terima Barang', re: /^(SURAT JALAN|DELIVERY ORDER|TANDA TERIMA BARANG)\b/ },
    { id: 'DAFTAR_HADIR', name: 'Daftar Hadir', re: /^DAFTAR HADIR\b|^ABSENSI\b/ },
    { id: 'DOKUMENTASI', name: 'Dokumentasi / Foto', re: /^(DOKUMENTASI|FOTO KEGIATAN|LAMPIRAN FOTO)\b/ },
    { id: 'LAPORAN', name: 'Laporan Pekerjaan', re: /^LAPORAN (AKHIR|PEKERJAAN|PENDAHULUAN|ANTARA|KEGIATAN)\b/ },
    { id: 'RESUME', name: 'Resume Belanja / Kontrak', re: /^RESUME\b|^RINGKASAN KONTRAK\b/ },
    { id: 'NOTA_DINAS', name: 'Nota Dinas', re: /^NOTA DINAS\b/ },
    { id: 'BA_NEGOSIASI', name: 'BA Klarifikasi & Negosiasi', re: /^BERITA ACARA (KLARIFIKASI|NEGOSIASI|HASIL PENGADAAN)/ },
  ];
  const TYPE_BY_ID = Object.fromEntries(DOC_TYPES.map(t => [t.id, t]));

  // ---------- Jenis belanja ----------
  const CATEGORIES = [
    {
      id: 'mamin', name: 'Makan & Minum',
      kw: /\b(makan|makanan|minum|minuman|mamin|snack|nasi box|nasi kotak|konsumsi|kudapan|katering|catering|coffee break|prasmanan)\b/i,
      required: [['SP', 'SPK', 'KONTRAK'], ['BAPHP'], ['BAST'], ['KUITANSI', 'INVOICE']],
      recommended: ['DAFTAR_HADIR', 'DOKUMENTASI', 'BAP'],
      tax: 'Makanan/minuman dari restoran/rumah makan/katering adalah objek PBJT (pajak daerah, umumnya 10%), bukan PPN. Jasa katering juga dapat dipotong PPh 23 (2%). Sesuaikan dengan Perda setempat.',
      manual: ['Daftar hadir peserta ditandatangani & jumlahnya sesuai pesanan', 'Foto dokumentasi konsumsi tiap lokasi/tanggal', 'Nota/bon asli dari penyedia', 'Menu & isi paket sesuai spesifikasi pesanan'],
    },
    {
      id: 'hotel', name: 'Hotel / Paket Meeting',
      kw: /\b(hotel|penginapan|kamar|fullboard|full board|fullday|full day|halfday|half day|paket meeting|meeting package|fullboard meeting|resort|check.?in|check.?out|wisma)\b/i,
      required: [['SP', 'SPK', 'KONTRAK'], ['BAPHP'], ['BAST'], ['KUITANSI', 'INVOICE']],
      recommended: ['DAFTAR_HADIR', 'DOKUMENTASI', 'BAP'],
      tax: 'Jasa perhotelan adalah objek PBJT (pajak daerah, umumnya 10%), bukan PPN. Sewa ruang meeting dapat dipotong PPh 23 / PPh 4(2) tergantung jenisnya.',
      manual: ['Bill/folio hotel asli sesuai jumlah kamar & malam', 'Rooming list / daftar hadir peserta', 'Tarif paket tidak melebihi Standar Harga Satuan', 'Foto dokumentasi kegiatan'],
    },
    {
      id: 'konstruksi', name: 'Pekerjaan Konstruksi',
      kw: /\b(konstruksi|pembangunan|rehabilitasi|renovasi|pemeliharaan gedung|pengecoran|betonisasi|pengaspalan|drainase|saluran|jalan lingkungan|talud|jembatan|RAB|rencana anggaran biaya)\b/i,
      required: [['KONTRAK', 'SPK'], ['SPMK'], ['BAPHP'], ['BAST'], ['BAP'], ['KUITANSI']],
      recommended: ['BAKP', 'DOKUMENTASI', 'FAKTUR_PAJAK'],
      tax: 'PPN 11% efektif (tarif 12% × DPP 11/12) + PPh Pasal 4 ayat (2) final sesuai kualifikasi usaha (PP 9/2022: 1,75% kecil; 2,65% menengah/besar; 4% tanpa sertifikat).',
      manual: ['Cek fisik volume pekerjaan sesuai kontrak/RAB', 'Foto progres 0%, 50%, 100%', 'Jaminan pemeliharaan / retensi', 'Back up data perhitungan volume (MC)'],
    },
    {
      id: 'konsultansi', name: 'Jasa Konsultansi',
      kw: /\b(konsultan|konsultansi|perencanaan|pengawasan|kajian|studi|penyusunan dokumen|DED|tenaga ahli)\b/i,
      required: [['KONTRAK', 'SPK'], ['SPMK'], ['BAPHP'], ['BAST'], ['BAP'], ['KUITANSI']],
      recommended: ['LAPORAN', 'FAKTUR_PAJAK'],
      tax: 'PPN 11% efektif + PPh 23 (2%) untuk konsultansi non-konstruksi; konsultansi konstruksi PPh 4(2) final (3,5% bersertifikat / 6% tidak).',
      manual: ['Laporan (pendahuluan/antara/akhir) diterima lengkap', 'Daftar tenaga ahli sesuai kontrak', 'Produk/keluaran sesuai KAK'],
    },
    {
      id: 'jasa', name: 'Jasa Lainnya (sewa, cetak, dll)',
      kw: /\b(sewa|rental|cetak|percetakan|penggandaan|fotokopi|dekorasi|sound system|tenda|kebersihan|cleaning|publikasi|spanduk|baliho|banner|dokumentasi video|jasa)\b/i,
      required: [['SP', 'SPK', 'KONTRAK'], ['BAPHP'], ['BAST'], ['KUITANSI', 'INVOICE']],
      recommended: ['DOKUMENTASI', 'BAP', 'FAKTUR_PAJAK'],
      tax: 'PPN 11% efektif (bila penyedia PKP) + PPh 23 (2%) atas jasa/sewa (sewa tanah/bangunan: PPh 4(2) 10%).',
      manual: ['Hasil jasa/barang cetakan sesuai spesifikasi & jumlah', 'Foto dokumentasi', 'Masa sewa sesuai tanggal pelaksanaan'],
    },
    {
      id: 'barang', name: 'Pengadaan Barang',
      kw: /\b(barang|ATK|alat tulis|komputer|laptop|printer|meubel|mebel|kursi|meja|perlengkapan|peralatan|bahan|material|seragam|unit)\b/i,
      required: [['SP', 'SPK', 'KONTRAK'], ['BAPHP'], ['BAST'], ['KUITANSI', 'INVOICE']],
      recommended: ['SURAT_JALAN', 'FAKTUR_PAJAK', 'BAP', 'DOKUMENTASI'],
      tax: 'PPN 11% efektif (tarif 12% × DPP 11/12; tarif 12% penuh hanya barang mewah) bila penyedia PKP + PPh 22 (1,5%) oleh bendahara.',
      manual: ['Barang diperiksa fisik: jumlah, merek/tipe, kondisi baik', 'Spesifikasi sesuai kontrak/SP', 'Surat jalan / tanda terima ditandatangani', 'Kartu garansi (bila ada)'],
    },
  ];
  const CAT_BY_ID = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));

  const MANUAL_COMMON = [
    'Tanda tangan semua pihak lengkap (basah/TTE)',
    'Stempel/cap penyedia & dinas sesuai',
    'Materai Rp10.000 pada kuitansi (nilai di atas Rp5 juta)',
    'Nomor & tanggal surat sudah diisi sebelum diproses',
  ];

  // ---------- Pemecahan menjadi dokumen ----------
  // frasa judul yang masih bisa dikenali walau awal judul terpotong/terlipat di foto
  const OCR_KEYS = [
    [/ACARA SERAH TERIMA|SERAH TERIMA HASIL|SERAH TERIMA PEKERJAAN/, 'BAST'],
    [/ACARA PEMBAYARAN/, 'BAP'],
    [/ACARA (PEMERIKSAAN|PENYELESAIAN)|PENYELESAIAN HASIL PEKERJAAN/, 'BAPHP'],
    [/PERINTAH KERJA|^SURAT PERINTAH$/, 'SPK'],
    [/RESUME BELANJA|RINGKASAN KONTRAK/, 'RESUME'],
    [/^SURAT PESANAN$/, 'SP'],
    [/^K[UW]{1,2}ITANSI$/, 'KUITANSI'],
  ];
  function ocrTitleType(text) {
    for (let seg of String(text).split(/\t+/)) {
      seg = U.norm(seg).replace(/^([^A-Za-z]*[A-Za-z]{1,2}[^A-Za-z]+)+(?=[A-Z]{3})/, ''); // buang sisa huruf acak di depan
      const tt = titleType(seg);
      if (tt) return tt;
      const letters = seg.replace(/[^A-Za-z]/g, '');
      if (letters.length < 8 || seg.length > 80) continue;
      if (letters.replace(/[^A-Z]/g, '').length / letters.length < 0.8) continue; // judul selalu huruf besar
      const up = seg.toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
      const hit = OCR_KEYS.find(([re]) => re.test(up));
      if (hit) return hit[1];
    }
    return null;
  }
  // dokumen tanpa judul terbaca: tebak dari isinya
  function guessType(text) {
    const head = text.split('\n').slice(0, 20);
    for (const l of head) { const t = ocrTitleType(l); if (t) return t; }
    if (/(sudah|telah)\s+(di)?terima\s+dari/i.test(text) && /(jumlah\s+uang|uang\s+sejumlah|untuk\s+(keperluan|pembayaran))/i.test(text)) return 'KUITANSI';
    if (/nomor\s+spk|spk\s+ini/i.test(text)) return 'SPK';
    return null;
  }

  function titleType(text) {
    const raw = U.norm(text);
    let t = raw.toUpperCase().replace(/[^A-Z0-9 /&().-]/g, '').trim();
    if (!t || t.startsWith('LAMPIRAN')) return null;
    // judul berhuruf renggang dari PDF: "S U R A T  P E S A N A N"
    const spaced = /^([A-Z] ){3,}[A-Z]\b/.test(t);
    if (spaced) t = t.replace(/\b([A-Z]) (?=[A-Z]\b)/g, '$1').replace(/ /g, '');
    if (t.length > 90) return null;
    // kalimat isi (huruf kecil) yang kebetulan diawali nama dokumen, mis. "Surat Pesanan (SP) Nomor : ... Tanggal"
    if (!spaced && /[a-z]/.test(raw) && /\b(nomor|tanggal|tgl)\b/i.test(raw)) return null;
    for (const dt of DOC_TYPES) {
      const re = spaced ? (dt.reC || (dt.reC = new RegExp(dt.re.source.replace(/ /g, '').replace(/\\b/g, '')))) : dt.re;
      if (re.test(t)) return dt.id;
    }
    return null;
  }

  /** files: [{name, blocks, source}] → docs */
  function segment(files) {
    const docs = [];
    for (const f of files) {
      let cur = null;
      const start = (type, title) => {
        cur = { type, title: title || (type ? TYPE_BY_ID[type].name : f.name), file: f.name, source: f.source, blocks: [] };
        docs.push(cur);
      };
      f.blocks.forEach((b, bi) => {
        if (!b.file) b.file = f.name;
        let tt = null, ttText = '';
        if (b.kind === 'p') {
          tt = f.source === 'ocr' ? ocrTitleType(b.text) : titleType(b.text); ttText = b.text;
          // judul dipecah dua baris: "BERITA ACARA" / "SERAH TERIMA HASIL PEKERJAAN"
          const nx = f.blocks[bi + 1];
          if ((!tt || tt === 'BAKP') && /^\s*(BERITA\s+ACARA|SURAT)\s*$/i.test(b.text) && nx && nx.kind === 'p') {
            const t2 = titleType(U.norm(b.text) + ' ' + U.norm(nx.text));
            if (t2) { tt = t2; ttText = U.norm(b.text) + ' ' + U.norm(nx.text); }
          }
        }
        else {
          // judul yang diletakkan di dalam tabel (baris awal, satu sel terisi)
          for (const r of b.rows.slice(0, 2)) {
            const filled = r.filter(c => c != null && U.norm(c));
            // satu sel terisi, atau sel pertama berisi judul pendek (mis. "SURAT PESANAN (SP)" di samping "SATUAN KERJA")
            const cands = filled.length === 1 ? filled : filled.slice(0, 1).filter(c => String(c).length < 60);
            for (const c of cands) {
              const first = String(c).split('\n').map(U.norm).find(Boolean) || '';
              tt = titleType(first);
              if (tt) { ttText = first; break; }
            }
            if (tt) break;
          }
        }
        {
          if (tt) {
            const b_text = ttText;
            // judul berulang berturut-turut (mis. "RESUME BELANJA" dua kali) → tetap satu dokumen
            const trivial = cur && cur.type === tt && cur.blocks.filter(x => x.kind === 't' || U.norm(x.text)).length <= 2;
            if (!trivial) start(tt, U.norm(b_text));
          }
        }
        if (!cur) start(null, null);
        cur.blocks.push(b);
      });
    }
    // buang "dokumen" yang hanya berisi kop surat sebelum judul pertama, gabungkan ke dokumen setelahnya
    const out = [];
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      if (!d.type && i + 1 < docs.length && docs[i + 1].file === d.file && textOf(d).length < 400) {
        docs[i + 1].blocks = d.blocks.concat(docs[i + 1].blocks);
        continue;
      }
      out.push(d);
    }
    // foto tanpa judul: tebak dari isi, atau anggap halaman lanjutan dokumen sebelumnya
    for (let i = 0; i < out.length; i++) {
      const d = out[i];
      if (d.type || d.source !== 'ocr') continue;
      const g = guessType(textOf(d));
      if (g) { d.type = g; d.title = TYPE_BY_ID[g].name; continue; }
      const prev = out[i - 1];
      if (prev && prev.source === 'ocr') {
        prev.blocks = prev.blocks.concat(d.blocks);
        if (!prev.file.split(' + ').includes(d.file)) prev.file += ' + ' + d.file;
        out.splice(i--, 1);
      }
    }
    // label unik
    const count = {};
    out.forEach(d => { count[d.type || d.file] = (count[d.type || d.file] || 0) + 1; });
    const seen = {};
    out.forEach((d, i) => {
      d.idx = i;
      const k = d.type || d.file;
      seen[k] = (seen[k] || 0) + 1;
      const base = d.type ? shortName(d.type) : 'Dokumen (' + d.file + ')';
      d.label = count[k] > 1 ? base + ' #' + seen[k] : base;
      d.lines = flatten(d);
      d.text = d.lines.map(l => l.text).join('\n');
    });
    return out;
  }

  function shortName(type) {
    return ({ ADDENDUM: 'Addendum', HPS: 'HPS', SP: 'Surat Pesanan', SPK: 'SPK', SPMK: 'SPMK', KONTRAK: 'Kontrak', PENAWARAN: 'Penawaran', BAKP: 'BA Kemajuan',
      BAPHP: 'BA Pemeriksaan/Penyelesaian', BAST: 'BAST', BAP: 'BA Pembayaran', PERMOHONAN: 'Permohonan Pembayaran',
      KUITANSI: 'Kuitansi', FAKTUR_PAJAK: 'Faktur Pajak', INVOICE: 'Invoice/Nota', SURAT_JALAN: 'Surat Jalan',
      DAFTAR_HADIR: 'Daftar Hadir', DOKUMENTASI: 'Dokumentasi', LAPORAN: 'Laporan', RESUME: 'Resume',
      NOTA_DINAS: 'Nota Dinas', BA_NEGOSIASI: 'BA Negosiasi' })[type] || type;
  }

  function cellStr(c) { return c == null ? '' : String(c); }

  function flatten(doc) {
    const lines = [];
    doc.blocks.forEach((b, bi) => {
      if (b.kind === 'p') {
        if (U.norm(b.text)) lines.push({ text: b.text, block: bi, row: -1, segs: b.segs });
      } else {
        b.rows.forEach((r, ri) => {
          const cells = r.filter(c => c != null).map(c => cellStr(c).split('\n').map(s => s.trim()).join(' / '));
          const t = cells.join(' | ');
          if (U.norm(t.replace(/[|/]/g, ''))) lines.push({ text: t, block: bi, row: ri, cells: r });
        });
      }
    });
    return lines;
  }

  function textOf(d) {
    return d.blocks.map(b => b.kind === 'p' ? b.text : b.rows.map(r => r.join(' ')).join(' ')).join(' ');
  }

  // ---------- Deteksi jenis belanja ----------
  function detectCategory(docs) {
    const text = docs.map(d => d.text).join('\n');
    const scores = CATEGORIES.map(c => {
      const re = new RegExp(c.kw.source, 'gi');
      return { id: c.id, n: (text.match(re) || []).length };
    });
    // beri bobot: konstruksi/hotel/mamin lebih spesifik daripada "barang"/"jasa"
    const w = { mamin: 1.3, hotel: 1.4, konstruksi: 1.2, konsultansi: 1.2, jasa: 0.9, barang: 0.7 };
    scores.forEach(s => s.score = s.n * (w[s.id] || 1));
    scores.sort((a, b) => b.score - a.score);
    return scores[0].score > 0 ? scores[0].id : 'barang';
  }

  // ---------- Tabel rincian (volume × harga) ----------
  const H = {
    no: /^(NO|NOMOR|NO URUT)$/,
    tanggal: /TANGGAL|HARI|TGL/,
    lokasi: /LOKASI|TEMPAT|KECAMATAN|DESA|KELURAHAN/,
    uraian: /URAIAN|NAMA BARANG|JENIS|BARANG|PEKERJAAN|ITEM|DESKRIPSI|NAMA PAKET|KEGIATAN|MENU|KETERANGAN BARANG|NAMA PRODUK|PRODUK|LAYANAN/,
    vol: /^VOL|VOLUME|QTY|KUANTITAS|BANYAK|KUANTUM|JUMLAH BARANG|JML BARANG|JML\.? ?UNIT|^JUMLAH UNIT/,
    satuan: /^SAT$|^SATUAN$|^SAT /,
    harga: /HARGA SATUAN|HARGA \/|^HARGA$|^HARGA \(RP\)$|HARGA PER|TARIF|^HRG/,
    jumlah: /JUMLAH HARGA|TOTAL HARGA|JUMLAH \(RP\)|^JUMLAH RP|^TOTAL|^JUMLAH$|NILAI|SUB ?TOTAL|JUMLAH BIAYA/,
    malam: /MALAM|HARI SEWA|DURASI|LAMA/,
  };

  function headerMap(row) {
    const map = {};
    row.forEach((c, i) => {
      if (c == null) return;
      const t = U.normKey(c);
      if (!t) return;
      if (map.no == null && H.no.test(t)) { map.no = i; return; }
      if (map.harga == null && H.harga.test(t)) { map.harga = i; return; }
      if (map.jumlah == null && H.jumlah.test(t) && !(t === 'JUMLAH' && map.vol == null && !row.some(x => x && H.vol.test(U.normKey(x))))) { map.jumlah = i; return; }
      if (map.vol == null && (H.vol.test(t) || t === 'JUMLAH')) { map.vol = i; return; }
      if (map.satuan == null && H.satuan.test(t)) { map.satuan = i; return; }
      if (map.malam == null && H.malam.test(t)) { map.malam = i; return; }
      if (map.tanggal == null && H.tanggal.test(t)) { map.tanggal = i; return; }
      if (map.lokasi == null && H.lokasi.test(t)) { map.lokasi = i; return; }
      if (map.uraian == null && H.uraian.test(t)) { map.uraian = i; return; }
    });
    return map;
  }

  function cellRaw(row, i) { return i == null ? '' : cellStr(row[i]); }

  function nums(s) {
    return cellStr(s).split(/\n| \/ /).map(x => x.trim()).filter(x => x !== '');
  }

  /** Ambil semua tabel rincian dari dokumen (Word) */
  function rincianTables(doc) {
    const out = [];
    doc.blocks.forEach((b, bi) => {
      if (b.kind !== 't') return;
      for (let hi = 0; hi < Math.min(b.rows.length, 4); hi++) {
        let map = headerMap(b.rows[hi]);
        // header dua baris (mis. Volume → Angka | Satuan)
        if (map.vol != null && b.rows[hi + 1]) {
          const sub = b.rows[hi + 1].map(c => U.normKey(c || ''));
          const ai = sub.findIndex(x => x === 'ANGKA');
          if (ai >= 0) { map.vol = ai; const si = sub.findIndex(x => x === 'SATUAN'); if (si >= 0) map.satuan = si; }
        }
        if (map.vol == null || (map.harga == null && map.jumlah == null)) continue;
        const t = { doc, block: bi, header: hi, map, items: [], totals: [], terbilang: null };
        for (let ri = hi + 1; ri < b.rows.length; ri++) {
          const r = b.rows[ri];
          const rowText = r.filter(c => c != null).join(' ');
          const key = U.normKey(rowText);
          if (/TERBILANG/.test(key)) {
            const m = rowText.match(/terbilang\s*:?\s*["“”']?([A-Za-z\s]+?)["“”']?\s*$/i);
            t.terbilang = { text: m ? m[1] : rowText, row: ri };
            continue;
          }
          const volS = cellRaw(r, map.vol), hargaS = cellRaw(r, map.harga), jumS = cellRaw(r, map.jumlah);
          const labelCells = r.filter((c, i) => c != null && i !== map.jumlah && i !== map.harga).map(c => U.normKey(c)).join(' ');
          const isTotal = /\b(SUB ?TOTAL|TOTAL|JUMLAH|GRAND|PPN|PPH|PAJAK|PBJT|DISKON|POTONGAN|DPP)\b/.test(labelCells) && !U.parseMoney(volS);
          if (isTotal) {
            let val = U.parseMoney(jumS);
            if (val == null) { // ambil angka terakhir di baris
              const vals = r.filter(c => c != null).map(c => U.parseMoney(c)).filter(v => v != null);
              val = vals.length ? vals[vals.length - 1] : null;
            }
            if (val != null) t.totals.push({ label: labelCells.trim(), value: val, row: ri });
            continue;
          }
          const vols = nums(volS).map(U.parseMoney);
          const hargas = nums(hargaS);
          const jumlah = U.parseMoney(jumS);
          if (!vols.length || vols[0] == null) continue;
          if (map.harga == null && jumlah == null) continue;
          const item = {
            row: ri,
            no: cellRaw(r, map.no).trim(),
            tanggal: U.norm(cellRaw(r, map.tanggal)),
            lokasi: U.norm(cellRaw(r, map.lokasi)),
            uraian: cellStr(r[map.uraian] != null ? r[map.uraian] : '').split('\n').map(U.norm).filter(Boolean),
            satuan: U.norm(cellRaw(r, map.satuan)),
            vols, hargaRaw: hargas, harga: hargas.map(U.parseMoney), jumlah,
            malam: map.malam != null ? U.parseMoney(cellRaw(r, map.malam)) : null,
          };
          t.items.push(item);
        }
        if (t.items.length) out.push(t);
        break;
      }
    });
    return out;
  }

  /** Rincian dari baris teks (PDF/foto). Mendukung baris lanjutan tanpa nomor, kolom tanggal & kondisi. */
  function rincianFromLines(doc) {
    const MONEY = '(?:Rp\\.?\\s*)?(\\d{1,3}(?:\\.\\d{3})+|\\d{3,})(?:,-|,00|-)?';
    const tail = new RegExp('^(.*?)\\s+(\\d{1,6}(?:[.,]\\d+)?)\\s+([A-Za-z][A-Za-z./]{0,14}(?:\\s[A-Za-z./]{1,10})?)\\s+' + MONEY + '\\s+' + MONEY + '\\s*$');
    const tables = [];
    let cur = null, lastNo = '', lastTgl = '';
    const close = () => { if (cur && cur.items.length) tables.push(cur); cur = null; };
    doc.lines.forEach((l, li) => {
      if (l.row >= 0) return;
      const t = U.norm(l.text);
      const tot = t.match(/^(?:.*\s)?(sub ?total|total|jumlah|grand total)\s*:?\s*(?:Rp\.?\s*)?(\d{1,3}(?:\.\d{3})+)(?:,-|,00|-)?\s*$/i);
      if (tot && cur) { cur.totals.push({ label: tot[1].toUpperCase(), value: U.parseMoney(tot[2]), row: li, line: li }); return; }
      const tb = t.match(/terbilang\s*:?\s*["“”']?\s*([A-Za-z][A-Za-z\s]+?)\s*["“”']?\s*$/i);
      if (tb && cur) { cur.terbilang = { text: tb[1], row: li }; close(); return; }
      const m = t.match(tail);
      if (!m) { if (cur && cur.totals.length) close(); return; }
      let pre = m[1].trim(), no = '', tgl = '';
      const nm = pre.match(/^(\d{1,3})[.)]?\s+(.*)$/); if (nm) { no = nm[1]; pre = nm[2]; }
      const dm = pre.match(/^(\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}\s+[A-Za-z]{3,10}\s+\d{4})\s+(.*)$/); if (dm) { tgl = dm[1]; pre = dm[2]; }
      pre = pre.replace(/\s+(baik|rusak|lengkap|sesuai)$/i, '').trim();
      if (!pre || /^(no|uraian|nama barang)\b/i.test(pre)) return;
      if (!cur) cur = { doc, fromText: true, map: {}, items: [], totals: [], terbilang: null, block: -1 };
      if (no) { lastNo = no; lastTgl = tgl; } else if (!tgl) tgl = lastTgl;
      cur.items.push({ row: li, line: li, no: no || lastNo, tanggal: tgl, lokasi: '', uraian: [pre], satuan: m[3].trim(), vols: [U.parseMoney(m[2])],
        hargaRaw: [m[4]], harga: [U.parseMoney(m[4])], jumlah: U.parseMoney(m[5]), malam: null });
    });
    close();
    return tables;
  }

  CB.model = { DOC_TYPES, TYPE_BY_ID, CATEGORIES, CAT_BY_ID, MANUAL_COMMON, segment, detectCategory, rincianTables, rincianFromLines, titleType, shortName, flatten };
})(globalThis.CB = globalThis.CB || {});
