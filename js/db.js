const DB_NAME = 'gfp';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('tx', { keyPath: 'id' });        // lançamentos
      db.createObjectStore('rules', { keyPath: 'match' });  // correções do usuário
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
export const clearAll = () => open().then(db => new Promise(resolve => {
  const t = db.transaction(['tx', 'rules'], 'readwrite');
  t.objectStore('tx').clear();
  t.objectStore('rules').clear();
  t.oncomplete = resolve;
}));

// Backup: o usuário baixa um JSON e pode restaurar depois (limpar o cache apaga o IndexedDB).
export async function exportBackup() {
  const data = { version: 1, tx: await allTx(), rules: await allRules() };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

export async function importBackup(text) {
  const data = JSON.parse(text);
  await saveTx(data.tx || []);
  for (const r of data.rules || []) await saveRule(r);
}
