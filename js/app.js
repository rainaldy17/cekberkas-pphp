/* CekBerkas PPHP — antarmuka */
(function (CB) {
  'use strict';
  const U = CB.util, M = CB.model, R = CB.rules, REP = CB.report;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = U.esc;

  const LS_SET = 'cb.settings.v1', LS_HIST = 'cb.history.v1';
  const state = { files: [], current: null, filter: null, lastDocs: null, live: false };
  let fileSeq = 0;

  // ---------- util UI ----------
  function toast(msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, ms || 2600);
  }
  function setProgress(msg) {
    const p = $('#progress');
    if (!msg) { p.hidden = true; return; }
    p.hidden = false; $('#progressText').textContent = msg;
  }
  function toDate(x) { return x ? (x instanceof Date ? x : new Date(x)) : null; }

  // ---------- pengaturan ----------
  function loadSettings() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(LS_SET) || '{}'); } catch (e) { s = {}; }
    return Object.assign({ nama: '', nip: '', jabatan: 'Pejabat Pemeriksa Hasil Pekerjaan', instansi: '', kota: '' }, R.DEFAULT_SETTINGS, s);
  }
  function saveSettingsObj(s) { localStorage.setItem(LS_SET, JSON.stringify(s)); }
  let settings = loadSettings();

  function fillSettingsForm() {
    $('#setNama').value = settings.nama || '';
    $('#setNip').value = settings.nip || '';
    $('#setJabatan').value = settings.jabatan || '';
    $('#setInstansi').value = settings.instansi || '';
    $('#setKota').value = settings.kota || '';
    $('#setPpn').value = settings.ppnTarif;
    $('#setPph22').value = settings.pph22;
    $('#setPph23').value = settings.pph23;
    $('#setPbjt').value = settings.pbjt;
    $('#setDenda').value = settings.dendaPermil;
    $('#setMaterai').value = settings.materaiBatas;
    const body = $('#sshBody'); body.innerHTML = '';
    (settings.ssh || []).forEach(addSshRow);
    if (!(settings.ssh || []).length) addSshRow({});
  }
  function addSshRow(x) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input type="text" class="ssh-kw" placeholder="mis. nasi box" value="${esc(x.kw || '')}"></td>
      <td><input type="number" class="ssh-max" placeholder="mis. 50000" value="${x.max || ''}"></td>
      <td><input type="text" class="ssh-sat" placeholder="pax" value="${esc(x.satuan || '')}"></td>
      <td><button class="icon-btn" title="Hapus">✕</button></td>`;
    tr.querySelector('button').onclick = () => tr.remove();
    $('#sshBody').appendChild(tr);
  }
  function readSettingsForm() {
    const num = (id, d) => { const v = parseFloat($(id).value); return isNaN(v) ? d : v; };
    settings = Object.assign({}, settings, {
      nama: $('#setNama').value.trim(), nip: $('#setNip').value.trim(), jabatan: $('#setJabatan').value.trim(),
      instansi: $('#setInstansi').value.trim(), kota: $('#setKota').value.trim(),
      ppnTarif: num('#setPpn', 12), pph22: num('#setPph22', 1.5), pph23: num('#setPph23', 2), pbjt: num('#setPbjt', 10),
      dendaPermil: num('#setDenda', 1), materaiBatas: num('#setMaterai', 5000000),
      ssh: $$('#sshBody tr').map(tr => ({ kw: $('.ssh-kw', tr).value.trim(), max: parseFloat($('.ssh-max', tr).value) || 0, satuan: $('.ssh-sat', tr).value.trim() })).filter(x => x.kw && x.max),
    });
  }

  // ---------- riwayat ----------
  function loadHist() { try { return JSON.parse(localStorage.getItem(LS_HIST) || '[]'); } catch (e) { return []; } }
  function saveHist(h) {
    try { localStorage.setItem(LS_HIST, JSON.stringify(h)); return true; }
    catch (e) { toast('Penyimpanan penuh. Hapus sebagian riwayat.'); return false; }
  }
  function saveCurrent(silent) {
    const c = state.current; if (!c) return;
    const h = loadHist();
    if (!c.histId) c.histId = 'h' + Date.now();
    const rec = { histId: c.histId, title: c.title, date: c.date, files: c.files, result: c.result, state: c.state };
    const i = h.findIndex(x => x.histId === c.histId);
    if (i >= 0) h[i] = rec; else h.unshift(rec);
    if (saveHist(h.slice(0, 200)) && !silent) toast('Tersimpan di riwayat');
    renderHist();
  }
  function renderHist() {
    const h = loadHist();
    const el = $('#histList');
    if (!h.length) { el.innerHTML = '<div class="empty">Belum ada riwayat pemeriksaan.</div>'; return; }
    el.innerHTML = h.map((x, i) => {
      const f = x.result.findings;
      const c = s => f.filter(y => y.sev === s).length;
      const k = (x.state || {}).kesimpulan;
      const badge = k === 'sesuai' ? '<span class="pill pill-ok">Sesuai</span>' : k === 'perbaikan' ? '<span class="pill pill-warn">Perbaikan</span>' : k === 'tolak' ? '<span class="pill pill-error">Ditolak</span>' : '';
      return `<div class="hist-item" data-i="${i}">
        <div class="hi"><div class="ht">${esc(x.title || (x.result.facts.penyedia || 'Paket') + ' — ' + x.result.categoryName)}</div>
        <div class="hs">${U.fmtDate(toDate(x.date))} · ${esc(x.result.categoryName)} · ${x.result.facts.nilai ? U.rupiah(x.result.facts.nilai) : ''}</div>
        <div class="hs"><span class="pill pill-error">${c('error')} salah</span> <span class="pill pill-warn">${c('warn')} cek</span> ${badge}</div></div>
        <button class="icon-btn del" title="Hapus">🗑</button></div>`;
    }).join('');
    $$('.hist-item', el).forEach(it => {
      const i = +it.dataset.i;
      $('.hi', it).onclick = () => {
        const x = loadHist()[i];
        state.current = { histId: x.histId, title: x.title, date: x.date, files: x.files, result: x.result, state: x.state || { done: {}, manual: {} } };
        state.live = false; state.filter = null;
        renderResult();
        switchView('periksa');
        $('#results').scrollIntoView({ behavior: 'smooth' });
      };
      $('.del', it).onclick = () => {
        if (!confirm('Hapus riwayat ini?')) return;
        const h2 = loadHist(); h2.splice(i, 1); saveHist(h2); renderHist();
      };
    });
  }

  // ---------- file ----------
  function kindOf(f) {
    const n = f.name.toLowerCase();
    if (n.endsWith('.docx')) return 'WORD';
    if (n.endsWith('.pdf')) return 'PDF';
    if (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|bmp)$/.test(n)) return 'FOTO';
    if (n.endsWith('.txt')) return 'TEKS';
    if (n.endsWith('.doc')) return 'DOC';
    return '?';
  }
  function addFiles(list) {
    Array.from(list).forEach(f => {
      if (state.files.some(x => x.name === f.name && x.file.size === f.size)) return;
      state.files.push({ id: ++fileSeq, file: f, name: f.name || ('foto-' + fileSeq + '.jpg'), kind: kindOf(f), status: 'siap', data: null });
    });
    renderFiles();
  }
  function renderFiles() {
    const ul = $('#fileList');
    ul.innerHTML = state.files.map((f, i) => `<li data-i="${i}">
      <span class="ftype">${f.kind}</span><span class="fname" title="${esc(f.name)}">${esc(f.name)}</span>
      <span class="fstatus">${esc(f.status)}</span>
      ${i > 0 ? '<button class="icon-btn up" title="Naikkan">↑</button>' : ''}
      <button class="icon-btn rm" title="Hapus">✕</button></li>`).join('');
    $$('li', ul).forEach(li => {
      const i = +li.dataset.i;
      $('.rm', li).onclick = () => { state.files.splice(i, 1); renderFiles(); };
      const up = $('.up', li); if (up) up.onclick = () => { const x = state.files.splice(i, 1)[0]; state.files.splice(i - 1, 0, x); renderFiles(); };
    });
    $('#runBtn').disabled = !state.files.length;
    $('#clearBtn').hidden = !state.files.length;
  }

  // ---------- jalankan pemeriksaan ----------
  async function run() {
    if (!state.files.length) return;
    $('#runBtn').disabled = true;
    try {
      for (const f of state.files) {
        if (f.data) continue;
        f.status = 'membaca…'; renderFiles();
        try {
          if (f.kind === 'PDF' && !window.pdfjsLib) throw new Error('Pembaca PDF belum termuat, coba lagi sebentar.');
          if (f.kind === 'FOTO' && !window.Tesseract) throw new Error('Pembaca foto belum termuat, coba lagi sebentar.');
          f.data = await CB.extract.readFile(f.file, setProgress);
          f.status = f.data.source === 'ocr' ? 'dibaca (OCR)' : 'dibaca';
        } catch (e) {
          console.error(e);
          f.status = 'gagal: ' + e.message; f.data = null;
        }
        renderFiles();
      }
      analyzeNow();
    } finally {
      setProgress(null);
      $('#runBtn').disabled = !state.files.length;
    }
  }

  function analyzeNow(forceCat) {
    const ok = state.files.filter(f => f.data);
    if (!ok.length) { toast('Tidak ada file yang berhasil dibaca'); return; }
    setProgress('Memeriksa…');
    const docs = M.segment(ok.map(f => ({ name: f.name, blocks: f.data.blocks, source: f.data.source })));
    state.lastDocs = docs;
    const sel = forceCat || $('#catSelect').value;
    const cat = sel && sel !== 'auto' ? sel : M.detectCategory(docs);
    const result = R.analyze(docs, cat, settings);
    const prev = state.current && state.live ? state.current : null;
    state.current = {
      histId: prev ? prev.histId : null,
      title: $('#paketName').value.trim() || guessTitle(docs, result),
      date: prev ? prev.date : new Date().toISOString(),
      files: ok.map(f => f.name),
      result: JSON.parse(JSON.stringify(result)),
      state: prev ? prev.state : { done: {}, manual: {}, kesimpulan: '', catatan: '' },
    };
    state.live = true; state.filter = null;
    setProgress(null);
    renderResult();
    saveCurrent(true);
    $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function guessTitle(docs, r) {
    for (const d of docs) for (const l of d.lines) {
      const m = U.norm(l.text).match(/^(?:\d+\s+)?(?:pekerjaan|uraian surat pesanan|nama pekerjaan|untuk pembayaran)[\s:|]+(.{8,90})$/i);
      if (m) { const t = m[1].replace(/\s*\|.*$/, '').replace(/\s+\/\s+.*$/, '').replace(/[\s/|]+$/, '').trim(); if (t.length >= 8) return t; }
    }
    return (r.facts.penyedia ? r.facts.penyedia + ' — ' : '') + r.categoryName;
  }

  // ---------- tampilan hasil ----------
  function renderResult() {
    const c = state.current, el = $('#results');
    if (!c) { el.innerHTML = ''; return; }
    const r = c.result, f = r.facts, st = c.state;
    const cnt = s => r.findings.filter(x => x.sev === s).length;
    const nE = cnt('error'), nW = cnt('warn'), nI = cnt('info');
    const verdict = nE ? ['error', `${nE} kesalahan harus diperbaiki`] : nW ? ['warn', 'Ada yang perlu dicek'] : ['ok', 'Tidak ditemukan kesalahan'];
    const catOpts = M.CATEGORIES.map(x => `<option value="${x.id}" ${x.id === r.category ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
    const per = f.periode ? `${U.fmtDate(toDate(f.periode.s))} s.d ${U.fmtDate(toDate(f.periode.e))}` : '-';

    let h = `<div class="card">
      <div class="summary-head"><h2 style="margin:0;flex:1">${esc(c.title)}</h2><span class="verdict ${verdict[0]}">${verdict[1]}</span></div>
      <div class="counts">
        ${countBox('error', nE, 'Salah')}${countBox('warn', nW, 'Perlu dicek')}${countBox('info', nI, 'Catatan')}${countBox('ok', r.passes.length, 'Sesuai')}
      </div>
      <div class="facts">
        <div class="fact"><span class="k">Jenis belanja</span><span class="v">${state.live ? `<select id="catChange">${catOpts}</select>` : esc(r.categoryName)}</span></div>
        <div class="fact"><span class="k">Penyedia</span><span class="v">${esc(f.penyedia || '-')}</span></div>
        <div class="fact"><span class="k">Nilai</span><span class="v">${f.nilai ? U.rupiah(f.nilai) : '-'}</span></div>
        <div class="fact"><span class="k">NPWP</span><span class="v">${esc(f.npwp || '-')}</span></div>
        <div class="fact"><span class="k">Periode</span><span class="v">${per}${f.jangka ? ` (${f.jangka} hari)` : ''}</span></div>
        <div class="fact"><span class="k">Dokumen</span><span class="v">${r.docs.length} bagian dari ${c.files.length} file</span></div>
        ${f.nilaiAwal ? `<div class="fact"><span class="k">Nilai awal</span><span class="v">${U.rupiah(f.nilaiAwal)} → addendum ${U.rupiah(f.nilai)}</span></div>` : ''}
        ${f.hps ? `<div class="fact"><span class="k">HPS</span><span class="v">${U.rupiah(f.hps)}</span></div>` : ''}
        ${f.penawaran ? `<div class="fact"><span class="k">Penawaran</span><span class="v">${U.rupiah(f.penawaran)}</span></div>` : ''}
        ${(f.pejabat || []).filter(x => x.roles.length).map(x => `<div class="fact"><span class="k">${esc(x.roles.join(' & ').replace('Pejabat Pemeriksa/Penerima Hasil Pekerjaan', 'PPHP').replace('Pejabat Pembuat Komitmen', 'PPK'))}</span><span class="v">${esc(x.name)}</span></div>`).join('')}
      </div>
    </div>`;

    if (r.ruleErrors && r.ruleErrors.length) h += `<div class="card small muted">Sebagian pemeriksaan gagal dijalankan: ${esc(r.ruleErrors.join('; '))}</div>`;

    const groups = [['error', 'Salah — harus diperbaiki'], ['warn', 'Perlu dicek'], ['info', 'Catatan']];
    groups.forEach(([sev, label]) => {
      if (state.filter && state.filter !== sev) return;
      const items = r.findings.map((x, i) => [x, i]).filter(([x]) => x.sev === sev);
      if (!items.length) return;
      h += `<div class="group-title">${label} (${items.length})</div>`;
      items.forEach(([x, i]) => { h += findingCard(x, i, st); });
    });
    if (!state.filter || state.filter === 'ok') {
      h += `<details class="section" ${state.filter === 'ok' ? 'open' : ''}><summary>✓ Yang sudah sesuai (${r.passes.length})</summary><div class="inner">` +
        (r.passes.length ? r.passes.map(p => `<div class="pass"><span style="color:var(--ok)">✓</span><div><div class="pt">${esc(p.title)}</div>${p.detail ? `<div class="pd">${esc(p.detail)}</div>` : ''}</div></div>`).join('') : '<p class="muted">-</p>') +
        `</div></details>`;
    }
    if (!r.findings.length && !state.filter) h += `<div class="card empty">Tidak ada temuan. 🎉</div>`;

    // daftar periksa manual
    const doneManual = r.manual.filter((_, i) => (st.manual || {})[i]).length;
    h += `<details class="section"><summary>☐ Pemeriksaan manual (${doneManual}/${r.manual.length})</summary><div class="inner">
      <p class="muted small">Hal yang harus dilihat langsung — centang bila sudah sesuai.</p>` +
      r.manual.map((m, i) => `<label class="check-item"><input type="checkbox" data-m="${i}" ${(st.manual || {})[i] ? 'checked' : ''}><span>${esc(m)}</span></label>`).join('') +
      `</div></details>`;

    // dokumen & teks hasil baca
    h += `<details class="section"><summary>📄 Dokumen yang dikenali (${r.docs.length})</summary><div class="inner">` +
      r.docs.map(d => `<div class="doc-item"><div class="dh"><div><b>${esc(d.label)}</b> <span class="muted small">— ${esc(d.file)}${d.date ? ', ' + U.fmtDate(toDate(d.date)) : ''}${d.source === 'ocr' ? ' · OCR' : ''}</span></div>
        ${state.live ? `<button class="btn btn-ghost btn-sm" data-show="${d.idx}">Lihat teks</button>` : ''}</div><div class="doc-text" id="dt${d.idx}" hidden></div></div>`).join('') +
      (state.live ? ocrEditors() : '') +
      `</div></details>`;

    // kesimpulan
    h += `<div class="card"><h2>Kesimpulan pemeriksa</h2>
      <div class="field"><select id="kesimpulan">
        <option value="">— pilih —</option>
        <option value="sesuai" ${st.kesimpulan === 'sesuai' ? 'selected' : ''}>Lengkap & sesuai — dapat diproses</option>
        <option value="perbaikan" ${st.kesimpulan === 'perbaikan' ? 'selected' : ''}>Perlu perbaikan</option>
        <option value="tolak" ${st.kesimpulan === 'tolak' ? 'selected' : ''}>Tidak dapat diterima</option>
      </select></div>
      <div class="field"><label for="catatan">Catatan</label><textarea id="catatan" placeholder="Catatan untuk penyedia / PPTK…">${esc(st.catatan || '')}</textarea></div>
      <div class="actions">
        <button class="btn btn-primary" id="btnSave">💾 Simpan</button>
        <button class="btn btn-secondary" id="btnPrint">🖨 Cetak / PDF</button>
        <button class="btn btn-secondary" id="btnWord">📝 Unduh Word</button>
      </div></div>`;
    el.innerHTML = h;
    bindResult();
  }

  function countBox(sev, n, label) {
    return `<div class="count ${sev} ${state.filter === sev ? 'active' : ''}" data-filter="${sev}" role="button" tabindex="0"><div class="n">${n}</div><div class="l">${label}</div></div>`;
  }

  function findingCard(x, i, st) {
    const refs = x.refs || [];
    const show = refs.slice(0, 2), more = refs.slice(2);
    const refHtml = r => r.loc
      ? `<li class="has-loc" data-loc="${esc(JSON.stringify(r.loc))}" data-doc="${esc(r.doc)}" role="button" tabindex="0"><span class="rd">${esc(r.doc)}</span>${esc(r.text)}<span class="loc-btn">🔍 Lihat di ${/\.pdf$/i.test(r.loc.file) ? 'PDF' : 'foto'}</span></li>`
      : `<li><span class="rd">${esc(r.doc)}</span>${esc(r.text)}</li>`;
    const done = (st.done || {})[i];
    return `<div class="finding ${x.sev} ${done ? 'done' : ''}" id="f${i}">
      <div class="fh"><span class="ft">${esc(x.title)}</span><span class="pill pill-${x.sev}">${esc(x.group)}</span></div>
      ${x.detail ? `<p class="fd">${esc(x.detail)}</p>` : ''}
      ${refs.length ? `<ul class="refs">${show.map(refHtml).join('')}${more.length ? `<div class="more" hidden>${more.map(refHtml).join('')}</div><button class="refs-more">+ ${more.length} lokasi lain</button>` : ''}</ul>` : ''}
      ${x.sev !== 'info' ? `<label class="done-toggle"><input type="checkbox" data-done="${i}" ${done ? 'checked' : ''}> sudah ditindaklanjuti</label>` : ''}
    </div>`;
  }

  function ocrEditors() {
    const ed = state.files.filter(f => f.data && f.data.source !== 'docx');
    if (!ed.length) return '';
    return `<h3>Koreksi teks hasil baca</h3><p class="muted small">Untuk PDF/foto, perbaiki teks yang salah terbaca lalu tekan "Periksa ulang".</p>` +
      ed.map(f => `<div class="field"><label>${esc(f.name)}</label><textarea class="ocr-edit" data-fid="${f.id}">${esc(f.data.blocks.map(b => b.kind === 'p' ? b.text : '').join('\n'))}</textarea></div>`).join('') +
      `<button class="btn btn-secondary" id="reOcr">Periksa ulang</button>`;
  }

  // ---------- buka foto/halaman PDF di lokasi temuan ----------
  function bindLocs() {
    $$('li.has-loc').forEach(li => {
      const open = () => openViewer(JSON.parse(li.dataset.loc), li.dataset.doc);
      li.onclick = open;
      li.onkeydown = e => { if (e.key === 'Enter') open(); };
    });
  }
  async function openViewer(loc, docLabel) {
    const f = state.files.find(x => x.name === loc.file && x.data);
    if (!f) { toast('File "' + loc.file + '" tidak ada di sesi ini. Lampirkan lagi filenya lalu periksa ulang.'); return; }
    let v = $('#viewer');
    if (!v) {
      v = document.createElement('div');
      v.id = 'viewer'; v.className = 'viewer';
      v.innerHTML = `<div class="vbar"><span class="vtitle"></span><button class="vbtn" data-v="zoom" title="Perbesar">＋</button><button class="vbtn" data-v="close" title="Tutup">✕</button></div>
        <div class="vscroll"><div class="vwrap"><img alt="Halaman dokumen"><div class="vmark"></div></div></div>`;
      document.body.appendChild(v);
      const close = () => { v.hidden = true; document.body.classList.remove('noscroll'); };
      v.querySelector('[data-v=close]').onclick = close;
      v.querySelector('[data-v=zoom]').onclick = () => zoomViewer(v);
      v.querySelector('img').ondblclick = () => zoomViewer(v);
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !v.hidden) close(); });
    }
    v.hidden = false; document.body.classList.add('noscroll');
    v.querySelector('.vtitle').textContent = (docLabel ? docLabel + ' — ' : '') + loc.file + (f.data.pages && f.data.pages.length > 1 ? ', hal. ' + (loc.p + 1) : '');
    const img = v.querySelector('img'), mark = v.querySelector('.vmark'), wrap = v.querySelector('.vwrap');
    wrap.classList.remove('zoom'); mark.hidden = true; img.removeAttribute('src');
    const url = await CB.extract.pageImage(f.data, loc.p);
    if (!url) { toast('Gambar halaman tidak tersedia'); return; }
    const [x0, y0, x1, y1] = loc.b, pad = 0.006;
    Object.assign(mark.style, { left: (x0 - pad) * 100 + '%', top: (y0 - pad) * 100 + '%', width: (x1 - x0 + 2 * pad) * 100 + '%', height: (y1 - y0 + 2 * pad) * 100 + '%' });
    img.onload = () => { mark.hidden = false; centerMark(v); };
    img.src = url;
  }
  function zoomViewer(v) {
    v.querySelector('.vwrap').classList.toggle('zoom');
    v.querySelector('[data-v=zoom]').textContent = v.querySelector('.vwrap').classList.contains('zoom') ? '－' : '＋';
    centerMark(v);
  }
  function centerMark(v) {
    const sc = v.querySelector('.vscroll'), m = v.querySelector('.vmark');
    requestAnimationFrame(() => {
      sc.scrollTop = m.offsetTop - sc.clientHeight / 2 + m.offsetHeight / 2;
      sc.scrollLeft = m.offsetLeft - sc.clientWidth / 2 + m.offsetWidth / 2;
    });
  }

  function bindResult() {
    const c = state.current, st = c.state;
    $$('[data-filter]').forEach(b => b.onclick = () => { state.filter = state.filter === b.dataset.filter ? null : b.dataset.filter; renderResult(); });
    $$('.refs-more').forEach(b => b.onclick = () => { b.previousElementSibling.hidden = false; b.remove(); bindLocs(); });
    bindLocs();
    $$('[data-done]').forEach(cb => cb.onchange = () => {
      st.done = st.done || {}; st.done[cb.dataset.done] = cb.checked;
      cb.closest('.finding').classList.toggle('done', cb.checked); saveCurrent(true);
    });
    $$('[data-m]').forEach(cb => cb.onchange = () => {
      st.manual = st.manual || {}; st.manual[cb.dataset.m] = cb.checked;
      const n = c.result.manual.filter((_, i) => st.manual[i]).length;
      cb.closest('details').querySelector('summary').textContent = `☐ Pemeriksaan manual (${n}/${c.result.manual.length})`;
      saveCurrent(true);
    });
    const cc = $('#catChange'); if (cc) cc.onchange = () => { $('#catSelect').value = cc.value; analyzeNow(cc.value); };
    $$('[data-show]').forEach(b => b.onclick = () => {
      const d = state.lastDocs && state.lastDocs.find(x => x.idx === +b.dataset.show);
      const box = $('#dt' + b.dataset.show);
      if (!box.hidden) { box.hidden = true; b.textContent = 'Lihat teks'; return; }
      box.textContent = d ? d.lines.map(l => l.text).join('\n') : '';
      box.hidden = false; b.textContent = 'Tutup';
    });
    const re = $('#reOcr'); if (re) re.onclick = () => {
      $$('.ocr-edit').forEach(t => {
        const f = state.files.find(x => x.id === +t.dataset.fid);
        if (f) {
          // tetap simpan posisi baris (agar temuan masih bisa dibuka di foto/PDF) selama jumlah barisnya sama
          const old = f.data.blocks, lines = t.value.split('\n'), same = old.length === lines.length;
          f.data = Object.assign({}, f.data, { blocks: lines.map((s, i) => ({ kind: 'p', text: s, file: f.name,
            loc: same && old[i].loc ? old[i].loc : undefined, segs: same && old[i].text === s ? old[i].segs : undefined })) });
        }
      });
      analyzeNow();
    };
    $('#kesimpulan').onchange = e => { st.kesimpulan = e.target.value; saveCurrent(true); };
    $('#catatan').oninput = e => { st.catatan = e.target.value; clearTimeout(bindResult._t); bindResult._t = setTimeout(() => saveCurrent(true), 600); };
    $('#btnSave').onclick = () => saveCurrent(false);
    $('#btnPrint').onclick = () => REP.print(c, settings);
    $('#btnWord').onclick = () => REP.downloadWord(c, settings);
  }

  // ---------- navigasi ----------
  function switchView(v) {
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === v));
    $$('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + v));
    if (v === 'riwayat') renderHist();
    window.scrollTo({ top: 0 });
  }

  // ---------- init ----------
  function init() {
    $('#catSelect').innerHTML += M.CATEGORIES.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    $$('.tab').forEach(t => t.onclick = () => switchView(t.dataset.view));
    $('#fileInput').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
    $('#cameraInput').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
    $('#clearBtn').onclick = () => { state.files = []; renderFiles(); };
    $('#runBtn').onclick = run;
    const dz = $('#dropzone');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', e => addFiles(e.dataTransfer.files));
    dz.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileInput').click(); } });

    fillSettingsForm();
    $('#sshAdd').onclick = () => addSshRow({});
    $('#saveSettings').onclick = () => { readSettingsForm(); saveSettingsObj(settings); toast('Pengaturan disimpan'); };
    $('#resetSettings').onclick = () => {
      if (!confirm('Kembalikan pengaturan pajak & standar harga ke bawaan? (Identitas tetap)')) return;
      settings = Object.assign({}, R.DEFAULT_SETTINGS, { nama: settings.nama, nip: settings.nip, jabatan: settings.jabatan, instansi: settings.instansi, kota: settings.kota });
      saveSettingsObj(settings); fillSettingsForm(); toast('Pengaturan dikembalikan');
    };
    $('#exportHist').onclick = () => {
      const blob = new Blob([JSON.stringify({ app: 'cekberkas-pphp', v: 1, settings, history: loadHist() }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = 'cekberkas-cadangan-' + new Date().toISOString().slice(0, 10) + '.json'; a.click();
    };
    $('#importHist').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        const cur = loadHist(), ids = new Set(cur.map(x => x.histId));
        const add = (data.history || []).filter(x => !ids.has(x.histId));
        saveHist(cur.concat(add).sort((a, b) => (b.date || '').localeCompare(a.date || '')));
        if (data.settings && confirm('Pulihkan juga pengaturan dari cadangan?')) { settings = Object.assign(loadSettings(), data.settings); saveSettingsObj(settings); fillSettingsForm(); }
        renderHist(); toast(add.length + ' riwayat dipulihkan');
      } catch (err) { toast('File cadangan tidak valid'); }
      e.target.value = '';
    };
    renderFiles();
    renderHist();

    // PWA
    let deferred = null;
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; $('#installBtn').hidden = false; });
    $('#installBtn').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('#installBtn').hidden = true; };
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', init) : init();
  CB.app = { state, addFiles, run, analyzeNow };
})(globalThis.CB = globalThis.CB || {});
