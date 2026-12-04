import { parseBRL, splitInstallment, finalizeRows, parseDateBR, isPayment, sumRows } from '../normalize.js';

// RecargaPay: a data só aparece na primeira linha de cada dia (as seguintes herdam a anterior),
// o valor tem sinal INVERTIDO em relação aos outros bancos ('- R$ 7,90' = gasto, '+ R$ 14,90' = crédito),
// e o PDF tem uma seção 'Próxima fatura' com parcelas futuras que NÃO pode ser somada.
const ROW = /^(?:(\d{2}\/\d{2}\/\d{4})\s+)?(.+?)\s+([+−-])\s*R\$\s*([\d.]+,\d{2})$/;

// O nome do estabelecimento vem truncado e colado à cidade ('Loja Testerio De Janeirbra').
// Tira o 'bra' final e cidades comuns; o resto fica como está (a categorização usa trechos do nome).
const TAILS = [
  /bra$/i,
  /rio de janei\w*$/i, /sao paulo?$/i, /sao caetano d?$/i, /niteroi$/i, /osasco$/i,
  /extrema$/i, /saquarema$/i, /volta redond\w*$/i,
];
export function cleanRecargaDesc(desc) {
  let d = desc.trim();
  for (let guard = 0; guard < 4; guard++) {
    const before = d;
    for (const re of TAILS) d = d.replace(re, '').trim();
    if (d === before) break;
  }
  return d || desc.trim();
}

export default {
  bank: 'RecargaPay',

  detect({ kind, text }) {
    return kind === 'pdf' && /RecargaPay/i.test(text) && /Data\s+Transa[çc][ãa]o\s+Valor/i.test(text) ? 0.95 : 0;
  },

  async parse({ pages }) {
    const lines = pages.flatMap(p => p.lines.map(l => l.text));

    let statedTotal = null;
    for (const t of lines) {
      const m = t.match(/^Total da fatura\s+R\$\s*([\d.]+,\d{2})$/);
      if (m) { statedTotal = parseBRL(m[1]); break; }
    }

    // Vencimento: linha 'R$ 168,59 07/12/2026' (pagamento mínimo + data de vencimento)
    let refDate = null;
    for (const t of lines) {
      const m = t.match(/^R\$\s*[\d.]+,\d{2}\s+(\d{2}\/\d{2}\/\d{4})$/);
      if (m) { refDate = parseDateBR(m[1]); break; }
    }

    const rows = [];
    let inTx = false;
    let current = null;
    for (const t of lines) {
      if (/^Pr[óo]xima fatura/i.test(t)) break; // parcelas futuras: fora
      if (/^Data\s+Transa[çc][ãa]o\s+Valor$/i.test(t)) { inTx = true; continue; }
      if (!inTx) continue;
      const m = t.match(ROW);
      if (!m) continue;
      if (m[1]) current = parseDateBR(m[1]);
      if (!current) continue;

      const { desc: raw, installment } = splitInstallment(m[2]);
      if (isPayment(raw)) continue;
      const value = parseBRL(m[4]);
      // '-' = gasto (positivo no nosso formato); '+' = estorno/crédito (negativo)
      const amount = m[3] === '+' ? -value : value;
      rows.push({ date: current, desc: cleanRecargaDesc(raw), amount, installment });
    }

    const final = await finalizeRows('RecargaPay', rows);
    const sum = sumRows(final);
    return { rows: final, meta: { refDate, statedTotal, sum, ok: statedTotal == null || Math.abs(sum - statedTotal) < 0.01 } };
  },
};
