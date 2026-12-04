const DB_NAME = 'gfp';
const DB_VERSION = 2; // v2: store 'invoices' (uma pílula por fatura enviada)

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('tx')) db.createObjectStore('tx', { keyPath: 'id' });           // lançamentos
      if (!db.objectStoreNames.contains('rules')) db.createObjectStore('rules', { keyPath: 'match' });  // correções do usuário
      if (!db.objectStoreNames.contains('invoices')) db.createObjectStore('invoices', { keyPath: 'id' }); // faturas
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
  const t = db.transaction(['tx', 'rules', 'invoices'], 'readwrite');
  t.objectStore('tx').clear();
  t.objectStore('rules').clear();
  t.objectStore('invoices').clear();
  t.oncomplete = resolve;
}));

// Backup: o usuário baixa um JSON e pode restaurar depois (limpar o cache apaga o IndexedDB).
export async function exportBackup() {
  const data = { version: 2, tx: await allTx(), rules: await allRules(), invoices: await allInvoices() };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

// Aceita backups antigos (v1, sem faturas).
export async function importBackup(text) {
  const data = JSON.parse(text);
  await saveTx(data.tx || []);
  for (const r of data.rules || []) await saveRule(r);
  for (const i of data.invoices || []) await saveInvoice(i);
}
