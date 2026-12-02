function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function buildSyntheticCbcPdf(lines: readonly string[]): Buffer {
  const streamCommands = ['BT', '/F1 11 Tf'];
  let y = 740;
  for (const line of lines) {
    streamCommands.push(`1 0 0 1 50 ${String(y)} Tm (${escapePdfLiteral(line)}) Tj`);
    y -= 18;
  }
  streamCommands.push('ET');
  const streamContent = `${streamCommands.join('\n')}\n`;

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${String(Buffer.byteLength(streamContent, 'utf8'))} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n';
  const chunks: string[] = [header];
  const offsets: number[] = [0];
  let currentOffset = Buffer.byteLength(header, 'utf8');

  for (const obj of objects) {
    offsets.push(currentOffset);
    chunks.push(obj);
    currentOffset += Buffer.byteLength(obj, 'utf8');
  }

  const xrefStart = currentOffset;
  const xrefLines = [`xref\n0 ${String(objects.length + 1)}\n`, '0000000000 65535 f \n'];
  for (let i = 1; i <= objects.length; i += 1) {
    const offset = offsets[i] ?? 0;
    xrefLines.push(`${String(offset).padStart(10, '0')} 00000 n \n`);
  }

  const trailer = `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xrefStart)}\n%%EOF\n`;
  chunks.push(xrefLines.join(''), trailer);

  return Buffer.from(chunks.join(''), 'utf8');
}
