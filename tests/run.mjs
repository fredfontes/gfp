// Testes rápidos, sem dependências: node tests/run.mjs
// Todas as faturas aqui são SINTÉTICAS (dados inventados). Nunca coloque fatura real neste repositório.
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { parseBRL, parseDateBR, inferYear, splitInstallment, resolveDate } from '../js/normalize.js';
import { categorize, detectSubscriptions } from '../js/categories.js';
import { pagesToText } from '../js/pdf.js';
import { parseFile } from '../js/parsers/index.js';
import { brandFor } from '../js/brands.js';
import { groupByCategory, invoiceStats, invoiceLabel, monthLabel, fmtDate } from '../js/report.js';

const here = dirname(fileURLToPath(import.meta.url));
let failed = 0;
const eq = (actual, expected, label) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) console.log('ok  ', label);
  else { failed++; console.log('FAIL', label, '\n   obtido:  ', JSON.stringify(actual), '\n   esperado:', JSON.stringify(expected)); }
};

// ---- helpers para montar páginas de PDF sintéticas: cada item é [x, texto] ----
const line = (...items) => ({ items: items.map(([x, str]) => ({ x, str })), text: items.map(i => i[1]).join(' ') });
const pdf = (...pages) => {
  const p = pages.map(lines => ({ lines }));
  return { kind: 'pdf', pages: p, text: pagesToText(p) };
};
const brief = rows => rows.map(r => [r.date, r.amount, r.installment ? `${r.installment.n}/${r.installment.total}` : null, r.desc]);

// ---- normalização ----
eq(parseBRL('1.234,56'), 1234.56, 'parseBRL milhar e vírgula');
eq(parseBRL('−R$ 40,08'), -40.08, 'parseBRL sinal de menos unicode (Nubank)');
eq(parseBRL('- R$ 7,90'), -7.9, 'parseBRL "- R$"');
eq(parseBRL('691,62 -'), -691.62, 'parseBRL sinal no final (Bradesco)');
eq(parseBRL('55.90'), 55.9, 'parseBRL ponto decimal');
eq(parseDateBR('25/12/26'), '2026-12-25', 'parseDateBR');
eq(inferYear('28/12', '2027-01-10'), '2026-12-28', 'inferYear');
eq(splitInstallment('Loja - Parcela 3/6'), { desc: 'Loja', installment: { n: 3, total: 6 } }, 'parcela "Parcela 3/6"');
eq(splitInstallment('LOJA SAO PAULO(12/12)'), { desc: 'LOJA SAO PAULO', installment: { n: 12, total: 12 } }, 'parcela "(12/12)"');
eq(splitInstallment('Loja (1/5)'), { desc: 'Loja', installment: { n: 1, total: 5 } }, 'parcela "(1/5)"');
eq(splitInstallment('Loja 01/01').installment, null, 'parcela 1/1 não é parcelamento');
eq(resolveDate(28, 12, '2027-01-10'), '2026-12-28', 'resolveDate virada de ano');
eq(resolveDate(5, 12, '2026-12-05', 11), '2025-12-05', 'resolveDate parcela 12/12 = compra um ano antes');
eq(resolveDate(10, 1, '2026-12-05', 10), '2026-01-10', 'resolveDate parcela 11/11');

// ---- categorias ----
const cats = {
  'NETFLIX.COM': 'streaming', 'AMAZON PRIME CANAIS': 'streaming', 'MERCADOLIVRE*LOJA': 'compras',
  'SUPERMERCADO EXEMPLO': 'mercado', 'IFD*RESTAURANTE': 'alimentacao', 'Zé Delivery': 'alimentacao',
  'SHOPPER': 'mercado', 'GOOGLE CLOUD ABC': 'assinaturas', 'PAYPAL *STEAM GAMES': 'lazer',
  'IOF Transações Exterior - LOJA': 'taxas', 'MP *LOJA': 'compras', 'UBER *TRIP': 'transporte',
};
for (const [d, c] of Object.entries(cats)) eq(categorize(d).cat, c, `categoria: ${d}`);

