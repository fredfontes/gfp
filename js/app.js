import { sniff } from './detect.js';
import { parseFile } from './parsers/index.js';
import { extractPages, pagesToText, hasText, ocrPages } from './pdf.js';
import { detectSubscriptions, CATEGORIES } from './categories.js';
import { saveTx, allTx, allRules, allInvoices, saveInvoice, deleteInvoice, clearAll, exportBackup, importBackup } from './db.js';
import { brandFor } from './brands.js';
import { categorizeAll, groupByCategory, invoiceStats, invoiceLabel, fmtDate } from './report.js';
import { sumRows } from './normalize.js';

const $ = id => document.getElementById(id);
const brl = n => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const catById = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Categorias abertas sobrevivem aos re-renders
const openCats = new Set();

async function sha256(buf) {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Logo da empresa (SVG embutido, sem requisição externa) ou, se não houver, o ícone da categoria.
function logoHtml(desc, cat) {
  const b = brandFor(desc);
  if (b && b.d) {
    return `<span class="logo" style="background:${b.bg}" title="${escapeHtml(b.name)}"><svg viewBox="${b.vb}" aria-hidden="true"><path fill="${b.fg}" d="${b.d}"/></svg></span>`;
  }
  if (b) {
    return `<span class="logo logo-txt" style="background:${b.bg};color:${b.fg}" title="${escapeHtml(b.name)}">${escapeHtml(b.init)}</span>`;
  }
  const c = catById[cat];
  return `<span class="logo logo-cat" style="--c:${c.color}" title="${escapeHtml(c.name)}"><span class="material-symbols-outlined">${c.icon}</span></span>`;
}

async function handleFiles(files) {
  const status = $('status');
  status.innerHTML = '';
  for (const file of files) {
    const line = document.createElement('p');
    line.textContent = `Lendo ${file.name}...`;
    status.append(line);
    try {
      const sniffed = await sniff(file);
      const hash = await sha256(sniffed.buf || await file.arrayBuffer());
      if (sniffed.kind === 'pdf') {
        sniffed.pages = await extractPages(sniffed.buf);
        if (!hasText(sniffed.pages)) {
          // PDF só de imagem (ex.: Inter): lê por OCR, no próprio navegador
          line.textContent = `${file.name}: PDF em imagem, lendo por OCR (pode levar cerca de um minuto)...`;
          try {
            sniffed.pages = await ocrPages(sniffed.buf, (p, n) => { line.textContent = `${file.name}: OCR, página ${p} de ${n}...`; });
          } catch (e) {
            console.error(e);
            line.textContent = `${file.name}: este PDF é uma imagem e o leitor de OCR não carregou (precisa de internet na primeira vez). Tente de novo online.`;
            continue;
          }
        }
        sniffed.text = pagesToText(sniffed.pages);
      }
      const { bank, rows, error, meta, notice } = await parseFile(sniffed);
      if (error) { line.textContent = `${file.name}: ${error}`; continue; }
      if (notice && !rows.length) { line.textContent = `${file.name}: ${notice}`; continue; }
      if (!rows.length) { line.textContent = `${file.name}: não encontrei lançamentos.`; continue; }

      const id = `${slug(bank)}-${hash.slice(0, 12)}`;
      const refDate = (meta && meta.refDate) || rows.reduce((m, r) => (r.date > m ? r.date : m), '');
      await saveTx(rows.map(r => ({ ...r, invoiceId: id })));
      await saveInvoice({
        id, bank, refDate, count: rows.length, total: sumRows(rows),
        statedTotal: meta?.statedTotal ?? null, importedAt: new Date().toISOString(),
      });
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
  const [tx, userRules, invoices] = await Promise.all([allTx(), allRules(), allInvoices()]);
  const stats = invoiceStats(tx);

  // Fatura cujos lançamentos foram todos sobrescritos por outra some sozinha
  const live = [];
  for (const inv of invoices) {
    if (stats.has(inv.id)) live.push(inv);
    else await deleteInvoice(inv.id);
  }
  live.sort((a, b) => (b.refDate || '').localeCompare(a.refDate || '') || a.bank.localeCompare(b.bank));

  const rows = categorizeAll(tx, userRules);
  if (!rows.length) {
    for (const id of ['invoices', 'summary', 'subs']) $(id).innerHTML = '';
    return;
  }

  // Pílulas
  $('invoices').innerHTML = live.map(inv => {
    const st = stats.get(inv.id);
    const tip = `${st.count} lançamentos` + (inv.statedTotal != null ? ` · total da fatura ${brl(inv.statedTotal)}` : '');
    return `<span class="pill" title="${escapeHtml(tip)}"><span class="pill-t">${escapeHtml(invoiceLabel(inv))}</span>` +
      `<span class="pill-v">${brl(st.total)}</span>` +
      `<button class="pill-x" data-del="${escapeHtml(inv.id)}" aria-label="Remover fatura ${escapeHtml(invoiceLabel(inv))}">&times;</button></span>`;
  }).join('');

  const { groups, grand, net } = groupByCategory(rows);

  // Total acumulado + categorias expansíveis
  $('summary').innerHTML =
    `<div class="card total"><div class="md-typescale-label-large">Total acumulado</div>` +
    `<div class="md-typescale-display-small">${brl(net)}</div>` +
    `<div class="md-typescale-body-small muted">${live.length} ${live.length === 1 ? 'fatura' : 'faturas'} · ${rows.length} lançamentos</div></div>` +
    `<div class="card cats"><h3 class="md-typescale-title-medium">Gastos por categoria</h3>` +
    groups.map(g => {
      const c = catById[g.cat];
      const pct = grand ? g.total / grand * 100 : 0;
      return `<details class="cat" data-cat="${g.cat}"${openCats.has(g.cat) ? ' open' : ''} style="--c:${c.color}">` +
        `<summary><span class="logo logo-cat"><span class="material-symbols-outlined">${c.icon}</span></span>` +
        `<span class="cat-main"><span class="cat-name">${escapeHtml(c.name)}</span><span class="bar"><i style="width:${pct.toFixed(1)}%"></i></span></span>` +
        `<span class="cat-val">${brl(g.total)}<small>${pct.toFixed(0)}% · ${g.items.length}</small></span></summary>` +
        `<div class="cat-items">` + g.items.map(r => `<div class="tx">${logoHtml(r.desc, r.cat)}<span class="tx-main"><span class="tx-desc">${escapeHtml(r.desc)}</span>` +
          `<small>${fmtDate(r.date)}${r.installment ? ` · parcela ${r.installment.n}/${r.installment.total}` : ''} · ${escapeHtml(r.bank)}</small></span>` +
          `<span class="tx-val${r.amount < 0 ? ' neg' : ''}">${brl(r.amount)}</span></div>`).join('') +
        `</div></details>`;
    }).join('') + '</div>';

  // Assinaturas detectadas
  const subs = detectSubscriptions(rows);
  $('subs').innerHTML = subs.length
    ? `<div class="card"><h3 class="md-typescale-title-medium">Assinaturas detectadas: ${brl(subs.reduce((s, x) => s + x.monthly, 0))}/mês</h3>` +
      subs.map(s => `<div class="tx">${logoHtml(s.name, 'assinaturas')}<span class="tx-main"><span class="tx-desc">${escapeHtml(s.name)}</span><small>${s.months} meses</small></span><span class="tx-val">${brl(s.monthly)}</span></div>`).join('') + '</div>'
    : '';
}

// Abrir/fechar categoria (toggle não borbulha: captura)
$('summary').addEventListener('toggle', ev => {
  const d = ev.target;
  if (!d.dataset || !d.dataset.cat) return;
  if (d.open) openCats.add(d.dataset.cat); else openCats.delete(d.dataset.cat);
}, true);

// Remover fatura (pílula)
$('invoices').addEventListener('click', async ev => {
  const btn = ev.target.closest('[data-del]');
  if (!btn) return;
  const label = btn.getAttribute('aria-label').replace('Remover fatura ', '');
  if (confirm(`Remover a fatura ${label} e todos os seus lançamentos?`)) {
    await deleteInvoice(btn.dataset.del);
    render();
  }
});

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
