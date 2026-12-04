import { parseBRL, splitInstallment, finalizeRows, resolveDate, parseDateBR, isPayment, sumRows } from '../normalize.js';

// Os dois layouts do Bradesco têm duas colunas na página de lançamentos: a tabela à esquerda e, à direita,
// "Total parcelado", "Limites" e "Taxas". Por isso o parser usa as coordenadas (x) dos itens do PDF.js
// e só lê o que está à esquerda de `maxX`.

// Página 1 de ambos: 'R$ 861,91  05/12/2026  R$ 13.080,00 ...' (total da fatura e vencimento)
function readHeader(pages) {
  for (const l of pages[0]?.lines ?? []) {
    const m = l.text.match(/^R\$\s*([\d.]+,\d{2})\s+(\d{2}\/\d{2}\/\d{4})/);
    if (m) return { statedTotal: parseBRL(m[1]), due: parseDateBR(m[2]) };
  }
  return { statedTotal: null, due: null };
}

const AMOUNT = /^([\d.]+,\d{2})\s*(-)?$/; // crédito vem com '-' no final: '691,62 -'
const DDMM = /^(\d{2})\/(\d{2})$/;

// Cidades que o banco cola na descrição (lista curta; o resto não atrapalha a categorização).
const CITY_TAIL = /\s+(SAO PAULO|RIO DE JANEIRO|OSASCO|BARUERI|CAMPINAS|CURITIBA|BELO HORIZONTE|NITEROI|SAO CAETANO DO S)\s*(BRA)?$/i;

function makeParser({ maxX, descMaxX, firstOnly = false, label, bank, detect }) {
  return {
    bank,
    label,
    detect,
    async parse({ pages }) {
      const { statedTotal, due } = readHeader(pages);
      if (!due) return { rows: [], notice: 'Não achei o vencimento desta fatura do Bradesco.' };

      const rows = [];
      for (const page of pages) {
        for (const line of page.lines) {
          const left = line.items.filter(i => i.x < maxX).map(i => ({ x: i.x, s: i.str.trim() }));
          if (left.length < 3) continue;
          const md = left[0].s.match(DDMM);
          const ma = left[left.length - 1].s.match(AMOUNT);
          if (!md || !ma) continue;

          const mid = left.slice(1, -1);
          // Layout Amazon: só o 1º item é o estabelecimento; os seguintes são cidade, país e parcela.
          const descItems = firstOnly ? mid.slice(0, 1) : mid.filter(i => i.x < descMaxX);
          // Parcela solta numa coluna própria ('03/06'), no formato '(03/06)' colado, ou 'S07/12' no fim da descrição
          let installment = null;
          const parts = [];
          for (const it of descItems) {
            const mi = it.s.match(/^(\d{2})\/(\d{2})$/);
            if (mi && parts.length) installment = { n: +mi[1], total: +mi[2] };
            else parts.push(it.s);
          }
          let title = parts.join(' ').trim();
          // Layout Amazon: a parcela vem colada à cidade, em item à direita, ex. 'SAO PAULO(12/12)'
          const all = mid.map(i => i.s).join(' ');
          const mp = all.match(/\((\d{1,2})\/(\d{1,2})\)/);
          if (mp && !installment) installment = { n: +mp[1], total: +mp[2] };
          const tail = title.match(/^(.*?)\s+S?(\d{2})\/(\d{2})$/);
          if (tail && !installment) { title = tail[1]; installment = { n: +tail[2], total: +tail[3] }; }
          if (installment && (installment.total < 2 || installment.n > installment.total)) installment = null;

          title = title.replace(/\s*\(\d{1,2}\/\d{1,2}\)$/, '').replace(CITY_TAIL, '').trim();
          if (!title) continue;
          if (isPayment(title) || /^pag(amento)?\s+boleto/i.test(title) || /^pag\s+boleto/i.test(title)) continue;

          const value = parseBRL(ma[1]);
          const amount = ma[2] ? -value : value;
          // Data = compra original; em parcela k/N ela é (k-1) meses mais antiga que o vencimento.
          const back = installment ? installment.n - 1 : 0;
          rows.push({
            date: resolveDate(+md[1], +md[2], due, back),
            desc: title,
            amount,
            installment,
          });
        }
      }
      const final = await finalizeRows('Bradesco', rows);
      const sum = sumRows(final);
      return {
        rows: final,
        meta: { dueDate: due, refDate: due, statedTotal, sum, ok: statedTotal == null || Math.abs(sum - statedTotal) < 0.01 },
      };
    },
  };
}

// Bradescard (Amazon Mastercard etc.): colunas Data | Descrição (+cidade) | Valor R$
export const bradescoAmazon = makeParser({
  bank: 'Bradesco',
  label: 'Bradesco (Bradescard)',
  maxX: 300,
  descMaxX: 270,
  firstOnly: true,
  detect: ({ kind, text }) =>
    kind === 'pdf' && /bradescard/i.test(text) && /Lan[çc]amentos/.test(text) ? 0.95 : 0,
});

// Bradesco (Amex e outros cartões Bradesco): Data | Histórico | [Parcela] | Cidade | US$ | Cotação | R$
export const bradescoAmex = makeParser({
  bank: 'Bradesco',
  label: 'Bradesco Cartões',
  maxX: 350,
  descMaxX: 200,
  detect: ({ kind, text }) =>
    kind === 'pdf' && /Banco Bradesco S\/A/i.test(text) && !/bradescard/i.test(text)
      && /Hist[óo]rico de Lan[çc]amentos/i.test(text) ? 0.9 : 0,
});
