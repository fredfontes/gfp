import {
  parseBRL, splitInstallment, splitCsvLine, finalizeRows, monthFromPt, resolveDate, sumRows,
} from '../normalize.js';

// Pagamento da fatura anterior ('Pagamento recebido' no CSV, 'Pagamento em 27 SET' no PDF): não é gasto.
const NU_PAYMENT = /^pagamento (recebido|em\b)/i;

// ---------- CSV (colunas date, title, amount; data ISO, ponto decimal) ----------
async function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const sep = lines[0].includes(';') ? ';' : ',';
  const cols = splitCsvLine(lines[0], sep).map(c => c.toLowerCase());
  const iDate = cols.indexOf('date');
  const iTitle = cols.indexOf('title');
  const iAmt = cols.indexOf('amount');
  const rows = [];
  for (const line of lines.slice(1)) {
    const c = splitCsvLine(line, sep);
    const date = c[iDate];
    const title = c[iTitle];
    const amt = parseBRL(c[iAmt]);
    if (!date || !title || Number.isNaN(amt)) continue;
    if (NU_PAYMENT.test(title)) continue;
    const { desc, installment } = splitInstallment(title);
    rows.push({ date, desc, amount: amt, installment });
  }
  return { rows: await finalizeRows('Nubank', rows) };
}

// ---------- PDF ----------
// Linha de lançamento: '21 SET [•••• 1234] Descrição [- Parcela 4/6]   R$ 35,61'  (crédito: '−R$ 40,08')
const ROW = /^(\d{2})\s+([A-Za-zçÇ]{3})\s+(?:[•·●*]{2,}\s*\d{4}\s+)?(.+?)\s+([−–-])?\s*R\$\s*([\d.]+,\d{2})$/;
const DUE = /(?:fatura|vencimento:?)\s+(\d{2})\s+([A-Za-zçÇ]{3})\s+(\d{4})/i;

async function parsePdf({ pages }) {
  const lines = pages.flatMap(p => p.lines.map(l => l.text));

  // Âncora de ano: vencimento ('28 OUT 2026'). Lançamentos nunca passam dele.
  let due = null;
  for (const t of lines) {
    const m = t.match(DUE);
    const mo = m && monthFromPt(m[2]);
    if (mo) { due = `${m[3]}-${String(mo).padStart(2, '0')}-${m[1]}`; break; }
  }
  if (!due) return { rows: [], notice: 'Não achei o vencimento nesta fatura do Nubank.' };

  const statedTotal = (() => {
    for (const t of lines) {
      const m = t.match(/^Total a pagar\s+R\$\s*([\d.]+,\d{2})$/);
      if (m) return parseBRL(m[1]);
    }
    return null;
  })();

  const rows = [];
  let inTx = false;
  for (const t of lines) {
    if (/^TRANSA[ÇC][ÕO]ES\s+DE\b/i.test(t)) { inTx = true; continue; }
    if (!inTx) continue;
    if (/^Em cumprimento à regulação/i.test(t)) break;
    const m = t.match(ROW);
    const mo = m && monthFromPt(m[2]);
    if (!mo) continue;
    const title = m[3].trim();
    if (NU_PAYMENT.test(title)) continue;
    const value = parseBRL(m[5]);
    const { desc, installment } = splitInstallment(title);
    // Nubank mostra a data da parcela cobrada neste período (não a da compra original).
    rows.push({
      date: resolveDate(+m[1], mo, due),
      desc,
      amount: m[4] ? -value : value,
      installment,
    });
  }
  const final = await finalizeRows('Nubank', rows);
  const sum = sumRows(final);
  return {
    rows: final,
    meta: { dueDate: due, refDate: due, statedTotal, sum, ok: statedTotal == null || Math.abs(sum - statedTotal) < 0.01 },
  };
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
    if (kind === 'pdf' && /Nu Pagamentos S\.A\./i.test(text) && /TRANSA[ÇC][ÕO]ES\s+DE\b/i.test(text)) return 0.95;
    return 0;
  },

  async parse(sniffed) {
    if (sniffed.kind === 'csv') return parseCsv(sniffed.text);
    if (sniffed.kind === 'pdf') return parsePdf(sniffed);
    return { rows: [] };
  },
};