// ---- CSV ----
{
  const text = readFileSync(join(here, 'nubank_exemplo.csv'), 'utf8');
  const r = await parseFile({ kind: 'csv', text });
  eq(r.bank, 'Nubank', 'Nubank CSV: banco');
  eq(r.rows.length, 11, 'Nubank CSV: 11 lançamentos (pagamento recebido excluído)');
  eq(r.rows.find(x => x.desc === 'Loja Renner').installment, { n: 3, total: 6 }, 'Nubank CSV: parcela');
  eq(detectSubscriptions(r.rows).map(s => s.name).sort(), ['Netflix.Com', 'Spotify'], 'Nubank CSV: assinaturas');
}
{
  const text = readFileSync(join(here, 'c6_exemplo.csv'), 'utf8');
  const r = await parseFile({ kind: 'csv', text });
  eq(r.bank, 'C6 Bank', 'C6 CSV: banco');
  eq(r.rows.length, 7, 'C6 CSV: 7 lançamentos (inclusão de pagamento excluída)');
  eq(r.rows.find(x => x.desc === 'LOJA RENNER').installment, { n: 3, total: 6 }, 'C6 CSV: parcela');
  eq(r.rows.find(x => x.desc === 'ANTHROPIC CLAUDE').amount, 110, 'C6 CSV: usa Valor (em R$)');
}
eq((await parseFile({ kind: 'csv', text: 'a,b\n1,2' })).bank, null, 'CSV desconhecido não é reconhecido');

// ---- Nubank PDF ----
{
  const r = await parseFile(pdf([
    line([50, 'Data de vencimento: 28 OUT 2026']),
    line([50, 'Total a pagar'], [400, 'R$ 999,00'], [480, 'R$ 888,00']), // tabela de parcelamento: não é o total
    line([50, 'Total a pagar'], [480, 'R$ 115,00']),
    line([50, 'Nu Pagamentos S.A.']),
    line([50, 'TRANSAÇÕES'], [130, 'DE 21 SET A 21 OUT']),
    line([123, '22 SET'], [185, 'Streaming Teste - NuPay'], [500, 'R$ 40,00']),
    line([123, '25 SET'], [172, '•••• 1111'], [214, 'Mercado Teste - Parcela 2/3'], [500, 'R$ 90,00']),
    line([123, '03 OUT'], [185, 'Estorno Loja Teste'], [496, '−R$ 15,00']),
    line([123, '27 SET'], [185, 'Pagamento em 27 SET'], [488, '−R$ 500,00']),
    line([58, 'Em cumprimento à regulação do Banco Central']),
  ]));
  eq(r.bank, 'Nubank', 'Nubank PDF: banco');
  eq(brief(r.rows), [
    ['2026-09-22', 40, null, 'Streaming Teste - NuPay'],
    ['2026-09-25', 90, '2/3', 'Mercado Teste'],
    ['2026-10-03', -15, null, 'Estorno Loja Teste'],
  ], 'Nubank PDF: lançamentos');
  eq(r.meta.ok, true, 'Nubank PDF: soma confere com o total (115,00)');

  const jan = await parseFile(pdf([
    line([50, 'Data de vencimento: 10 JAN 2027']),
    line([50, 'Nu Pagamentos S.A.']),
    line([50, 'TRANSAÇÕES'], [130, 'DE 21 DEZ A 21 DEZ']),
    line([123, '28 DEZ'], [185, 'Loja Teste'], [500, 'R$ 10,00']),
  ]));
  eq(jan.rows[0].date, '2026-12-28', 'Nubank PDF: dezembro em fatura de janeiro pertence ao ano anterior');
}

