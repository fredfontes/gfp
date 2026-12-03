import { sniff } from './detect.js';
import { parseFile } from './parsers/index.js';
import { extractPages, pagesToText } from './pdf.js';
import { categorize, detectSubscriptions, CATEGORIES } from './categories.js';
import { saveTx, allTx, allRules, clearAll, exportBackup, importBackup } from './db.js';

const $ = id => document.getElementById(id);
const brl = n => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const catById = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function handleFiles(files) {
  const status = $('status');
  status.innerHTML = '';
  for (const file of files) {
    const line = document.createElement('p');
    line.textContent = `Lendo ${file.name}...`;
    status.append(line);
    try {
      const sniffed = await sniff(file);
      if (sniffed.kind === 'pdf') {
        sniffed.pages = await extractPages(sniffed.buf);
        sniffed.text = pagesToText(sniffed.pages);
      }
      const { bank, rows, error, meta, notice } = await parseFile(sniffed);
      if (error) { line.textContent = `${file.name}: ${error}`; continue; }
      if (notice && !rows.length) { line.textContent = `${file.name}: ${notice}`; continue; }
      await saveTx(rows);
      let msg = `${file.name}: ${rows.length} lançamentos de ${bank}.`;
      if (meta && meta.ok === false) {
        msg += ` Atenção: a soma lida (${brl(meta.sum)}) difere do total da fatura (${brl(meta.statedTotal)}). Confira os lançamentos.`;
      }
      line.textContent = msg;
    } catch (e) {
      console.error(e);
      line.textContent = e && e.name === 'PasswordException'
        ? `${file.name}: este PDF está protegido por senha. Abra, remova a senha e envie de novo.`
        : `${file.name}: erro ao ler o arquivo.`;
    }
  }
  render();
}

async function render() {
  const [tx, userRules] = await Promise.all([allTx(), allRules()]);
  const rows = tx.map(t => ({ ...t, ...categorize(t.desc, userRules) }));

  if (!rows.length) {
    $('summary').innerHTML = '';
    $('subs').innerHTML = '';
    $('list').innerHTML = '';
    return;
  }

  // Resumo por categoria (só gastos; estornos abatem)
  const totals = {};
  for (const r of rows) totals[r.cat] = (totals[r.cat] || 0) + r.amount;
  const sorted = Object.entries(totals).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const grand = sorted.reduce((s, [, v]) => s + v, 0);

  $('summary').innerHTML = `<div class="card"><h3 class="md-typescale-title-medium">Gastos por categoria: ${brl(grand)}</h3>` +
    sorted.map(([id, v]) => `<div class="row"><span>${catById[id].name}</span><span>${brl(v)} (${(v / grand * 100).toFixed(0)}%)</span></div>`).join('') + '</div>';

  // Assinaturas detectadas
  const subs = detectSubscriptions(rows);
  $('subs').innerHTML = subs.length
    ? `<div class="card"><h3 class="md-typescale-title-medium">Assinaturas detectadas: ${brl(subs.reduce((s, x) => s + x.monthly, 0))}/mês</h3>` +
      subs.map(s => `<div class="row"><span>${escapeHtml(s.name)}</span><span>${brl(s.monthly)}</span></div>`).join('') + '</div>'
    : '';

  // Lista de lançamentos
  const list = rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 200);
  $('list').innerHTML = `<div class="card"><h3 class="md-typescale-title-medium">Lançamentos</h3>` +
    list.map(r => `<div class="row"><span>${r.date} &middot; ${escapeHtml(r.desc)}<br><small>${catById[r.cat].name}</small></span><span class="${r.amount < 0 ? 'neg' : ''}">${brl(r.amount)}</span></div>`).join('') + '</div>';
}

// Drag and drop + seletor
const dz = $('dropzone');
const input = $('file');
['dragenter', 'dragover'].forEach(e => dz.addEventListener(e, ev => { ev.preventDefault(); dz.classList.add('over'); }));
['dragleave', 'drop'].forEach(e => dz.addEventListener(e, ev => { ev.preventDefault(); dz.classList.remove('over'); }));
dz.addEventListener('drop', ev => handleFiles([...ev.dataTransfer.files]));
$('pick').addEventListener('click', () => input.click());
input.addEventListener('change', () => { handleFiles([...input.files]); input.value = ''; });

// Backup, restauração e limpeza
$('backup').addEventListener('click', async () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await exportBackup());
  a.download = `gfp-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$('restore').addEventListener('click', () => $('restoreFile').click());
$('restoreFile').addEventListener('change', async ev => {
  const f = ev.target.files[0];
  if (f) { await importBackup(await f.text()); render(); }
  ev.target.value = '';
});
$('wipe').addEventListener('click', async () => {
  if (confirm('Apagar todos os lançamentos e regras deste navegador?')) { await clearAll(); render(); }
});

// PWA: botão de instalar (Chrome/Edge) e service worker
let deferredPrompt;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  $('install').removeAttribute('hidden');
});
$('install').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('install').setAttribute('hidden', '');
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(console.error);
}

render();
