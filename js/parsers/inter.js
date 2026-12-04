import { parseBRL, finalizeRows, monthFromPt, isPayment, sumRows } from '../normalize.js';

// Fatura Banco Inter (PDF). O PDF do Inter costuma ser só imagem (sem texto): o app lê por OCR
// (js/pdf.js ocrPages) e entrega linhas de texto, então este parser trabalha só com o texto de cada linha,
// tolerando os erros comuns de OCR (separador '-' lido como '=', 'R$' colado ao valor, vírgula perdida).
// Linha: '05 de set. 2026  ESTABELECIMENTO  [(Parcela 01 de 12)]  -  R$ 69,45'  (crédito: '+ R$ 530,77').
// A data já traz o ano.
const ROW = /^(\d{1,2})\s+de\s+([A-Za-zçÇ]{3,4})\.?\s+(\d{4})\s+(.+?)\s+[-=—–_|~]?\s*(\+\s*)?R\$\s*([\d.,\s]+)$/;
const TOTAL_CARD = /^Total\s+CART[ÃA]O\b.*?R\$\s*([\d.,\s]+)$/i;

// '1.576,47' | '9,65' | '34917' (vírgula perdida no OCR) | '349 17'
export function parseOcrAmount(s) {
  const t = s.replace(/\s+/g, '');
  if (/^[\d.]+,\d{2}$/.test(t)) return parseBRL(t);
  const d = t.replace(/[.,]/g, '');
  return /^\d{3,}$/.test(d) ? Number(d) / 100 : NaN;
}

export default {
  bank: 'Inter',

  detect({ kind, text }) {
    return kind === 'pdf' && /Despesas da fatura/i.test(text) && /Benefici[áa]rio/i.test(text)
      && /Movimenta[çc][ãa]o/i.test(text) && /Inter\b|Loop|Super App/i.test(text) ? 0.9 : 0;
  },

  async parse({ pages }) {
    const lines = pages.flatMap(p => p.lines.map(l => l.text.replace(/\s+/g, ' ').trim())).filter(Boolean);

    const dueLine = lines.find(t => /vencimento/i.test(t) && /\d{2}\/\d{2}\/\d{4}/.test(t)) || lines.find(t => /\d{2}\/\d{2}\/\d{4}/.test(t));
    const md = dueLine && dueLine.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    const due = md ? `${md[3]}-${md[2]}-${md[1]}` : null;

    // Total declarado = soma dos 'Total CARTÃO ...' (um por cartão físico/virtual)
    let statedTotal = null;
    for (const t of lines) {
      const m = t.match(TOTAL_CARD);
      if (m) { const v = parseOcrAmount(m[1]); if (!Number.isNaN(v)) statedTotal = Math.round(((statedTotal ?? 0) + v) * 100) / 100; }
    }

    const rows = [];
    let skipped = 0;
    for (const t of lines) {
      const m = t.match(ROW);
      if (!m) { if (/^\S{1,3}\s+de\s+[a-zç]{3,4}\.?\s+\d{4}\b/i.test(t) && /R\$/.test(t)) skipped++; continue; }
      const mo = monthFromPt(m[2].toLowerCase());
      const value = parseOcrAmount(m[6]);
      if (!mo || Number.isNaN(value)) { skipped++; continue; }
      let desc = m[4].replace(/\s*[-=—–_|~]$/, '').trim();
      let installment = null;
      const mi = desc.match(/\(\s*Parcela\s+(\d{1,2})\s+de\s+(\d{1,2})\s*\)/i);
      if (mi) {
        if (+mi[2] >= 2 && +mi[1] <= +mi[2]) installment = { n: +mi[1], total: +mi[2] };
        desc = desc.replace(mi[0], '').trim();
      }
      if (!desc || isPayment(desc)) continue; // 'PAGAMENTO DE FATURA' = pagamento da fatura anterior
      rows.push({
        date: `${m[3]}-${String(mo).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`,
        desc,
        amount: m[5] ? -value : value,
        installment,
      });
    }

    const final = await finalizeRows('Inter', rows);
    const sum = sumRows(final);
    const ok = statedTotal == null || (Math.abs(sum - statedTotal) < 0.01 && !skipped);
    const out = { rows: final, meta: { dueDate: due, refDate: due || (rows.length ? rows.reduce((a, r) => (r.date > a ? r.date : a), '') : null), statedTotal, sum, ok } };
    if (skipped) out.notice = `${skipped} linha(s) da fatura não foram lidas direito pelo OCR. Confira os lançamentos.`;
    return out;
  },
};
