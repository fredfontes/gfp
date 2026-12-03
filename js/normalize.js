// Formato único que todo parser deve devolver:
// { date: 'YYYY-MM-DD', desc: string, amount: number, installment: {n, total} | null, bank: string, id: string }
// Convenção: amount positivo = gasto, negativo = estorno/crédito.

// '1.234,56' -> 1234.56 | '-R$ 50,00' -> -50 | '(50,00)' -> -50 | '55.90' -> 55.9
export function parseBRL(raw) {
  if (typeof raw === 'number') return raw;
  let s = String(raw).trim();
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
  const m = desc.match(/^(.*?)[\s-]*(?:parcela\s*)?(\d{1,2})\s*\/\s*(\d{1,2})\s*$/i);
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

// Limpa espaços repetidos e prefixos de adquirente (PAG*, MP*, PP*, IZ*, EC*).
export function cleanDesc(desc) {
  return desc.replace(/^(PAG|MP|PP|IZ|EC)\*\s*/i, '').replace(/\s{2,}/g, ' ').trim();
}