// ---- C6 PDF ----
{
  const r = await parseFile(pdf([
    line([53, 'Banco C6 S.A.']),
    line([50, 'Total a pagar'], [500, 'R$ 171,75']),
    line([53, 'Transações do cartão principal']),
    line([53, 'Lembrando: nesta fatura serão lançadas apenas transações feitas até 27/11/26.']),
    line([60, '03 nov'], [114, 'Pag Fatura Boleto'], [518, '500,00']),
    line([60, '10 nov'], [100, 'LOJA TESTE A'], [530, '100,00']),
    line([60, '12 nov'], [100, 'ESTORNO LOJA TESTE A'], [164, '- Estorno'], [530, '20,00']),
    line([60, '28 mar'], [100, 'CURSO TESTE'], [205, '- Parcela 8/12'], [526, '50,00']),
    line([60, '07 nov'], [100, 'LOJA EXTERIOR'], [184, 'WA'], [370, 'USD 10,00 | Cotação USD: R$5,00'], [530, '50,00']),
    line([60, '07 nov'], [100, 'LOJA EXTERIOR'], [184, 'WA'], [370, 'IOF Transações Exterior'], [536, '1,75']),
    line([60, '18 nov'], [114, 'Pagamento com pontos teste'], [531, '10,00']),
    line([53, 'Formas de pagamento']),
  ]));
  eq(r.bank, 'C6 Bank', 'C6 PDF: banco');
  eq(brief(r.rows), [
    ['2026-11-10', 100, null, 'LOJA TESTE A'],
    ['2026-11-12', -20, null, 'ESTORNO LOJA TESTE A - Estorno'],
    ['2026-03-28', 50, '8/12', 'CURSO TESTE'],
    ['2026-11-07', 50, null, 'LOJA EXTERIOR'],
    ['2026-11-07', 1.75, null, 'IOF Transações Exterior - LOJA EXTERIOR'],
  ], 'C6 PDF: lançamentos (pagamentos fora, estorno negativo, internacional limpo)');
  eq(r.meta.ok, true, 'C6 PDF: soma confere com o total (171,75, já abatido o pagamento com pontos)');
}

// ---- Mercado Pago (boleto, sem lançamentos) ----
{
  const r = await parseFile(pdf([
    line([40, 'Linha Digitável']),
    line([40, 'MercadoPago.com Representações Ltda']),
    line([40, 'cctiprod-teste'], [300, '04/12/2026'], [400, '100,00']),
    line([40, 'Ficha de Compensação']),
  ]));
  eq(r.bank, 'Mercado Pago', 'Mercado Pago: reconhecido');
  eq(r.rows.length, 0, 'Mercado Pago: boleto não tem lançamentos');
  eq(/boleto/.test(r.notice) && /100,00/.test(r.notice) && /04\/12\/2026/.test(r.notice), true, 'Mercado Pago: aviso com valor e vencimento');
}

// ---- Bradesco (Bradescard / Amazon) ----
{
  const r = await parseFile(pdf(
    [line([50, 'R$ 40,00'], [150, '05/12/2026'], [250, 'R$ 1.000,00']), line([50, 'BANCO BRADESCARD S.A.'])],
    [
      line([57, 'Lançamentos'], [313, 'Total parcelado para as próximas faturas']),
      line([49, '05/12'], [73, 'LOJA TESTE'], [151, 'SAO PAULO(12/12)'], [272, '20,00'], [312, 'Demais faturas'], [529, '3.000,00']),
      line([49, '31/10'], [73, 'ASSINATURA TESTE'], [137, 'SAO PAULO'], [178, 'BRA'], [272, '30,00'], [316, 'Limites']),
      line([49, '03/11'], [73, 'PAGAMENTO RECEBIDO - OBRIGADO'], [265, '100,00 -']),
      line([49, '05/11'], [73, 'ESTORNO TESTE'], [137, 'SAO PAULO'], [272, '10,00 -']),
    ],
  ));
  eq(r.bank, 'Bradesco (Bradescard)', 'Bradesco Amazon: reconhecido');
  eq(brief(r.rows), [
    ['2025-12-05', 20, '12/12', 'LOJA TESTE'],
    ['2026-10-31', 30, null, 'ASSINATURA TESTE'],
    ['2026-11-05', -10, null, 'ESTORNO TESTE'],
  ], 'Bradesco Amazon: lançamentos (coluna da direita ignorada, parcela e crédito lidos)');
  eq(r.meta.ok, true, 'Bradesco Amazon: soma confere com o total (40,00)');
}

