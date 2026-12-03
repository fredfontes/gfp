// Descobre o tipo do arquivo olhando os bytes, não a extensão.
export async function sniff(file) {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 1024));
  const ascii = new TextDecoder('latin1').decode(head);

  if (ascii.startsWith('%PDF')) return { kind: 'pdf', buf, name: file.name };

  const text = decodeText(buf);
  if (/OFXHEADER|<OFX>/i.test(text.slice(0, 2000))) return { kind: 'ofx', buf, text, name: file.name };
  if (text.includes(';') || text.includes(',')) return { kind: 'csv', buf, text, name: file.name };
  return { kind: 'unknown', buf, text, name: file.name };
}

// Bancos brasileiros misturam UTF-8 e Latin-1. Tenta UTF-8 estrito primeiro.
export function decodeText(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}
