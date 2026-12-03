import { parseBRL, makeId, splitInstallment } from '../normalize.js';

function splitCsvLine(line, sep) {
  const out = [];
  let cur = '';
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === sep && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map(c => c.trim());
}

export default {
  bank: 'Nubank',

  // Retorna confiança de 0 a 1. O orquestrador escolhe o parser com maior nota.
  detect({ kind, text }) {
    if (kind === 'csv') {
      const head = text.split(/\r?\n/)[0].toLowerCase();
      if (/date/.test(head) && /title/.test(head) && /amount/.test(head)) return 0.9;
    }
    if (kind === 'ofx' && /nubank|nu pagamentos/i.test(text)) return 0.9;
    return 0;
  },

  async parse({ kind, text }) {
    if (kind !== 'csv') return [];
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    const sep = lines[0].includes(';') ? ';' : ',';
    const cols = splitCsvLine(lines[0], sep).map(c => c.toLowerCase());
    const iDate = cols.indexOf('date');
    const iTitle = cols.indexOf('title');
    const iAmt = cols.indexOf('amount');
    const seen = new Map();
    const rows = [];
    for (const line of lines.slice(1)) {
      const c = splitCsvLine(line, sep);
      const date = c[iDate];
      const title = c[iTitle];
      const amt = parseBRL(c[iAmt]);
      if (!date || !title || Number.isNaN(amt)) continue;
      if (/^pagamento recebido/i.test(title)) continue; // pagamento da fatura não é gasto
      const { desc, installment } = splitInstallment(title);
      const key = [date, desc, amt].join('|');
      const occ = seen.get(key) || 0;
      seen.set(key, occ + 1);
      rows.push({
        date, desc, amount: amt, installment, bank: 'Nubank',
        id: await makeId('Nubank', date, desc, amt, occ),
      });
    }
    return rows;
  },
};
