import nubank from './nubank.js';
import c6 from './c6.js';
import { bradescoAmazon, bradescoAmex } from './bradesco.js';
import recargapay from './recargapay.js';
import mercadopago from './mercadopago.js';
// Próximos: inter, itau (pdf), santander, bb, caixa, picpay

const parsers = [nubank, c6, bradescoAmazon, bradescoAmex, recargapay, mercadopago];

// Cada parser devolve { rows, meta?, notice? }.
// meta = { dueDate, statedTotal, sum, ok }: total declarado na fatura x soma dos lançamentos lidos.
export async function parseFile(sniffed) {
  const scored = parsers
    .map(p => ({ p, score: p.detect(sniffed) }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score < 0.5) {
    return { bank: null, rows: [], error: 'Não reconheci este arquivo. Em breve, mais bancos.' };
  }
  const best = scored[0].p;
  const out = await best.parse(sniffed);
  const rows = Array.isArray(out) ? out : out.rows;
  return { bank: best.label || best.bank, rows, meta: out.meta, notice: out.notice };
}
