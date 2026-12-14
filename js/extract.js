/* CekBerkas PPHP — membaca file (Word / PDF / gambar / teks) menjadi blok teks & tabel */
(function (CB) {
  'use strict';
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

  // ---------- Word (.docx) ----------
  function runText(node) {
    // Ambil teks dari sebuah <w:p>, termasuk tab & baris baru
    let out = '';
    const walk = (n) => {
      for (const c of Array.from(n.childNodes)) {
        if (c.nodeType !== 1) continue;
        const ln = c.localName;
        if (ln === 't') out += c.textContent;
        else if (ln === 'tab') out += '\t';
        else if (ln === 'br' || ln === 'cr') out += '\n';
        else if (ln === 'noBreakHyphen') out += '-';
        else if (ln === 'txbxContent') {
          // isi kotak teks dianggap paragraf terpisah
          for (const p of Array.from(c.getElementsByTagNameNS(W, 'p'))) out += '\n' + runText(p);
        } else if (ln === 'pPr' || ln === 'rPr' || ln === 'instrText' || ln === 'delText') continue;
        else walk(c);
      }
    };
    walk(node);
    return out;
  }

  function cellText(tc) {
    const parts = [];
    for (const c of Array.from(tc.childNodes)) {
      if (c.nodeType !== 1) continue;
      if (c.localName === 'p') parts.push(runText(c));
      else if (c.localName === 'tbl') parts.push(tableRows(c).map(r => r.filter(x => x != null).join(' | ')).join('\n'));
      else if (c.localName === 'sdt') {
        const content = c.getElementsByTagNameNS(W, 'sdtContent')[0];
        if (content) parts.push(cellText(content));
      }
    }
    return parts.join('\n');
  }

  function tableRows(tbl) {
    const rows = [];
    for (const tr of Array.from(tbl.childNodes)) {
      if (tr.nodeType !== 1 || tr.localName !== 'tr') continue;
      const cells = [];
      // gridSpan → sel gabungan diwakili teks + null agar indeks kolom tetap sejajar dengan grid
      const pushTc = (tc) => {
        cells.push(cellText(tc));
        const pr = Array.from(tc.childNodes).find(n => n.localName === 'tcPr');
        const gs = pr && Array.from(pr.childNodes).find(n => n.localName === 'gridSpan');
        const span = gs ? parseInt(gs.getAttributeNS(W, 'val') || gs.getAttribute('w:val'), 10) || 1 : 1;
        for (let k = 1; k < span; k++) cells.push(null);
      };
      const trPr = Array.from(tr.childNodes).find(n => n.localName === 'trPr');
      const gb = trPr && Array.from(trPr.childNodes).find(n => n.localName === 'gridBefore');
      if (gb) for (let k = 0; k < (parseInt(gb.getAttributeNS(W, 'val') || gb.getAttribute('w:val'), 10) || 0); k++) cells.push(null);
      for (const tc of Array.from(tr.childNodes)) {
        if (tc.nodeType !== 1) continue;
        if (tc.localName === 'tc') pushTc(tc);
        else if (tc.localName === 'sdt') {
          for (const inner of Array.from(tc.getElementsByTagNameNS(W, 'tc'))) pushTc(inner);
        }
      }
      rows.push(cells);
    }
    return rows;
  }

  function bodyBlocks(container, blocks) {
    for (const c of Array.from(container.childNodes)) {
      if (c.nodeType !== 1) continue;
      if (c.localName === 'p') {
        const t = runText(c);
        // Pisahkan paragraf yang berisi baris baru menjadi beberapa blok
        for (const line of t.split('\n')) blocks.push({ kind: 'p', text: line });
      } else if (c.localName === 'tbl') {
        blocks.push({ kind: 't', rows: tableRows(c) });
      } else if (c.localName === 'sdt') {
        const content = c.getElementsByTagNameNS(W, 'sdtContent')[0];
        if (content) bodyBlocks(content, blocks);
      }
    }
  }

  async function readDocx(file) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const f = zip.file('word/document.xml');
    if (!f) throw new Error('File Word tidak valid (document.xml tidak ditemukan)');
    const xml = new DOMParser().parseFromString(await f.async('string'), 'application/xml');
    const body = xml.getElementsByTagNameNS(W, 'body')[0];
    const blocks = [];
    bodyBlocks(body, blocks);
    return { blocks, source: 'docx' };
  }

  // ---------- PDF ----------
  let pdfReady = false;
  function ensurePdf() {
    if (!pdfReady) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', location.href).href;
      pdfReady = true;
    }
  }

  function pageItemsToLines(items, view) {
    const [vx0, vy0, vx1, vy1] = view || [0, 0, 1, 1];
    const W = vx1 - vx0 || 1, H = vy1 - vy0 || 1;
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5], w = it.width || it.str.length * 4;
      const h = Math.abs(it.transform[3]) || 10;
      let row = rows.find(r => Math.abs(r.y - y) < Math.max(3, h * 0.45));
      if (!row) { row = { y, h, items: [] }; rows.push(row); }
      row.items.push({ x, w, s: it.str, h });
    }
    rows.sort((a, b) => b.y - a.y);
    return rows.map(r => {
      r.items.sort((a, b) => a.x - b.x);
      // segs: posisi tiap kolom (karakter & koordinat x) — dipakai untuk tanda tangan dua kolom
      let line = '', lastEnd = null;
      const segs = [];
      let seg = null;
      for (const it of r.items) {
        if (lastEnd != null) {
          const gap = it.x - lastEnd;
          if (gap > it.h * 1.5) { line += '\t'; seg = null; }
          else if (gap > it.h * 0.15 && !line.endsWith(' ')) line += ' ';
        }
        if (!seg) { seg = { c0: line.length, x0: it.x }; segs.push(seg); }
        line += it.s;
        lastEnd = it.x + it.w;
        seg.c1 = line.length; seg.x1 = lastEnd;
      }
      segs.forEach(g => { g.xc = (g.x0 + g.x1) / 2; });
      const top = Math.max(...r.items.map(i => r.y + i.h)), x1 = Math.max(...r.items.map(i => i.x + i.w));
      const box = [(r.items[0].x - vx0) / W, (vy1 - top) / H, (x1 - vx0) / W, (vy1 - r.y + r.h * 0.25) / H];
      return { text: line, segs, box };
    });
  }

  async function readPdf(file, progress) {
    ensurePdf();
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    const blocks = [];
    let textChars = 0;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      progress && progress(`Membaca PDF halaman ${i}/${pdf.numPages}`);
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      const lines = pageItemsToLines(tc.items, page.view);
      textChars += lines.map(l => l.text).join('').replace(/\s/g, '').length;
      pages.push({ page, lines });
    }
    // PDF hasil scan (tanpa teks) → OCR per halaman
    if (textChars < 40 * pdf.numPages) {
      for (let i = 0; i < pages.length; i++) {
        progress && progress(`PDF berupa scan — OCR halaman ${i + 1}/${pages.length} (agak lama)`);
        const canvas = await renderPage(pages[i].page);
        const r = await ocrCanvas(canvas, (p) => progress && progress(`OCR halaman ${i + 1}/${pages.length}: ${p}%`));
        r.lines.forEach(l => blocks.push({ kind: 'p', text: l.text, loc: { p: i, b: l.box } }));
        pages[i].url = await canvasUrl(r.canvas);
      }
      return { blocks, source: 'ocr', pages: pages.map(p => ({ url: p.url })) };
    }
    pages.forEach((p, pi) => p.lines.forEach(l => blocks.push({ kind: 'p', text: l.text, segs: l.segs, loc: { p: pi, b: l.box } })));
    return { blocks, source: 'pdf', pages: pages.map(p => ({ pdfPage: p.page })) };
  }

  function canvasUrl(c) {
    return new Promise(res => c.toBlob(b => res(URL.createObjectURL(b)), 'image/jpeg', 0.8));
  }
  /** gambar halaman ke-p dari file yang sudah dibaca (untuk ditampilkan saat temuan diklik) */
  async function pageImage(data, p) {
    const pg = data && data.pages && data.pages[p];
    if (!pg) return null;
    if (!pg.url && pg.pdfPage) pg.url = await canvasUrl(await renderPage(pg.pdfPage));
    return pg.url;
  }

  async function renderPage(page) {
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(3, 2000 / vp1.width);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = vp.width; canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    return canvas;
  }

  // ---------- Gambar (OCR) ----------
  let workerP = null;
  let ocrProgressCb = null;
  function getWorker() {
    if (!workerP) {
      const base = new URL('vendor/tess/', location.href).href;
      workerP = Tesseract.createWorker('ind', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core/',
        langPath: base + 'lang',
        gzip: true,
        logger: m => {
          if (ocrProgressCb && m.status === 'recognizing text') ocrProgressCb(Math.round(m.progress * 100));
        }
      }).then(async w => {
        await w.setParameters({ preserve_interword_spaces: '1' });
        return w;
      }).catch(e => { workerP = null; throw e; });
    }
    return workerP;
  }

  function loadImage(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { res(img); };
      img.onerror = () => rej(new Error('Gambar tidak bisa dibuka'));
      img.src = url;
    });
  }

  function imageToCanvas(img) {
    // Perkecil/perbesar ke lebar ±2000px, ubah ke abu-abu & tingkatkan kontras
    const target = 2000;
    const scale = Math.min(2.5, target / img.naturalWidth);
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h);
    const a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      let g = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
      g = Math.max(0, Math.min(255, (g - 128) * 1.35 + 140));
      a[i] = a[i + 1] = a[i + 2] = g;
    }
    ctx.putImageData(d, 0, 0);
    return c;
  }

  async function ocrCanvas(canvas, onProgress) {
    const w = await getWorker();
    ocrProgressCb = onProgress;
    try {
      let { data } = await w.recognize(canvas);
      let used = canvas;
      // foto miring/terbalik (mis. tabel landscape difoto tegak): coba putar bila hasilnya buruk
      const good = d => (d.text.match(/(^|\s)[A-Za-z]{4,}[.,:]?(?=\s|$)/g) || []).length; // kata yang masuk akal
      if (data.confidence < 55) {
        let best = good(data);
        for (const deg of [90, 270]) {
          const rc = rotateCanvas(canvas, deg);
          const r = (await w.recognize(rc)).data;
          const g = good(r);
          if (g > best * 1.5 && g >= 30) { data = r; best = g; used = rc; }
        }
      }
      const W = used.width, H = used.height;
      const fix = t => t.replace(/\n$/, '').replace(/ {3,}/g, '\t').trimEnd();
      const lines = data.lines && data.lines.length
        ? data.lines.map(l => ({ text: fix(l.text), box: [l.bbox.x0 / W, l.bbox.y0 / H, l.bbox.x1 / W, l.bbox.y1 / H] }))
        : data.text.split('\n').map(t => ({ text: fix(t) }));
      return { lines, canvas: used };
    } finally { ocrProgressCb = null; }
  }

  function rotateCanvas(src, deg) {
    const c = document.createElement('canvas');
    const side = deg % 180 !== 0;
    c.width = side ? src.height : src.width; c.height = side ? src.width : src.height;
    const g = c.getContext('2d');
    g.translate(c.width / 2, c.height / 2); g.rotate(deg * Math.PI / 180);
    g.drawImage(src, -src.width / 2, -src.height / 2);
    return c;
  }

  async function readImage(file, progress) {
    progress && progress('Menyiapkan OCR (pertama kali agak lama)…');
    const img = await loadImage(file);
    const canvas = imageToCanvas(img);
    const r = await ocrCanvas(canvas, p => progress && progress(`Membaca teks foto ${file.name}: ${p}%`));
    return { blocks: r.lines.map(l => ({ kind: 'p', text: l.text, loc: l.box && { p: 0, b: l.box } })), source: 'ocr', pages: [{ url: r.canvas === canvas ? URL.createObjectURL(file) : await canvasUrl(r.canvas) }] };
  }

  async function readText(file) {
    const t = await file.text();
    return { blocks: t.split(/\r?\n/).map(s => ({ kind: 'p', text: s })), source: 'txt' };
  }

  async function readFile(file, progress) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.docx') || name.endsWith('.docm')) return readDocx(file);
    if (name.endsWith('.doc')) throw new Error('Format .doc lama belum didukung. Buka di Word lalu "Save As" .docx atau PDF.');
    if (name.endsWith('.pdf') || file.type === 'application/pdf') return readPdf(file, progress);
    if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|bmp|gif|heic)$/.test(name)) return readImage(file, progress);
    if (name.endsWith('.txt')) return readText(file);
    throw new Error('Jenis file tidak didukung: ' + file.name);
  }

  CB.extract = { readFile, readDocx, readPdf, readImage, pageImage };
})(globalThis.CB = globalThis.CB || {});
