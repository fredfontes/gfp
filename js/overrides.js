// Personalização de lançamentos (puro, sem DOM nem IndexedDB).
// O nome que veio da fatura (`desc`) nunca é alterado: a edição fica numa tabela à parte, indexada pelo nome
// normalizado. Assim, toda fatura nova com o mesmo nome padrão aparece com o apelido, categoria e ícone escolhidos.
import { CATEGORIES } from './categories.js';
import { fold } from './normalize.js';

// Chave de busca: sem acento, maiúscula, espaços colapsados. 'Padaria  Zé' e 'PADARIA ZE' são o mesmo nome.
export const overrideKey = desc => fold(String(desc)).toUpperCase().replace(/\s+/g, ' ').trim();

const PALETTE = ['#1a73e8', '#d93025', '#188038', '#e37400', '#9334e6', '#129eaf', '#e52592', '#5f6368', '#a142f4', '#795548'];
export const DEFAULT_CUSTOM_ICON = 'label';

export const slugify = s => fold(String(s)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Cria uma categoria nova a partir do nome digitado. Cor determinística pelo nome.
export function makeCategory(name) {
  const clean = String(name).trim().replace(/\s+/g, ' ');
  let h = 0;
  for (const ch of clean) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { id: `c-${slugify(clean)}`, name: clean, icon: DEFAULT_CUSTOM_ICON, color: PALETTE[h % PALETTE.length], custom: true };
}

// Todas as categorias: as padrão e as criadas pela pessoa (sem repetir id).
export function allCategoryList(custom = []) {
  const seen = new Set(CATEGORIES.map(c => c.id));
  return [...CATEGORIES, ...custom.filter(c => c && !seen.has(c.id) && seen.add(c.id))];
}

// Acha categoria pelo nome digitado (sem acento / maiúscula), ou null.
export const findCategoryByName = (list, name) => {
  const k = overrideKey(name);
  return k ? list.find(c => overrideKey(c.name) === k) || null : null;
};

// Junta padrões do projeto e edições da pessoa (a pessoa vence). Devolve Map(chave -> override).
export function mergeOverrides(defaults = [], user = []) {
  const m = new Map();
  for (const o of defaults) if (o && o.key) m.set(o.key, o);
  for (const o of user) if (o && o.key) m.set(o.key, o);
  return m;
}

// Aplica as edições: `name` (o que aparece), `cat` e `icon` (null = padrão do app). `desc` fica como veio.
export function applyOverrides(rows, map, validCats) {
  return rows.map(r => {
    const o = map.get(overrideKey(r.desc));
    if (!o) return { ...r, name: r.desc, icon: null, edited: false };
    const cat = o.category && validCats.has(o.category) ? o.category : r.cat;
    return { ...r, cat, name: o.name || r.desc, icon: o.icon || null, edited: true };
  });
}

// Monta o registro a salvar; devolve null quando tudo voltou ao padrão (aí a edição é apagada).
export function buildOverride(desc, autoCat, { name, category, icon }) {
  const n = String(name || '').trim();
  const rec = {
    key: overrideKey(desc),
    defaultName: desc,
    name: n && n !== desc ? n : '',
    category: category && category !== autoCat ? category : '',
    icon: icon || '',
  };
  return rec.name || rec.category || rec.icon ? rec : null;
}
