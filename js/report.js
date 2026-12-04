// Funções puras de relatório (sem DOM nem IndexedDB), para a tela e para os testes.
import { categorize } from './categories.js';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const round2 = n => Math.round(n * 100) / 100;

// '2026-10-28' -> 'out/2026'
export const monthLabel = iso => (iso && /^\d{4}-\d{2}/.test(iso) ? `${MONTHS[+iso.slice(5, 7) - 1]}/${iso.slice(0, 4)}` : '');
// '2026-10-28' -> '28/10/2026'
export const fmtDate = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

export const categorizeAll = (tx, userRules = []) => tx.map(t => ({ ...t, ...categorize(t.desc, userRules) }));

// Agrupa lançamentos já categorizados. Só entram categorias com total positivo (as só de estorno somem),
// cada uma com seus lançamentos do mais recente para o mais antigo.
// grand = soma das categorias exibidas (base dos percentuais); net = soma de TODOS os lançamentos.
export function groupByCategory(rows) {
  const map = new Map();
  for (const r of rows) {
    const g = map.get(r.cat) || { cat: r.cat, total: 0, items: [] };
    g.total += r.amount;
    g.items.push(r);
    map.set(r.cat, g);
  }
  const groups = [...map.values()]
    .filter(g => g.total > 0)
    .map(g => ({
      ...g,
      total: round2(g.total),
      items: g.items.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount),
    }))
    .sort((a, b) => b.total - a.total);
  return {
    groups,
    grand: round2(groups.reduce((s, g) => s + g.total, 0)),
    net: round2(rows.reduce((s, r) => s + r.amount, 0)),
  };
}

// invoiceId -> { count, total } com os lançamentos que existem agora (já descontados os que outra fatura sobrescreveu).
export function invoiceStats(tx) {
  const m = new Map();
  for (const t of tx) {
    if (!t.invoiceId) continue;
    const s = m.get(t.invoiceId) || { count: 0, total: 0 };
    s.count += 1;
    s.total = round2(s.total + t.amount);
    m.set(t.invoiceId, s);
  }
  return m;
}

// Texto da pílula: 'Nubank · out/2026'
export const invoiceLabel = inv => [inv.bank, monthLabel(inv.refDate)].filter(Boolean).join(' · ');
