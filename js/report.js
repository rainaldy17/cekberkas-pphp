/* CekBerkas PPHP — laporan hasil pemeriksaan (cetak / PDF / Word) */
(function (CB) {
  'use strict';
  const U = CB.util;
  const SEV = { error: 'Salah', warn: 'Perlu dicek', info: 'Catatan', ok: 'Sesuai' };
  const KESIMPULAN = {
    sesuai: 'Dokumen LENGKAP dan SESUAI, dapat diproses lebih lanjut.',
    perbaikan: 'Dokumen PERLU DIPERBAIKI sesuai catatan di atas sebelum diproses lebih lanjut.',
    tolak: 'Dokumen TIDAK DAPAT DITERIMA.',
  };

  function toDate(x) { return x ? (x instanceof Date ? x : new Date(x)) : null; }

  function build(rec, settings) {
    const r = rec.result, f = r.facts || {};
    const per = f.periode ? `${U.fmtDate(toDate(f.periode.s))} s.d ${U.fmtDate(toDate(f.periode.e))}` : '-';
    const rows = [
      ['Nama paket', rec.title || '-'],
      ['Jenis belanja', r.categoryName],
      ['Penyedia', f.penyedia || '-'],
      ['NPWP', f.npwp || '-'],
      ['Nilai pesanan/kontrak', f.nilai ? U.rupiah(f.nilai) + ' (' + U.cap(U.terbilang(f.nilai)) + ' Rupiah)' : '-'],
      ['Periode pelaksanaan', per + (f.jangka ? ` — ${f.jangka} hari` : '')],
    ].concat(f.nilaiAwal ? [['Nilai setelah addendum', U.rupiah(f.nilai) + ' (awal ' + U.rupiah(f.nilaiAwal) + ')']] : [])
     .concat(f.hps ? [['HPS', U.rupiah(f.hps)]] : [])
     .concat(f.penawaran ? [['Harga penawaran', U.rupiah(f.penawaran)]] : [])
     .concat((f.pejabat || []).filter(x => x.roles.length).map(x => [x.roles.join(' & '), x.name + (x.nip ? ' (NIP ' + x.nip + ')' : '')]))
     .concat([
      ['Dokumen diperiksa', r.docs.map(d => d.label).join(', ')],
      ['Tanggal pemeriksaan', U.fmtDate(toDate(rec.date))],
    ]);
    const findings = r.findings.filter(x => x.sev !== 'info' || rec.includeInfo !== false);
    const cnt = s => r.findings.filter(x => x.sev === s).length;
    const st = rec.state || {};
    const e = U.esc;
    let h = `<div class="rep">
      <h1>LAPORAN HASIL PEMERIKSAAN ADMINISTRASI</h1>
      <div class="sub">Dokumen Hasil Pekerjaan Pengadaan Barang/Jasa</div>
      <table class="plain">${rows.map(([k, v]) => `<tr><td style="width:32%">${e(k)}</td><td style="width:2%">:</td><td>${e(v)}</td></tr>`).join('')}</table>
      <p><b>Ringkasan:</b> ${cnt('error')} temuan salah, ${cnt('warn')} perlu dicek, ${cnt('info')} catatan, ${r.passes.length} pemeriksaan sesuai.</p>
      <p><b>A. Temuan</b></p>`;
    if (findings.length) {
      h += `<table><thead><tr><th style="width:4%">No</th><th style="width:16%">Aspek</th><th>Uraian temuan</th><th style="width:18%">Dokumen</th><th style="width:11%">Tingkat</th><th style="width:10%">Tindak lanjut</th></tr></thead><tbody>`;
      findings.forEach((x, i) => {
        const id = r.findings.indexOf(x);
        h += `<tr><td>${i + 1}</td><td>${e(x.group)}</td><td><b>${e(x.title)}</b>${x.detail ? '<br>' + e(x.detail) : ''}</td><td>${e(U.uniq((x.refs || []).map(z => z.doc)).join(', ') || '-')}</td><td>${SEV[x.sev]}</td><td>${(st.done || {})[id] ? 'Sudah' : ''}</td></tr>`;
      });
      h += `</tbody></table>`;
    } else h += `<p>Tidak ada temuan.</p>`;
    if (r.passes.length) {
      h += `<p><b>B. Pemeriksaan yang sesuai</b></p><table><tbody>` +
        r.passes.map((p, i) => `<tr><td style="width:4%">${i + 1}</td><td>${e(p.title)}${p.detail ? ' — ' + e(p.detail) : ''}</td></tr>`).join('') + `</tbody></table>`;
    }
    h += `<p><b>C. Pemeriksaan manual</b></p><table><thead><tr><th style="width:4%">No</th><th>Uraian</th><th style="width:14%">Hasil</th></tr></thead><tbody>` +
      r.manual.map((m, i) => `<tr><td>${i + 1}</td><td>${e(m)}</td><td>${(st.manual || {})[i] ? 'Sesuai' : '—'}</td></tr>`).join('') + `</tbody></table>`;
    h += `<p><b>D. Kesimpulan</b></p><p>${e(KESIMPULAN[st.kesimpulan] || 'Belum ditetapkan.')}</p>`;
    if (st.catatan) h += `<p><b>Catatan pemeriksa:</b><br>${e(st.catatan).replace(/\n/g, '<br>')}</p>`;
    const s = settings || {};
    h += `<div class="sig">${e(s.kota ? s.kota + ', ' : '')}${U.fmtDate(toDate(rec.date))}<br>${e(s.jabatan || 'Pejabat Pemeriksa Hasil Pekerjaan')}<br><br><br><br>
      <b><u>${e(s.nama || '..............................')}</u></b><br>NIP. ${e(s.nip || '..............................')}</div>
      <p style="font-size:8pt;color:#666;margin-top:24px">Dibuat dengan CekBerkas PPHP — pemeriksaan otomatis sebagai alat bantu; keputusan akhir pada pemeriksa.</p></div>`;
    return h;
  }

  function print(rec, settings) {
    const area = document.getElementById('printArea');
    area.innerHTML = build(rec, settings);
    setTimeout(() => window.print(), 50);
  }

  function downloadWord(rec, settings) {
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>Laporan Pemeriksaan</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>@page{size:21cm 33cm;margin:2cm 2cm 2cm 2.5cm}body{font-family:"Times New Roman";font-size:11pt}
h1{font-size:14pt;text-align:center;text-decoration:underline;margin:0}.sub{text-align:center;margin-bottom:12pt}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:3pt 5pt;vertical-align:top;font-size:10.5pt}
th{background:#eee}table.plain td{border:none}.sig{margin-left:55%;text-align:center;margin-top:24pt}</style></head>
<body>${build(rec, settings)}</body></html>`;
    const blob = new Blob(['﻿', html], { type: 'application/msword' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Laporan Pemeriksaan - ' + (rec.title || 'Paket').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60) + '.doc';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }

  CB.report = { build, print, downloadWord, SEV };
})(globalThis.CB = globalThis.CB || {});
