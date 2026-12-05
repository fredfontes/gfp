import nubank from './nubank.js';
import c6 from './c6.js';
import { bradescoAmazon, bradescoAmex } from './bradesco.js';
import recargapay from './recargapay.js';
import mercadopago from './mercadopago.js';
import itau from './itau.js';
import bb from './bb.js';
import caixa from './caixa.js';
import inter from './inter.js';
import santander from './santander.js';
// Próximo: picpay

const parsers = [nubank, c6, bradescoAmazon, bradescoAmex, recargapay, mercadopago, itau, bb, caixa, inter, santander];

// Cada parser devolve { rows, meta?, notice? }.
// meta = { dueDate, statedTotal, sum, ok }: total declarado na fatura x soma dos lançamentos lidos.
// Parser com maior nota de reconhecimento (ou null).
export function pickParser(sniffed) {
  const scored = parsers
    .map(p => ({ p, score: p.detect(sniffed) }))
    .sort((a, b) => b.score - a.score);
  return scored.length && scored[0].score >= 0.5 ? scored[0].p : null;
}

export async function parseFile(sniffed) {
  // `sniffed.parser`: banco já reconhecido na primeira leitura por OCR (a releitura em colunas pode perder o título)
  const best = sniffed.parser || pickParser(sniffed);
  if (!best) {
    return { bank: null, rows: [], error: 'Não reconheci este arquivo. Em breve, mais bancos.' };
  }
  const out = await best.parse(sniffed);
  const rows = Array.isArray(out) ? out : out.rows;
  return { bank: best.label || best.bank, rows, meta: out.meta, notice: out.notice };
}
