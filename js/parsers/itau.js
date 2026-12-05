import { parseBRL, parseDateBR, resolveDate, finalizeRows, isPayment, sumRows } from '../normalize.js';

// Fatura Itaú (PDF). Chega de dois jeitos: com texto (gerada no app) ou só imagem (enviada por e-mail).
// No segundo caso o app lê por OCR em duas colunas (ver `ocrSplits`) e entrega as linhas já na ordem de leitura.
// Os lançamentos ficam em duas colunas por página, então cada coluna é lida inteira antes da outra.
// Seções com lançamentos: 'compras e saques', 'internacionais' e 'produtos e serviços'.
// Cada linha: 'DATA ESTABELECIMENTO [k/N] VALOR' (a linha de baixo, com categoria/cidade ou 'Principal + Juros', não tem data).
// A data não tem ano e, em parcela k/N, é a da compra original.
const SPLIT_X = 345;            // PDF com texto: início da coluna direita (página A4 = 595 pt)
const ROW = /^(\d{2})\/(\d{2})\s+(.+?)(?:\s+(\d{2})\/(\d{2}))?\s+(-\s*)?([\d.]+,\d{1,2})$/;
const SECTION = /^Lan[çc]amentos(?::\s*(.*)|\s+internacionais.*)$/i;
const AMOUNT = '([\\d.]+,\\d{2})';

// OCR confunde '/11' com '/M' ou '/N'
export const fixOcrDates = t => t.replace(/\b(\d{2})\/([MNmn])\b/g, '$1/11');

