import {
  parseBRL, splitCsvLine, fold, parseAnyDate, splitInstallment, finalizeRows,
  monthFromPt, resolveDate, parseDateBR, isPayment, sumRows,
} from '../normalize.js';

// ---------- CSV ----------
// Cabeçalho documentado (separador ';'):
// Data de Compra;Nome no Cartão;Final do Cartão;Categoria;Descrição;Parcela;Valor (em US$);Cotação (em R$);Valor (em R$)
// Formato de data e de decimal não confirmados com CSV real: aceita ISO e dd/mm/aaaa, vírgula ou ponto.
async function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const sep = lines[0].includes(';') ? ';' : ',';
  const cols = splitCsvLine(lines[0], sep).map(fold);
  const idx = name => cols.findIndex(c => c.startsWith(name));
  const iDate = idx('data de compra');
  const iDesc = idx('descricao');
  const iParc = idx('parcela');
  const iCat = idx('categoria');
  const iBrl = cols.findIndex(c => c === 'valor (em r$)');
  if (iDate < 0 || iDesc < 0 || iBrl < 0) return { rows: [] };

  const rows = [];
  for (const line of lines.slice(1)) {
    const c = splitCsvLine(line, sep);
    const date = parseAnyDate(c[iDate] || '');
    const desc = (c[iDesc] || '').trim();
    const amount = parseBRL(c[iBrl] ?? '');
    if (!date || !desc || Number.isNaN(amount)) continue;
    // O pagamento da fatura já aparece na conta corrente: não é gasto.
    if (/inclus[aã]o de pagamento/i.test(desc) || isPayment(desc)) continue;

    // Parcela: 'Única' ou 'k/N'. A data é sempre a da compra original, repetida em cada parcela.
    let installment = null;
    const m = (c[iParc] || '').match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
    if (m && +m[2] >= 2 && +m[1] <= +m[2]) installment = { n: +m[1], total: +m[2] };

    rows.push({ date, desc, amount, installment, bankCategory: iCat >= 0 ? (c[iCat] || '').trim() : '' });
  }
  return { rows: await finalizeRows('C6 Bank', rows) };
}

// ---------- PDF ----------
// Linha: '28 mar  CURSO TESTE - Parcela 8/12   50,00'  (mês em minúsculas, sem ano)
// Atenção: no PDF do C6 pagamentos e estornos também vêm com valor POSITIVO; só o texto os distingue.
const ROW = /^(\d{2})\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\s+(.+?)\s+([\d.]+,\d{2})$/i;

async function parsePdf({ pages }) {
  const lines = pages.flatMap(p => p.lines.map(l => l.text));
  const full = lines.join('\n');

  // Âncora: data de fechamento ('transações feitas até 27/11/26'); senão vencimento (dd/mm/aaaa).
  const mClose = full.match(/transa[çc][õo]es feitas at[ée]\s+(\d{2}\/\d{2}\/\d{2,4})/i);
  const anchor = (mClose && parseDateBR(mClose[1])) || (() => {
    const m = full.match(/Vencimento:?\s*\n?\s*(\d{2}\/\d{2}\/\d{4})/i);
    return m && parseDateBR(m[1]);
  })();
  if (!anchor) return { rows: [], notice: 'Não achei a data de fechamento desta fatura do C6.' };

  let statedTotal = null;
  for (const t of lines) {
    const m = t.match(/^Total a pagar\s+R\$\s*([\d.]+,\d{2})$/);
    if (m) { statedTotal = parseBRL(m[1]); break; }
  }

  const rows = [];
  let pointsCredit = 0; // pagamento com pontos abate o total da fatura, mas não é gasto
  let inTx = false;
  for (const t of lines) {
    if (/^Transa[çc][õo]es do cart[aã]o/i.test(t)) { inTx = true; continue; }
    if (/^Formas de pagamento/i.test(t)) { inTx = false; continue; }
    if (!inTx) continue;
    const m = t.match(ROW);
    if (!m) continue;
    const mo = monthFromPt(m[2]);
    let title = m[3].replace(/\s*\|\s*/g, ' ').trim(); // o PDF traz '|' separando colunas na compra internacional
    let amount = parseBRL(m[4]);

    if (/^pagamento com pontos/i.test(title)) { pointsCredit += amount; continue; }
    if (isPayment(title)) continue; // 'Pag Fatura Boleto' = pagamento da fatura anterior

    // Compra internacional vem em duas linhas: a compra (com 'USD x Cotação') e o IOF.
    const iof = title.match(/^(.*?)\s*(?:[A-Z]{2}\s+)?IOF Transa[çc][õo]es Exterior$/i);
    const usd = title.match(/^(.*?)\s*(?:[A-Z]{2}\s+)?(USD|EUR|GBP)\s+[\d.,]+\s+Cota[çc][aã]o.*$/i);
    if (iof) title = `IOF Transações Exterior - ${iof[1].trim()}`;
    else if (usd) title = usd[1].trim();

    if (/^estorno/i.test(title)) amount = -amount; // estorno vem positivo no PDF

    const { desc, installment } = splitInstallment(title);
    // Data = compra original; em parcela k/N, ela é (k-1) meses mais antiga que o fechamento.
    const back = installment ? installment.n - 1 : 0;
    rows.push({ date: resolveDate(+m[1], mo, anchor, back), desc, amount, installment });
  }

  const final = await finalizeRows('C6 Bank', rows);
  const sum = Math.round((sumRows(final) - pointsCredit) * 100) / 100;
  return {
    rows: final,
    meta: { refDate: anchor, statedTotal, sum, ok: statedTotal == null || Math.abs(sum - statedTotal) < 0.01 },
  };
}

export default {
  bank: 'C6 Bank',

  detect({ kind, text }) {
    if (kind === 'csv') {
      const head = fold(text.split(/\r?\n/)[0] || '');
      if (head.includes('data de compra') && head.includes('final do cartao') && head.includes('valor (em r$)')) return 0.95;
      if (head.includes('data de compra') && head.includes('descricao') && head.includes('parcela')) return 0.7;
    }
    if (kind === 'pdf' && /Banco C6|C6 Bank|C6 Carbon/i.test(text) && /Transa[çc][õo]es do cart[aã]o/i.test(text)) return 0.95;
    return 0;
  },

  async parse(sniffed) {
    if (sniffed.kind === 'csv') return parseCsv(sniffed.text);
    if (sniffed.kind === 'pdf') return parsePdf(sniffed);
    return { rows: [] };
  },
};
