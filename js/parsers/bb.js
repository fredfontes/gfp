import { parseBRL, parseDateBR, resolveDate, finalizeRows, sumRows } from '../normalize.js';

// Fatura Banco do Brasil / Ourocard (PDF): 'Data | Descrição [cidade] | País | Valor', agrupada por categoria
// ('Restaurantes', 'Saúde'...), com 'Pagamentos/Créditos', 'Outros lançamentos' e 'Compras parceladas'.
// A parcela vem no texto: 'PARC 03/03'. A data é a da compra (em parcela, a original).
const DDMM = /^(\d{2})\/(\d{2})$/;
const AMOUNT = /^R\$\s*(-)?\s*([\d.]+,\d{2})$/;
const PAYMENT = /^(pgto|pagto|pagamento)\b/i;

export default {
  bank: 'Banco do Brasil',

  detect({ kind, text }) {
    return kind === 'pdf' && /Ourocard|Banco do Brasil|bb\.com\.br/i.test(text) && /Lan[çc]amentos nesta fatura/i.test(text) ? 0.95 : 0;
  },

  async parse({ pages }) {
    // Vencimento: primeira data completa da página 1; fechamento: 'Fatura fechada em dd/mm/aaaa'.
    let due = null;
    for (const l of pages[0]?.lines ?? []) {
      const it = l.items.find(i => /^\d{2}\/\d{2}\/\d{4}$/.test(i.str.trim()));
      if (it) { due = parseDateBR(it.str.trim()); break; }
    }
    const lines = pages.flatMap(p => p.lines);
    const full = lines.map(l => l.text).join('\n');
    const mClose = full.match(/Fatura fechada em\s+(\d{2}\/\d{2}\/\d{4})/i);
    const anchor = (mClose && parseDateBR(mClose[1])) || due;
    if (!anchor) return { rows: [], notice: 'Não achei a data de fechamento desta fatura do Banco do Brasil.' };

    const mTot = full.match(/Total da Fatura\s+R\$\s*([\d.]+,\d{2})/i);
    const statedTotal = mTot ? parseBRL(mTot[1]) : null;

    const rows = [];
    for (const line of lines) {
      const its = line.items.map(i => ({ x: i.x, s: i.str.trim() })).filter(i => i.s);
      const ma = its.length ? its[its.length - 1].s.match(AMOUNT) : null;
      const md = its[0] && its[0].s.match(DDMM);
      if (!md || !ma) continue;

      const mid = its.slice(1, -1).filter(i => i.x < 440); // até a coluna 'País'
      if (!mid.length) continue;
      const joined = mid.map(i => i.s).join(' ');
      const mp = joined.match(/PARC\s*(\d{2})\/(\d{2})/i);
      let installment = null;
      if (mp && +mp[2] >= 2 && +mp[1] <= +mp[2]) installment = { n: +mp[1], total: +mp[2] };
      // O 1º item é o estabelecimento; os seguintes são cidade e/ou parcela.
      const desc = mid[0].s.replace(/\s*(?:TIT-?)?PARC\s*\d{2}\/\d{2}.*$/i, '').replace(/\s*TIT-?$/i, '').trim();
      if (!desc || /^SALDO FATURA ANTERIOR/i.test(desc)) continue;

      const value = parseBRL(ma[2]);
      const amount = ma[1] ? -value : value;
      if (amount < 0 && PAYMENT.test(desc)) continue; // pagamento da fatura anterior
      const back = installment && !/^ANUIDADE/i.test(desc) ? installment.n - 1 : 0;
      rows.push({ date: resolveDate(+md[1], +md[2], anchor, back), desc, amount, installment });
    }

    const final = await finalizeRows('Banco do Brasil', rows);
    const sum = sumRows(final);
    return { rows: final, meta: { dueDate: due, refDate: due || anchor, statedTotal, sum, ok: statedTotal == null || Math.abs(sum - statedTotal) < 0.01 } };
  },
};
