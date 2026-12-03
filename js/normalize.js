// Formato único que todo parser deve devolver:
// { date: 'YYYY-MM-DD', desc: string, amount: number, installment: {n, total} | null, bank: string, id: string }
// Convenção: amount positivo = gasto, negativo = estorno/crédito.

// '1.234,56' -> 1234.56 | '-R$ 50,00' -> -50 | '(50,00)' -> -50 | '55.90' -> 55.9
export function parseBRL(raw) {
  if (typeof raw === 'number') return raw;
  let s = String(raw).trim().replace(/[−–‒]/g, '-'); // Nubank usa o sinal de menos unicode
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
  s = s.replace(/[^\d,.]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return neg ? -Math.abs(n) : n;
}

// '25/12/2026' ou '25/12/26' -> '2026-12-25'
export function parseDateBR(s) {
  const m = s.trim().match(/^(\d{2})\/(\d{2})\/(\d{2,4})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? '20' + m[3] : m[3];
  return `${y}-${m[2]}-${m[1]}`;
}

// Faturas em PDF às vezes trazem só '25/12'. Infere o ano pela data de vencimento:
// uma compra em dezembro numa fatura que vence em janeiro pertence ao ano anterior.
export function inferYear(dayMonth, dueDateISO) {
  const [dd, mm] = dayMonth.split('/');
  const due = new Date(dueDateISO + 'T00:00:00');
  let year = due.getFullYear();
  if (parseInt(mm, 10) > due.getMonth() + 1) year -= 1;
  return `${year}-${mm}-${dd}`;
}

// 'LOJA X 03/10' ou 'LOJA X - Parcela 3/10' -> { desc: 'LOJA X', installment: {n:3, total:10} }
export function splitInstallment(desc) {
  // Aceita 'LOJA 03/10', 'LOJA - Parcela 3/10' e 'LOJA SAO PAULO(03/10)' / 'LOJA (1/5)'
  const m = desc.match(/^(.*?)[\s-]*\(?\s*(?:parcela\s*)?(\d{1,2})\s*\/\s*(\d{1,2})\s*\)?\s*$/i);
  if (!m || +m[2] > +m[3] || +m[3] < 2) return { desc: desc.trim(), installment: null };
  return { desc: m[1].trim(), installment: { n: +m[2], total: +m[3] } };
}

// Hash estável para não duplicar lançamento se o mesmo arquivo for enviado duas vezes.
// Inclui o índice da ocorrência para não fundir duas compras idênticas no mesmo dia.
export async function makeId(bank, date, desc, amount, occurrence = 0) {
  const data = new TextEncoder().encode([bank, date, desc, amount.toFixed(2), occurrence].join('|'));
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Divide uma linha de CSV respeitando aspas.
export function splitCsvLine(line, sep) {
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

// Minúsculas e sem acento, para comparar cabeçalhos de CSV.
export const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Aceita '2026-11-05' ou '05/11/2026' (ou '05/11/26') e devolve 'YYYY-MM-DD'.
export function parseAnyDate(s) {
  const t = String(s).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  return parseDateBR(t);
}

// Limpa espaços repetidos e prefixos de adquirente (PAG*, MP*, PP*, IZ*, EC*).
export function cleanDesc(desc) {
  return desc.replace(/^(PAG|MP|PP|IZ|EC)\*\s*/i, '').replace(/\s{2,}/g, ' ').trim();
}

// ---- Datas sem ano (faturas em PDF) ----
export const MONTHS_PT = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
export const monthFromPt = s => MONTHS_PT[fold(s).slice(0, 3)] ?? null;

const pad2 = n => String(n).padStart(2, '0');
const daysIn = (y, m) => new Date(y, m, 0).getDate();

// Dia/mês sem ano -> data ISO: a mais recente que não passa de `anchorISO` (fechamento ou vencimento).
// `monthsBack` recua a âncora: em compra parcelada a fatura mostra a data da compra original,
// que é (n-1) meses mais antiga que a parcela atual.
export function resolveDate(day, month, anchorISO, monthsBack = 0) {
  const [ay0, am0, ad0] = anchorISO.split('-').map(Number);
  const total = ay0 * 12 + (am0 - 1) - monthsBack;
  const ay = Math.floor(total / 12);
  const am = (total % 12) + 1;
  const ad = Math.min(ad0, daysIn(ay, am));
  const year = month * 100 + day > am * 100 + ad ? ay - 1 : ay;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

// Fecha a lista de lançamentos de um parser: coloca o banco e gera ids estáveis.
// O mesmo esquema vale para CSV e PDF, então subir os dois formatos da mesma fatura não duplica.
export async function finalizeRows(bank, rows) {
  const seen = new Map();
  const out = [];
  for (const r of rows) {
    const n = r.installment?.n ?? 0;
    const key = [r.date, r.desc, r.amount, n].join('|');
    const occ = seen.get(key) || 0;
    seen.set(key, occ + 1);
    out.push({ ...r, bank, id: await makeId(bank, r.date, `${r.desc}#${n}`, r.amount, occ) });
  }
  return out;
}

// Pagamentos da fatura anterior não são gasto.
export const isPayment = desc =>
  /^pag(amento)?\s+(d[ae]\s+)?(fatura|boleto|antecipado|recebido|com pontos)\b/i.test(desc.trim());

export const sumRows = rows => Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100;