// ---- Bradesco (Amex e outros) ----
{
  const r = await parseFile(pdf(
    [line([50, 'R$ 150,00'], [150, '05/12/2026'], [250, 'R$ 5.000,00']), line([50, 'Banco Bradesco S/A'])],
    [
      line([67, 'Histórico de Lançamentos'], [204, 'Cidade']),
      line([45, '03/11'], [74, 'PAG BOLETO BANCARIO'], [321, '900,00 -'], [401, 'Total']),
      line([45, '18/09'], [67, 'LOJA TESTE'], [127, '03/06'], [205, 'SAO PAULO'], [329, '60,00'], [364, 'Compras']),
      line([45, '24/04'], [67, 'ASSINATURA TESTE S07/12'], [205, 'RIO DE JANEIR'], [329, '40,00']),
      line([205, 'REDONDA']),
      line([45, '10/11'], [67, 'RESTAURANTE TESTE'], [205, 'SAO PAULO'], [326, '50,00'], [365, 'Taxas mensais']),
      line([45, 'Total para TITULAR TESTE'], [323, '150,00']),
    ],
  ));
  eq(r.bank, 'Bradesco Cartões', 'Bradesco Amex: reconhecido');
  eq(r.meta.refDate, '2026-12-05', 'Bradesco Amex: data de referência = vencimento');
  eq(brief(r.rows), [
    ['2026-09-18', 60, '3/6', 'LOJA TESTE'],
    ['2026-04-24', 40, '7/12', 'ASSINATURA TESTE'],
    ['2026-11-10', 50, null, 'RESTAURANTE TESTE'],
  ], 'Bradesco Amex: lançamentos (parcela em coluna, parcela colada, pagamento fora)');
  eq(r.meta.ok, true, 'Bradesco Amex: soma confere com o total (150,00)');
}

// ---- RecargaPay ----
{
  const r = await parseFile(pdf([
    line([39, 'Fatura']),
    line([45, 'Data'], [149, 'Transação'], [531, 'Valor']),
    line([45, '23/11/2026'], [149, 'Loja Teste Rio De Janeirbra'], [519, '- R$ 10,00']),
    line([149, 'Mercado Teste Sao Paulobra'], [233, '(1/5)'], [511, '- R$ 20,00']),
    line([45, 'Data'], [149, 'Transação'], [531, 'Valor']),
    line([45, '29/11/2026'], [149, 'Estorno Teste - estorno'], [519, '+ R$ 5,00']),
    line([45, '06/11/2026'], [149, 'Pagamento Da Fatura'], [519, '+ R$ 300,00']),
    line([45, 'Total da fatura'], [519, 'R$ 25,00']),
    line([45, 'Próxima fatura'], [200, 'Fecha em 30/12/2026']),
    line([45, 'Data'], [149, 'Transação'], [531, 'Valor']),
    line([45, '05/11/2026'], [149, 'Mercado Teste Sao Paulobra'], [233, '(2/5)'], [511, '- R$ 20,00']),
    line([45, 'Emitido por RecargaPay']),
  ]));
  eq(r.bank, 'RecargaPay', 'RecargaPay: reconhecido');
  eq(brief(r.rows), [
    ['2026-11-23', 10, null, 'Loja Teste'],
    ['2026-11-23', 20, '1/5', 'Mercado Teste'],
    ['2026-11-29', -5, null, 'Estorno Teste - estorno'],
  ], 'RecargaPay: sinal invertido, data herdada, parcelas futuras e pagamento fora');
  eq(r.meta.ok, true, 'RecargaPay: soma confere com o total (25,00)');
}

