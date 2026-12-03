import { Buffer } from 'node:buffer';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { inspectAndExtractPdf } from '../server/dist/modules/extraction/pdf-extractor.js';
function buildPdf(pageCount, lines) {
  const body =
    'BT\n/F1 11 Tf\n' +
    lines.map((l, i) => `1 0 0 1 50 ${740 - i * 18} Tm (${l}) Tj`).join('\n') +
    '\nET\n';
  const font = 3 + pageCount,
    content = font + 1;
  const kids = Array.from({ length: pageCount }, (_, i) => `${3 + i} 0 R`).join(' ');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`,
    ...Array.from(
      { length: pageCount },
      () =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`,
    ),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${body.length} >>\nstream\n${body}endstream`,
  ];
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const x = out.length;
  out +=
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out);
}
const lines = Array.from(
  { length: 40 },
  (_, i) => `Hemoglobin ${10 + (i % 5)} g/dL 12.0 - 15.5 row ${i}`,
);
async function run(pages, runs) {
  const pdf = buildPdf(pages, lines);
  await inspectAndExtractPdf(pdf);
  const s = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    await inspectAndExtractPdf(pdf);
    s.push(performance.now() - t);
  }
  s.sort((a, b) => a - b);
  process.stdout.write(
    `${pages} page(s): median ${s[Math.floor(s.length / 2)].toFixed(0)} ms, min ${s[0].toFixed(0)}, max ${s[s.length - 1].toFixed(0)} (n=${runs})\n`,
  );
}
for (const p of [1, 5, 20]) await run(p, 15);
