import { parseBRL, parseDateBR, resolveDate, finalizeRows, isPayment, sumRows } from '../normalize.js';

// Fatura Itaú (PDF): seção 'Lançamentos: compras e saques' com 'DATA | ESTABELECIMENTO | [k/N] | VALOR EM R$'.
// A linha seguinte é a categoria/cidade ('DIVERSOS .SAO PAULO') e não tem data, então é ignorada.
// A data não tem ano e, em parcela k/N, é a da compra original.
const MAX_X = 350;
const ROW = /^(\d{2})\/(\d{2})\s+(.+?)(?:\s+(\d{2})\/(\d{2}))?\s+(-\s*)?([\d.]+,\d{2})$/;

export default {
  bank: 'Itaú',

  detect({ kind, text }) {
    return kind === 'pdf' && /Ita[úu]/i.test(text) && /Lan[çc]amentos:\s*(compras e saques|produtos e servi)/i.test(text) ? 0.9 : 0;
  },

  async parse({ pages }) {
    // A página de lançamentos tem uma coluna à direita (juros, encargos): lê só o que está à esquerda de MAX_X.
    const lines = pages.flatMap(p => p.lines.map(l => l.items.filter(i => i.x < MAX_X).map(i => i.str.trim()).filter(Boolean).join(' ')).filter(Boolean));
    const full = pages.flatMap(p => p.lines.map(l => l.text)).join('\n');

    const mDue = full.match(/Vencimento:\s*(\d{2}\/\d{2}\/\d{4})/i);
    const due = mDue && parseDateBR(mDue[1]);
    if (!due) return { rows: [], notice: 'Não achei o vencimento desta fatura do Itaú.' };

    // Compara com 'Lançamentos atuais' (compras do período), que não inclui juros nem saldo de meses anteriores.
    const mTot = full.match(/Lan[çc]amentos atuais\s+(?:R\$\s*)?([\d.]+,\d{2})/i);
    const statedTotal = mTot ? parseBRL(mTot[1]) : null;

    const rows = [];
    let inTx = false;
    for (const t of lines) {
      const sec = t.match(/^Lan[çc]amentos:\s*(.+)$/i);
      if (sec) { inTx = !/encargos/i.test(sec[1]); continue; }
      if (/^Total dos lan[çc]amentos/i.test(t)) { inTx = false; continue; }
      if (!inTx) continue;
      const m = t.match(ROW);
      if (!m) continue;
      const title = m[3].trim();
      if (isPayment(title) || /^pagamento\s+efetuado/i.test(title)) continue;
      let installment = null;
      if (m[4] && +m[5] >= 2 && +m[4] <= +m[5]) installment = { n: +m[4], total: +m[5] };
      const value = parseBRL(m[7]);
      rows.push({
        date: resolveDate(+m[1], +m[2], due, installment ? installment.n - 1 : 0),
        desc: title,
        amount: m[6] ? -value : value,
        installment,
      });
    }

    const final = await finalizeRows('Itaú', rows);
    const sum = sumRows(final);
    return { rows: final, meta: { dueDate: due, refDate: due, statedTotal, sum, ok: statedTotal == null || Math.abs(sum - statedTotal) < 0.01 } };
  },
};
