// Leitura de PDF no navegador com PDF.js. Devolve linhas reconstruídas pela posição do texto,
// porque em fatura de cartão a tabela só faz sentido agrupando os trechos pela altura (y).

// Versão fixada. O worker vem do mesmo CDN.
const PDFJS_VERSION = '4.10.38';
const PDFJS_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.min.mjs`;
const WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;

let libPromise;
export function loadPdfjs() {
  if (!libPromise) {
    libPromise = import(PDFJS_URL).then(lib => {
      lib.GlobalWorkerOptions.workerSrc = WORKER_URL;
      return lib;
    });
  }
  return libPromise;
}

// pages: [{ lines: [{ y, text, items: [{ x, w, str }] }] }]
// `lib` é injetável para testar em Node com o pdfjs-dist local.
export async function extractPages(buf, lib) {
  lib = lib || await loadPdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    pages.push({ lines: groupLines(content.items) });
  }
  return pages;
}

export function groupLines(rawItems, tol = 3) {
  const items = rawItems
    .filter(i => typeof i.str === 'string' && i.str.trim() !== '')
    .map(i => ({ x: i.transform[4], y: i.transform[5], w: i.width || 0, str: i.str }));
  items.sort((a, b) => b.y - a.y || a.x - b.x);

  const lines = [];
  for (const it of items) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) <= tol) last.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    l.text = l.items.map(i => i.str.trim()).join(' ').replace(/\s{2,}/g, ' ').trim();
  }
  return lines;
}

// Texto corrido do documento, para detecção do banco.
export const pagesToText = pages => pages.map(p => p.lines.map(l => l.text).join('\n')).join('\n\f\n');
