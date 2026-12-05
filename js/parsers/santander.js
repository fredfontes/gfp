import { parseBRL, parseDateBR, resolveDate, finalizeRows, sumRows } from '../normalize.js';

// Fatura Santander (PDF, só imagem: lida por OCR em duas colunas, ver `ocrSplits`).
// 'Detalhamento da Fatura' tem, por cartão, as seções 'Pagamento e Demais Créditos', 'Parcelamentos' e 'Despesas'
// com linhas 'dd/mm DESCRIÇÃO [k/N] VALOR'. Uma mesma linha de OCR pode trazer mais de um lançamento,
// por isso a busca é global. A data não tem ano e, em parcela k/N, é a da compra original.
const ROW = /(?<![\d/])(\d{2})\/(\d{2})\s+([A-Za-z0-9][^\n]*?)\s+(?:(\d{2})\/(\d{2})\s+)?(-?[\d.]+,\d{2})(?![\d,])/g;
const ocrSplits = [0.49];

export default {
  bank: 'Santander',
  ocrSplits,

  detect({ kind, text }) {
    // OCR de PDF impresso/baixa resolução pode errar o título; qualquer um dos marcadores da fatura basta
    if (kind !== 'pdf') return 0;
    if (/Santander/i.test(text) && /Detalham|Saldo Desta Fatura|Total a Pagar|Pagamento M[íi]nimo/i.test(text)) return 0.9;
    // o logo é imagem e o OCR pode não lê-lo: dois títulos próprios desta fatura bastam
    return /Detalham\w* da Fatura/i.test(text) && /Saldo Desta Fatura/i.test(text) ? 0.6 : 0;
  },

  async parse({ pages }) {
    const lines = pages.flatMap(p => p.lines.map(l => l.text.replace(/\s+/g, ' ').trim())).filter(Boolean);
    const full = lines.join('\n');

    const mDue = full.match(/Total a Pagar[\s\S]{0,120}?(\d{2}\/\d{2}\/\d{4})/i) || full.match(/(\d{2}\/\d{2}\/\d{4})/);
    const due = mDue && parseDateBR(mDue[1]);
    if (!due) return { rows: [], notice: 'Não achei o vencimento desta fatura do Santander.' };

    const mTot = full.match(/Saldo Desta Fatura\s+(?:R\$\s*)?([\d.]+,\d{2})/i) || full.match(/Total a Pagar[\s\S]{0,60}?R\$\s*([\d.]+,\d{2})/i);
    const statedTotal = mTot ? parseBRL(mTot[1]) : null;

    const rows = [];
    let inDetail = !/Detalham/i.test(full); // sem o título (OCR ruim), lê desde o começo
    for (const t of lines) {
      if (/Detalham/i.test(t)) inDetail = true;
      if (!inDetail) continue;
      for (const m of t.matchAll(ROW)) {
        const value = parseBRL(m[6]);
        if (!value) continue; // 'ANUIDADE ... 0,00': isenta
        const title = m[3].trim().replace(/\s+[|(]\w?\)?$/, '');
        if (/^pagamento\b/i.test(title) || /^saldo\b/i.test(title)) continue;
        let installment = null;
        if (m[4] && +m[5] >= 2 && +m[4] <= +m[5]) installment = { n: +m[4], total: +m[5] };
        rows.push({
          date: resolveDate(+m[1], +m[2], due, installment ? installment.n - 1 : 0),
          desc: title,
          amount: value,
          installment,
        });
      }
    }

    const final = await finalizeRows('Santander', rows);
    const sum = sumRows(final);
    return { rows: final, meta: { dueDate: due, refDate: due, statedTotal, sum, ok: statedTotal == null || Math.abs(sum - statedTotal) < 0.01 } };
  },
};