// Linha cuja data o OCR estragou ('2910', '24N0', '191', '14m'...): o valor é lido normalmente.
// Tenta recuperar dia e mês; se não der, usa a data da linha anterior (aproximada).
const LOOSE = /^([^\s]{1,6})\s*[|'—–-]?\s+(.+?)(?:\s+(\d{2})\/(\d{2}))?\s+(-\s*)?([\d.]+,\d{1,2})$/;
export function guessDayMonth(tok, last) {
  const t = tok.replace(/[^A-Za-z0-9/]/g, '');
  const d = t.match(/^(\d{2})(.*)$/);
  if (!d || +d[1] < 1 || +d[1] > 31) return null;
  const r = d[2].replace(/^\//, '');
  let mo = null;
  if (/^(0[1-9]|1[0-2])$/.test(r)) mo = +r;
  else if (/^[0]$|^[nNhH]0$/.test(r)) mo = 10;
  else if (/^[1lI]$|^[mMnN]$|^1[1lI]$/.test(r)) mo = 11;
  else if (last) mo = last.mo;
  return mo ? { day: +d[1], mo } : null;
}

// Dividir a página no OCR (fração da largura): a coluna esquerda é lida antes da direita.
const ocrSplits = [0.575];

// Devolve as linhas de texto na ordem de leitura (coluna esquerda inteira, depois a direita), uma lista por coluna.
function columns(pages) {
  const cols = [];
  for (const page of pages) {
    if (page.lines.every(l => !l.items.length)) { // OCR: já vem separado por coluna
      cols.push(page.lines.map(l => l.text));
      continue;
    }
    const left = [], right = [];
    for (const l of page.lines) {
      const a = l.items.filter(i => i.x < SPLIT_X).map(i => i.str.trim()).filter(Boolean).join(' ');
      const b = l.items.filter(i => i.x >= SPLIT_X).map(i => i.str.trim()).filter(Boolean).join(' ');
      if (a) left.push(a);
      if (b) right.push(b);
    }
    cols.push(left, right);
  }
  return cols;
}

export default {
  bank: 'Itaú',
  ocrSplits,

  detect({ kind, text }) {
    return kind === 'pdf' && /Ita[úu]/i.test(text) && /Lan[çc]amentos:\s*(compras e saques|produtos e servi)/i.test(text) ? 0.9 : 0;
  },

  async parse({ pages }) {
    const full = pages.flatMap(p => p.lines.map(l => l.text)).join('\n');
    const mDue = full.match(/Vencimento:\s*(\d{2}\/\d{2}\/\d{4})/i);
    const due = mDue && parseDateBR(mDue[1]);
    if (!due) return { rows: [], notice: 'Não achei o vencimento desta fatura do Itaú.' };
    const mEm = full.match(/Emiss[ãa]o:\s*(\d{2}\/\d{2}\/\d{4})/i);
    const emission = (mEm && parseDateBR(mEm[1])) || due;

    // 'Lançamentos atuais' = compras do período (sem juros nem saldo de meses anteriores)
    const mTot = full.match(new RegExp('Lan[çc]amentos atuais\\s+(?:R\\$\\s*)?' + AMOUNT, 'i'));
    const statedTotal = mTot ? parseBRL(mTot[1]) : null;

    const rows = [];
    let approx = 0;
    let last = null; // { day, mo, date } da última linha lida
    for (const col of columns(pages)) {
      let inTx = false; // cada coluna recomeça fora de qualquer seção
      for (const raw of col) {
        const t = fixOcrDates(raw.trim());
        const sec = t.match(SECTION);
        if (sec) { inTx = !/encargos/i.test(sec[1] || ''); continue; }
        if (/Total dos lan[çc]amentos atuais|Compras parceladas\s*-\s*pr[óo]ximas faturas|^Pr[óo]xima fatura/i.test(t)) { inTx = false; continue; }
        if (!inTx) continue;

        // IOF das compras internacionais: vem numa linha própria, sem data
        const iof = t.match(new RegExp('^Repasse de IOF em R\\$\\s*' + AMOUNT, 'i'));
        if (iof) { rows.push({ date: emission, desc: 'IOF compras internacionais', amount: parseBRL(iof[1]), installment: null }); continue; }

        const m = t.match(ROW);
        if (m) {
          const title = m[3].trim().replace(/^[|—–-]\s*/, '');
          if (isPayment(title) || /^pagamento\s+(efetuado|via)/i.test(title)) continue;
          let installment = null;
          if (m[4] && +m[5] >= 2 && +m[4] <= +m[5]) installment = { n: +m[4], total: +m[5] };
          const value = parseBRL(m[7]);
          const date = resolveDate(+m[1], +m[2], due, installment ? installment.n - 1 : 0);
          last = { day: +m[1], mo: +m[2], date: installment ? last && last.date : date, installment };
          if (installment || !last.date) last.date = date;
          rows.push({ date, desc: title, amount: m[6] ? -value : value, installment, cut: /,\d$/.test(m[7]) });
          continue;
        }
        // Linha com a data ilegível
        if (/Principal|D[óo]lar|\b(USD|BRL|EUR)\b|^Total|Limite|Juros/i.test(t)) continue;
        const ml = t.match(LOOSE);
        if (!ml || /,\d{1,2}$/.test(ml[1]) || (!/\d/.test(ml[1]) && ml[1].length > 3)) continue;
        const title = ml[2].trim().replace(/^[|—–-]\s*/, '');
        if (isPayment(title)) continue;
        let installment = null;
        if (ml[3] && +ml[4] >= 2 && +ml[3] <= +ml[4]) installment = { n: +ml[3], total: +ml[4] };
        const g = guessDayMonth(ml[1], last);
        let date;
        if (g) {
          date = resolveDate(g.day, g.mo, due, installment ? installment.n - 1 : 0);
          last = { day: g.day, mo: g.mo, date };
        } else {
          date = (last && last.date) || emission;
          approx++;
        }
        const value = parseBRL(ml[6]);
        rows.push({ date, desc: title, amount: ml[5] ? -value : value, installment, cut: /,\d$/.test(ml[6]) });
      }
    }

    // OCR às vezes perde um dígito dos centavos ('221,1' em vez de '221,71', '47,9' em vez de '47,91').
    // O dígito perdido pode ser o último ou o do meio; o total da fatura decide quando só uma combinação fecha a conta.
    const cut = rows.filter(r => r.cut && r.amount > 0);
    let cutNotice = '';
    if (cut.length) {
      const cents = r => Math.round(r.amount * 100);
      const target = statedTotal == null ? null : Math.round(statedTotal * 100) - rows.reduce((a, r) => a + (cut.includes(r) ? 0 : cents(r)), 0);
      const options = cut.map(r => {
        const c = cents(r), whole = Math.floor(c / 100) * 100, t = (c % 100) / 10; // 'I,t'
        const set = new Set();
        for (let x = 0; x <= 9; x++) { set.add(whole + t * 10 + x); set.add(whole + x * 10 + t); }
        return [...set];
      });
      let found = [];
      const walk = (i, acc, pick) => {
        if (found.length > 1) return;
        if (i === options.length) { if (acc === target) found.push(pick.slice()); return; }
        for (const v of options[i]) { pick.push(v); walk(i + 1, acc + v, pick); pick.pop(); }
      };
      if (target != null && cut.length <= 3) walk(0, 0, []);
      if (found.length === 1) cut.forEach((r, i) => { r.amount = found[0][i] / 100; });
      else cutNotice = `${cut.length} valor(es) vieram cortados no OCR (falta um dígito dos centavos); confira os lançamentos.`;
    }
    for (const r of rows) delete r.cut;

    const final = await finalizeRows('Itaú', rows);
    const sum = sumRows(final);
    const out = { rows: final, meta: { dueDate: due, refDate: due, statedTotal, sum, ok: statedTotal == null || (Math.abs(sum - statedTotal) < 0.01) } };
    const notes = [];
    if (approx) notes.push(`${approx} lançamento(s) com a data ilegível no OCR ficaram com a data aproximada.`);
    if (cutNotice) notes.push(cutNotice);
    if (notes.length) out.notice = notes.join(' ');
    return out;
  },
};