// ---- Mercado Pago (fatura detalhada, dados sintéticos) ----
{
  const r = await parseFile(pdf([
    line([52, 'Fatura do cartão Mercado Pago']),
    line([52, 'Total a pagar'], [185, 'Vence em']),
    line([185, '04/12/2026']),
    line([44, 'Total'], [475, 'R$ 100,00']),
    line([40, 'Fechamento da fatura'], [229, '29/11/2026']),
  ], [
    line([32, 'Detalhes de consumo']),
    line([42, 'Movimentações na fatura']),
    line([42, '03/11'], [94, 'Pagamento da fatura de novembro/2026'], [502, 'R$ 50,00']),
    line([42, '02/11'], [94, 'LOJA TESTE*ABC'], [512, 'R$ 40,00']),
    line([42, '09/10'], [94, 'LOJA TESTE*XYZ'], [390, 'Parcela 14 de 18'], [513, 'R$ 30,00']),
    line([42, '27/11'], [94, 'EC*MELIMAIS'], [396, 'Parcela 1 de 12'], [515, 'R$ 30,00']),
    line([40, 'Total'], [500, 'R$ 100,00']),
    line([32, 'Lançamentos futuros']),
    line([42, '05/12'], [94, 'NAO DEVE ENTRAR'], [512, 'R$ 999,00']),
  ]));
  eq(r.bank, 'Mercado Pago', 'Mercado Pago fatura: reconhecida');
  eq(brief(r.rows), [
    ['2026-11-02', 40, null, 'LOJA TESTE*ABC'],
    ['2025-10-09', 30, '14/18', 'LOJA TESTE*XYZ'],
    ['2026-11-27', 30, '1/12', 'EC*MELIMAIS'],
  ], 'Mercado Pago fatura: parcelas com data original, pagamento e seções futuras fora');
  eq(r.meta.ok, true, 'Mercado Pago fatura: soma confere com o total (100,00)');
  eq(r.meta.refDate, '2026-12-04', 'Mercado Pago fatura: data de referência = vencimento');
  eq(categorize('EC*MELIMAIS', []).cat, 'assinaturas', 'Meli+ é assinatura');
}

// ---------- Logos e relatório ----------
{
  eq(brandFor('NETFLIX.COM')?.id, 'netflix', 'Logo: Netflix');
  eq(brandFor('AmazonPrimeBR')?.id, 'primevideo', 'Logo: Amazon Prime vem antes de Amazon');
  eq(brandFor('IFD*Restaurante')?.id, 'ifood', 'Logo: iFood');
  eq(brandFor('PAYPAL *STEAM GAMES')?.id, 'steam', 'Logo: Steam antes de PayPal');
  eq(brandFor('Padaria do Zé'), null, 'Logo: desconhecida = null');
  eq(monthLabel('2026-10-28'), 'out/2026', 'monthLabel');
  eq(fmtDate('2026-10-28'), '28/10/2026', 'fmtDate');
  const rows = [
    { cat: 'alimentacao', amount: 50, date: '2026-10-01', invoiceId: 'a' },
    { cat: 'alimentacao', amount: 30, date: '2026-10-05', invoiceId: 'b' },
    { cat: 'compras', amount: -10, date: '2026-10-02', invoiceId: 'a' },
  ];
  const g = groupByCategory(rows);
  eq(g.groups.map(x => x.cat), ['alimentacao'], 'Relatório: categoria só de estorno some');
  eq(g.groups[0].items.map(i => i.date), ['2026-10-05', '2026-10-01'], 'Relatório: itens do mais recente ao mais antigo');
  eq([g.grand, g.net], [80, 70], 'Relatório: grand e net');
  const st = invoiceStats(rows);
  eq([st.get('a').count, st.get('a').total], [2, 40], 'invoiceStats');
  eq(invoiceLabel({ bank: 'Nubank', refDate: '2026-10-28' }), 'Nubank · out/2026', 'invoiceLabel');
}

console.log(failed ? `\n${failed} teste(s) falharam` : '\nTodos os testes passaram');
process.exit(failed ? 1 : 0);
