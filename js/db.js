// Nome histórico do banco (o app se chamava GFP): mantido para não perder os dados já guardados no navegador.
const DB_NAME = 'gfp';
const DB_VERSION = 3; // v2: 'invoices' (uma pílula por fatura); v3: 'overrides' (edições) e 'categories' (criadas pela pessoa)

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('tx')) db.createObjectStore('tx', { keyPath: 'id' });           // lançamentos
      if (!db.objectStoreNames.contains('rules')) db.createObjectStore('rules', { keyPath: 'match' });  // correções do usuário
      if (!db.objectStoreNames.contains('invoices')) db.createObjectStore('invoices', { keyPath: 'id' }); // faturas
      if (!db.objectStoreNames.contains('overrides')) db.createObjectStore('overrides', { keyPath: 'key' }); // apelido/categoria/ícone por nome padrão
      if (!db.objectStoreNames.contains('categories')) db.createObjectStore('categories', { keyPath: 'id' }); // categorias novas
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const res = fn(t.objectStore(store));
    t.oncomplete = () => resolve(res.result);
    t.onerror = () => reject(t.error);
  }));
}

// put() com a mesma chave sobrescreve, então reenviar a mesma fatura não duplica.
export const saveTx = rows => open().then(db => new Promise((resolve, reject) => {
  const t = db.transaction('tx', 'readwrite');
  rows.forEach(r => t.objectStore('tx').put(r));
  t.oncomplete = resolve;
  t.onerror = () => reject(t.error);
}));

export const allTx = () => run('tx', 'readonly', s => s.getAll());
export const allRules = () => run('rules', 'readonly', s => s.getAll());
export const saveRule = rule => run('rules', 'readwrite', s => s.put(rule));

export const allOverrides = () => run('overrides', 'readonly', s => s.getAll());
export const saveOverride = o => run('overrides', 'readwrite', s => s.put(o));
export const deleteOverride = key => run('overrides', 'readwrite', s => s.delete(key));
export const allCategories = () => run('categories', 'readonly', s => s.getAll());
export const saveCategory = c => run('categories', 'readwrite', s => s.put(c));

export const allInvoices = () => run('invoices', 'readonly', s => s.getAll());
export const saveInvoice = inv => run('invoices', 'readwrite', s => s.put(inv));

// Excluir uma fatura apaga a pílula e todos os lançamentos dela, na mesma transação.
export const deleteInvoice = id => open().then(db => new Promise((resolve, reject) => {
  const t = db.transaction(['tx', 'invoices'], 'readwrite');
  t.objectStore('invoices').delete(id);
  const cur = t.objectStore('tx').openCursor();
  cur.onsuccess = () => {
    const c = cur.result;
    if (!c) return;
    if (c.value.invoiceId === id) c.delete();
    c.continue();
  };
  t.oncomplete = resolve;
  t.onerror = () => reject(t.error);
}));

export const clearAll = () => open().then(db => new Promise(resolve => {
  const t = db.transaction(['tx', 'rules', 'invoices', 'overrides', 'categories'], 'readwrite');
  for (const n of ['tx', 'rules', 'invoices', 'overrides', 'categories']) t.objectStore(n).clear();
  t.oncomplete = resolve;
}));

// Backup: o usuário baixa um JSON e pode restaurar depois (limpar o cache apaga o IndexedDB).
export async function exportBackup() {
  const data = {
    version: 3, tx: await allTx(), rules: await allRules(), invoices: await allInvoices(),
    overrides: await allOverrides(), categories: await allCategories(),
  };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

// Aceita backups antigos (v1 sem faturas, v2 sem edições).
export async function importBackup(text) {
  const data = JSON.parse(text);
  await saveTx(data.tx || []);
  for (const r of data.rules || []) await saveRule(r);
  for (const i of data.invoices || []) await saveInvoice(i);
  for (const o of data.overrides || []) await saveOverride(o);
  for (const c of data.categories || []) await saveCategory(c);
}
