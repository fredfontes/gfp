import { parseBRL, parseDateBR, resolveDate, finalizeRows, sumRows } from '../normalize.js';

// Dois PDFs diferentes saem do app do Mercado Pago:
//  1) a fatura detalhada: seção 'Movimentações na fatura' com 'dd/mm  DESCRIÇÃO  [Parcela k de N]  R$ valor';
//  2) só o BOLETO de pagamento, que tem valor e vencimento mas nenhum lançamento (aviso, sem dados inventados;
//     nada do boleto, como CPF ou linha digitável, é guardado).
// Na fatura detalhada a data não tem ano e, em parcela k de N, é a da compra original.
// Os lançamentos acabam na linha 'Total'; depois dela vêm 'Lançamentos futuros' e outras seções, que ficam de fora.
const ROW = /^(\d{2})\/(\d{2})\s+(.+?)(?:\s+Parcela\s+(\d{1,2})\s+de\s+(\d{1,2}))?\s+(-\s*)?R\$\s*([\d.]+,\d{2})$/;

async function parseStatement({ pages }) {
  const lines = pages.flatMap(p => p.lines.map(l => l.text));
  const full = lines.join('\n');

  const mClose = full.match(/Fechamento da fatura\s+(\d{2}\/\d{2}\/\d{4})/i);
  const mDue = full.match(/Vence em\s+(\d{2}\/\d{2}\/\d{4})/i) || full.match(/Vencimento:\s*(\d{2}\/\d{2}\/\d{4})/i);
  const due = mDue && parseDateBR(mDue[1]);
  const anchor = (mClose && parseDateBR(mClose[1])) || due;
  if (!anchor) return { rows: [], notice: 'Não achei a data de fechamento desta fatura do Mercado Pago.' };

  let statedTotal = null;
  for (const t of lines) {
    const m = t.match(/^Total\s+R\$\s*([\d.]+,\d{2})$/);
    if (m) { statedTotal = parseBRL(m[1]); break; }
  }

  const rows = [];
  let inTx = false;
  for (const t of lines) {
    if (/^Movimenta[çc][õo]es na fatura/i.test(t)) { inTx = true; continue; }
    if (!inTx) continue;
    if (/^Total\s+R\$/i.test(t)) break;
    const m = t.match(ROW);
    if (!m) continue;
    const title = m[3].trim();
    if (/^pagamento d[ae]\s+fatura/i.test(title)) continue; // pagamento da fatura anterior: não é gasto
    const installment = m[4] && +m[5] >= 2 && +m[4] <= +m[5] ? { n: +m[4], total: +m[5] } : null;
    const value = parseBRL(m[7]);
    const back = installment ? installment.n - 1 : 0;
    rows.push({
      date: resolveDate(+m[1], +m[2], anchor, back),
      desc: title,
      amount: m[6] || /^estorno/i.test(title) ? -value : value,
      installment,
    });
  }

  const final = await finalizeRows('Mercado Pago', rows);
  const sum = sumRows(final);
  return {
    rows: final,
    meta: { dueDate: due, refDate: due || anchor, statedTotal, sum, ok: statedTotal == null || Math.abs(sum - statedTotal) < 0.01 },
  };
}

export default {
  bank: 'Mercado Pago',

  detect({ kind, text }) {
    if (kind !== 'pdf' || !/Mercado\s?Pago/i.test(text)) return 0;
    if (/Movimenta[çc][õo]es na fatura/i.test(text)) return 0.95;
    const isBoleto = /Linha Digit[áa]vel/i.test(text) && /Ficha de Compensa[çc][ãa]o/i.test(text);
    return isBoleto ? 0.9 : 0;
  },

  async parse(sniffed) {
    if (/Movimenta[çc][õo]es na fatura/i.test(sniffed.text)) return parseStatement(sniffed);
    const { text } = sniffed;
    const m = text.match(/(\d{2}\/\d{2}\/\d{4})\s+([\d.]+,\d{2})/);
    const resumo = m ? ` (R$ ${parseBRL(m[2]).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}, vencimento ${m[1]})` : '';
    return {
      rows: [],
      notice: `Este PDF do Mercado Pago é só o boleto de pagamento da fatura${resumo}, sem a lista de compras. ` +
        'Baixe a fatura detalhada no app do Mercado Pago (Cartão de crédito > Fatura) e envie de novo.',
    };
  },
};
