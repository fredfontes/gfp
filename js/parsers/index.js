import nubank from './nubank.js';
// Próximos: inter, c6, itau (pdf), bradesco, santander, bb, caixa, mercadopago, picpay, recargapay
const parsers = [nubank];

export async function parseFile(sniffed) {
  const scored = parsers
    .map(p => ({ p, score: p.detect(sniffed) }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score < 0.5) {
    return { bank: null, rows: [], error: 'Não reconheci este arquivo. Em breve, mais bancos.' };
  }
  const best = scored[0].p;
  return { bank: best.bank, rows: await best.parse(sniffed) };
}
