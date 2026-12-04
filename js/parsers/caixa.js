import { parseBRL, parseDateBR, resolveDate, finalizeRows, isPayment, sumRows } from '../normalize.js';

// Fatura Cartões Caixa (PDF): 'Data | Descrição | Cidade/País | Valor U$$ | Crédito/Débito'.
// O valor vem com letra no fim: '3,30D' = débito (gasto), '191,00C' = crédito (estorno).
// As páginas 2 e 3 têm duas colunas: por isso cada linha é dividida em x<300 e x>=300 e lida coluna a coluna.
const SPLIT_X = 300;
const AMOUNT = /^([\d.]+,\d{2})\s*([DC])$/;
const SKIP = /^(total da fatura anterior|obrigado pelo pagamento|saldo anterior)/i;

export default {
  bank: 'Caixa',

  detect({ kind, text }) {
    return kind === 'pdf' && /Cart[õo]es Caixa/i.test(text) && /Demonstrativo/i.test(text) && /Cidade\/Pa[íi]s/i.test(text) ? 0.95 : 0;
  },

  async parse({ pages }) {
    const vlines = []; // por página: coluna esquerda inteira, depois a direita
    for (const page of pages) {
      const left = [], right = [];
      for (const line of page.lines) {
        const l = line.items.filter(i => i.x < SPLIT_X);
        const r = line.items.filter(i => i.x >= SPLIT_X);
        if (l.length) left.push(l);
        if (r.length) right.push(r);
      }
      vlines.push(...left, ...right);
    }
    const textOf = its => its.map(i => i.str.trim()).join(' ');
    const full = vlines.map(textOf).join('\n');

    const mDue = full.match(/VENCIMENTO\s+(\d{2}\/\d{2}\/\d{4})/);
    const due = mDue && parseDateBR(mDue[1]);
    if (!due) return { rows: [], notice: 'Não achei o vencimento desta fatura da Caixa.' };
    const mTot = full.match(/valor total desta fatura\s+R\$\s*([\d.]+,\d{2})/i);
    const statedTotal = mTot ? parseBRL(mTot[1]) : null;

    const rows = [];
    for (const its0 of vlines) {
      const its = its0.map(i => i.str.trim()).filter(Boolean);
      const md = its[0] && its[0].match(/^(\d{2})\/(\d{2})$/);
      const ma = its.length >= 3 && its[its.length - 1].match(AMOUNT);
      if (!md || !ma) continue;
      const mid = its.slice(1, -1);
      const desc = mid[0];
      if (SKIP.test(desc) || isPayment(desc)) continue;
      let installment = null;
      for (const s of mid) {
        const mi = s.match(/^(\d{2})\s+DE\s+(\d{2})$/i);
        if (mi && +mi[2] >= 2 && +mi[1] <= +mi[2]) installment = { n: +mi[1], total: +mi[2] };
      }
      const value = parseBRL(ma[1]);
      rows.push({
        date: resolveDate(+md[1], +md[2], due, installment ? installment.n - 1 : 0),
        desc,
        amount: ma[2] === 'C' ? -value : value,
        installment,
      });
    }

    const final = await finalizeRows('Caixa', rows);
    const sum = sumRows(final);
    return { rows: final, meta: { dueDate: due, refDate: due, statedTotal, sum, ok: statedTotal == null || Math.abs(sum - statedTotal) < 0.01 } };
  },
};
