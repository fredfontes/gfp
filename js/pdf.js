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
export async function extractPages(buf, lib, password) {
  lib = lib || await loadPdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf.slice(0)), password }).promise;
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

// ---------- OCR (faturas que são só imagem, como a do Inter) ----------
// Só é carregado quando o PDF não tem texto. A imagem da página nunca sai do aparelho: o CDN entrega o código
// do OCR e o modelo de idioma; o reconhecimento roda no navegador.
const TESS_VERSION = '5.1.1';
const TESS_URL = `https://cdn.jsdelivr.net/npm/tesseract.js@${TESS_VERSION}/dist/tesseract.esm.min.js`;

export const hasText = pages => pages.some(p => p.lines.length > 0);

// PDF com senha: PasswordException (code 1 = precisa de senha, 2 = senha incorreta). A senha só vive em memória.
export const isPasswordError = e => !!e && e.name === 'PasswordException';

// Devolve o mesmo formato de extractPages. `onProgress(paginaAtual, total)` é opcional.
export async function ocrPages(buf, onProgress, lib, password) {
  lib = lib || await loadPdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf.slice(0)), password }).promise;
  const T = await import(TESS_URL);
  const createWorker = T.createWorker || (T.default && T.default.createWorker);
  const worker = await createWorker('por');
  await worker.setParameters({ tessedit_pageseg_mode: '4' }); // coluna única: melhor para tabelas de fatura
  const pages = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      if (onProgress) onProgress(p, doc.numPages);
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: 4 }); // ~290 dpi
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      const { data } = await worker.recognize(canvas);
      canvas.width = canvas.height = 0;
      const lines = (data.lines || []).map(l => ({
        y: l.bbox ? l.bbox.y0 : 0,
        text: (l.text || '').replace(/\s+/g, ' ').trim(),
        items: (l.words || []).map(w => ({ x: w.bbox ? w.bbox.x0 : 0, w: w.bbox ? w.bbox.x1 - w.bbox.x0 : 0, str: w.text })),
      })).filter(l => l.text);
      pages.push({ lines });
    }
  } finally {
    await worker.terminate();
  }
  return pages;
}
