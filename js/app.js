import { sniff } from './detect.js';
import { parseFile, pickParser } from './parsers/index.js';
import { extractPages, pagesToText, hasText, ocrPages, isPasswordError } from './pdf.js';
import { detectSubscriptions, CATEGORIES } from './categories.js';
import { saveTx, allTx, allRules, allInvoices, saveInvoice, deleteInvoice, clearAll, exportBackup, importBackup, allOverrides, saveOverride, deleteOverride, allCategories, saveCategory } from './db.js';
import { brandFor } from './brands.js';
import { categorizeAll, groupByCategory, invoiceStats, invoiceLabel, fmtDate } from './report.js';
import { VERSION } from './version.js';
import { sumRows } from './normalize.js';
import { overrideKey, applyOverrides, buildOverride, mergeOverrides, allCategoryList, makeCategory, findCategoryByName } from './overrides.js';

const $ = id => document.getElementById(id);
$('appVersion').textContent = VERSION;
const brl = n => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
let catById = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));
// Estado da tela: lançamentos já com edições aplicadas, lista de categorias e edições (para o modal)
let view = { rows: [], cats: CATEGORIES, overrides: new Map() };
let selectedId = null;

// Padrões que acompanham o projeto (data/defaults.json): edições e categorias; as da pessoa vencem.
let defaultsPromise;
const loadDefaults = () => (defaultsPromise ||= fetch('./data/defaults.json').then(r => (r.ok ? r.json() : null)).catch(() => null)
  .then(d => ({ overrides: (d && d.overrides) || [], categories: (d && d.categories) || [] })));
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Categorias abertas sobrevivem aos re-renders
const openCats = new Set();

async function sha256(buf) {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Logo da empresa (SVG embutido, sem requisição externa); se a pessoa escolheu um ícone, ele vale; senão, o ícone da categoria.
function logoHtml(desc, cat, icon) {
  const c = catById[cat] || catById.outros;
  if (icon) {
    return `<span class="logo logo-cat" style="--c:${c.color}"><span class="material-symbols-outlined">${escapeHtml(icon)}</span></span>`;
  }
  const b = brandFor(desc);
  if (b && b.d) {
    return `<span class="logo" style="background:${b.bg}" title="${escapeHtml(b.name)}"><svg viewBox="${b.vb}" aria-hidden="true"><path fill="${b.fg}" d="${b.d}"/></svg></span>`;
  }
  if (b) {
    return `<span class="logo logo-txt" style="background:${b.bg};color:${b.fg}" title="${escapeHtml(b.name)}">${escapeHtml(b.init)}</span>`;
  }
  return `<span class="logo logo-cat" style="--c:${c.color}" title="${escapeHtml(c.name)}"><span class="material-symbols-outlined">${c.icon}</span></span>`;
}

// Linha de status; `busy` mostra a ampulheta animada (leitura demorada, como o OCR).
function setLine(line, text, busy = false) {
  line.textContent = '';
  if (busy) {
    const i = document.createElement('span');
    i.className = 'material-symbols-outlined hourglass';
    i.setAttribute('aria-hidden', 'true');
    i.textContent = 'hourglass_top';
    line.append(i, ' ');
  }
  line.append(text);
}

// Modal de senha do PDF (md-dialog). Devolve a senha digitada ou null se a pessoa cancelar. A senha não é guardada.
function askPassword(fileName, wrong) {
  const dlg = $('pwdDialog');
  const input = $('pwdInput');
  $('pwdFile').textContent = fileName;
  input.value = '';
  input.error = !!wrong;
  input.errorText = wrong ? 'Senha incorreta. Tente de novo.' : '';
  return new Promise(resolve => {
    dlg.addEventListener('closed', () => {
      resolve(dlg.returnValue === 'ok' && input.value ? input.value : null);
    }, { once: true });
    dlg.returnValue = '';
    dlg.show();
    setTimeout(() => input.focus(), 50);
  });
}

(function wirePasswordDialog() {
  $('pwdInput').addEventListener('keydown', ev => { if (ev.key === 'Enter') $('pwdDialog').close('ok'); });
  $('pwdOk').addEventListener('click', () => $('pwdDialog').close('ok'));
  $('pwdCancel').addEventListener('click', () => $('pwdDialog').close('cancel'));
})();

// Abre o PDF, pedindo a senha quantas vezes for preciso. Devolve { pages, password } ou null se cancelado.
async function openPdf(sniffed, fileName) {
  let password;
  for (;;) {
    try {
      return { pages: await extractPages(sniffed.buf, undefined, password), password };
    } catch (e) {
      if (!isPasswordError(e)) throw e;
      // code 2 = a senha digitada estava errada
      password = await askPassword(fileName, e.code === 2);
      if (password === null) return null;
    }
  }
}

async function handleFiles(files) {
  const status = $('status');
  status.innerHTML = '';
  for (const file of files) {
    const line = document.createElement('p');
    setLine(line, `Lendo ${file.name}...`, true);
    status.append(line);
    try {
      const sniffed = await sniff(file);
      const hash = await sha256(sniffed.buf || await file.arrayBuffer());
      if (sniffed.kind === 'pdf') {
        const opened = await openPdf(sniffed, file.name);
        if (!opened) { setLine(line, `${file.name}: PDF protegido por senha; envio cancelado.`); continue; }
        sniffed.pages = opened.pages;
        sniffed.text = pagesToText(sniffed.pages);
        // Sem texto (PDF só imagem) ou com texto que nenhum banco reconhece (texto corrompido): lê por OCR
        if (!hasText(sniffed.pages) || !pickParser(sniffed)) {
          setLine(line, `${file.name}: lendo a fatura como imagem (OCR, pode levar cerca de um minuto)...`, true);
          const textPages = sniffed.pages;
          try {
            const progress = (p, n) => setLine(line, `${file.name}: OCR, página ${p} de ${n}...`, true);
            sniffed.ocr = true;
            sniffed.pages = await ocrPages(sniffed.buf, progress, undefined, opened.password);
            // Faturas em duas colunas (Itaú, Santander): relê em colunas e com mais resolução
            const hint = pickParser({ ...sniffed, text: pagesToText(sniffed.pages) });
            if (hint) sniffed.parser = hint;
            if (hint && hint.ocrSplits) {
              sniffed.pages = await ocrPages(sniffed.buf, (p, n) => setLine(line, `${file.name}: OCR em colunas, página ${p} de ${n}...`, true), undefined, opened.password, { splits: hint.ocrSplits });
            }
          } catch (e) {
            console.error(e);
            if (!hasText(textPages)) {
              setLine(line, `${file.name}: este PDF é uma imagem e o leitor de OCR não carregou (precisa de internet na primeira vez). Tente de novo online.`);
              continue;
            }
            sniffed.ocr = false;
            sniffed.pages = textPages; // OCR indisponível: segue com o texto original
          }
        }
        sniffed.text = pagesToText(sniffed.pages);
      }
      const { bank, rows, error, meta, notice } = await parseFile(sniffed);
      if (error) { line.textContent = `${file.name}: ${error}${sniffed.kind === 'pdf' ? ` (${sniffed.pages.length} página(s), ${sniffed.text.length} caracteres lidos${sniffed.ocr ? ', por OCR' : ''})` : ''}`; continue; }
      if (notice && !rows.length) { line.textContent = `${file.name}: ${notice}`; continue; }
      if (!rows.length) { line.textContent = `${file.name}: não encontrei lançamentos${sniffed.kind === 'pdf' ? ` (banco: ${bank || 'não reconhecido'}; ${sniffed.pages.length} página(s), ${sniffed.text.split('\n').length} linhas lidas${sniffed.ocr ? ' por OCR' : ''})` : ''}.`; continue; }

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
  const [tx, userRules, invoices, userOv, userCats, defaults] = await Promise.all([allTx(), allRules(), allInvoices(), allOverrides(), allCategories(), loadDefaults()]);
  const stats = invoiceStats(tx);

  // Fatura cujos lançamentos foram todos sobrescritos por outra some sozinha
  const live = [];
  for (const inv of invoices) {
    if (stats.has(inv.id)) live.push(inv);
    else await deleteInvoice(inv.id);
  }
  live.sort((a, b) => (b.refDate || '').localeCompare(a.refDate || '') || a.bank.localeCompare(b.bank));

  const cats = allCategoryList([...defaults.categories, ...userCats]);
  catById = Object.fromEntries(cats.map(c => [c.id, c]));
  const overrides = mergeOverrides(defaults.overrides, userOv);
  const categorized = categorizeAll(tx, userRules).map(r => ({ ...r, autoCat: r.cat }));
  const rows = applyOverrides(categorized, overrides, new Set(cats.map(c => c.id)));
  view = { rows, cats, overrides };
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
        `<div class="cat-items">` + g.items.map(r => `<div class="tx${r.id === selectedId ? ' selected' : ''}" data-id="${escapeHtml(r.id)}" tabindex="0" role="button" aria-pressed="${r.id === selectedId}">${logoHtml(r.desc, r.cat, r.icon)}<span class="tx-main"><span class="tx-desc"${r.edited ? ` title="Nome original: ${escapeHtml(r.desc)}"` : ''}>${escapeHtml(r.name)}</span>` +
          `<small>${fmtDate(r.date)}${r.installment ? ` · parcela ${r.installment.n}/${r.installment.total}` : ''} · ${escapeHtml(r.bank)}</small></span>` +
          `<span class="tx-val${r.amount < 0 ? ' neg' : ''}">${brl(r.amount)}</span>` +
          `<button class="tx-edit" type="button" tabindex="${r.id === selectedId ? 0 : -1}" aria-label="Editar cobrança"><span class="material-symbols-outlined">edit</span></button></div>`).join('') +
        `</div></details>`;
    }).join('') + '</div>';

  // Assinaturas detectadas
  const subs = detectSubscriptions(categorized);
  $('subs').innerHTML = subs.length
    ? `<div class="card"><h3 class="md-typescale-title-medium">Assinaturas detectadas: ${brl(subs.reduce((s, x) => s + x.monthly, 0))}/mês</h3>` +
      subs.map(s => { const o = overrides.get(overrideKey(s.name)); return `<div class="tx">${logoHtml(s.name, 'assinaturas', o && o.icon)}<span class="tx-main"><span class="tx-desc">${escapeHtml((o && o.name) || s.name)}</span><small>${s.months} meses</small></span><span class="tx-val">${brl(s.monthly)}</span></div>`; }).join('') + '</div>'
    : '';
}

// Abrir/fechar categoria (toggle não borbulha: captura)
$('summary').addEventListener('toggle', ev => {
  const d = ev.target;
  if (!d.dataset || !d.dataset.cat) return;
  if (d.open) openCats.add(d.dataset.cat); else openCats.delete(d.dataset.cat);
}, true);

// ---------- Edição de cobrança (modal) ----------
const ICONS = ['shopping_cart', 'restaurant', 'local_cafe', 'fastfood', 'local_bar', 'local_grocery_store', 'storefront', 'shopping_bag',
  'checkroom', 'directions_car', 'local_gas_station', 'directions_bus', 'flight', 'hotel', 'two_wheeler', 'local_parking',
  'home', 'bolt', 'water_drop', 'wifi', 'smartphone', 'tv', 'movie', 'music_note', 'sports_esports', 'fitness_center',
  'local_pharmacy', 'medication', 'health_and_safety', 'school', 'menu_book', 'pets', 'child_care', 'redeem', 'celebration', 'savings',
  'account_balance', 'receipt_long', 'subscriptions', 'credit_card', 'payments', 'build', 'construction', 'content_cut', 'spa', 'beach_access',
  'work', 'computer', 'cloud', 'label'];
let editing = null;

// Lista própria (a nativa filtra pelo texto já digitado e esconde as outras categorias).
// Usa a camada superior do navegador (popover): fica por cima do modal e não é cortada pela rolagem dele.
const listOpen = () => $('edList').matches(':popover-open') || $('edList').classList.contains('inline-open');
function placeCatList() {
  const list = $('edList'), r = $('edCat').getBoundingClientRect();
  const below = innerHeight - r.bottom - 12, above = r.top - 12;
  const up = below < 150 && above > below;
  list.style.left = `${r.left}px`;
  list.style.width = `${r.width}px`;
  list.style.maxHeight = `${Math.max(100, Math.min(240, up ? above : below))}px`;
  list.style.top = up ? 'auto' : `${r.bottom + 4}px`;
  list.style.bottom = up ? `${innerHeight - r.top + 4}px` : 'auto';
}
function showCatList(all) {
  const q = all ? '' : overrideKey($('edCat').value);
  const items = view.cats.filter(c => !q || overrideKey(c.name).includes(q));
  $('edList').innerHTML = items.map(c => `<li role="option" data-id="${escapeHtml(c.id)}" aria-selected="${c.id === editing.catId}"><span class="material-symbols-outlined" style="color:${c.color}">${c.icon}</span>${escapeHtml(c.name)}</li>`).join('');
  if (!items.length) { hideCatList(); return; }
  if ($('edList').showPopover) {
    placeCatList();
    if (!listOpen()) $('edList').showPopover();
  } else {
    $('edList').classList.add('inline-open'); // navegador sem popover: lista dentro do modal
  }
  $('edCat').setAttribute('aria-expanded', 'true');
}
function hideCatList() {
  const l = $('edList');
  if (l.hidePopover && l.matches(':popover-open')) l.hidePopover();
  l.classList.remove('inline-open');
  $('edCat').setAttribute('aria-expanded', 'false');
}
function paintEditIcon() {
  const r = editing.row;
  const cat = view.cats.find(c => c.id === editing.catId) || catById[r.autoCat] || catById.outros;
  const prev = catById;
  catById = Object.fromEntries(view.cats.map(c => [c.id, c]));
  $('edIconView').innerHTML = logoHtml(r.desc, cat.id, editing.icon);
  catById = prev;
}

function paintPicker() {
  $('edPicker').innerHTML = `<button type="button" class="ed-pick ed-pick-default" data-icon="" aria-pressed="${!editing.icon}" title="Ícone padrão">padrão</button>` +
    ICONS.map(i => `<button type="button" class="ed-pick" data-icon="${i}" aria-pressed="${editing.icon === i}" title="${i.replace(/_/g, ' ')}"><span class="material-symbols-outlined">${i}</span></button>`).join('');
}

// Mostra o "+" só quando o texto digitado não existe na lista
function syncCatField() {
  const txt = $('edCat').value.trim();
  const found = findCategoryByName(view.cats, txt);
  $('edAdd').hidden = !txt || !!found;
  $('edCatHint').textContent = !txt ? `Automática: ${(catById[editing.row.autoCat] || {}).name || ''}` : found ? '' : 'Categoria nova: toque no + (ou confirme) para criá-la.';
  // Trocou para outra categoria existente: o ícone acompanha a categoria
  if (found && found.id !== editing.catId) { editing.catId = found.id; editing.icon = found.icon; paintEditIcon(); if (!$('edPicker').hidden) paintPicker(); }
}

function openEdit(id) {
  const row = view.rows.find(r => r.id === id);
  if (!row) return;
  const cur = view.cats.find(c => c.id === row.cat);
  editing = { row, icon: row.icon || '', catId: row.cat };
  $('edName').value = row.name;
  $('edOrig').textContent = `Nome original na fatura: ${row.desc}`;
  $('edCat').value = cur ? cur.name : '';
  hideCatList();
  $('edPicker').hidden = true;
  paintEditIcon();
  syncCatField();
  $('editDialog').show();
}

async function confirmEdit() {
  if (!editing) return;
  const { row } = editing;
  const txt = $('edCat').value.trim();
  let catId = row.autoCat;
  if (txt) {
    let c = findCategoryByName(view.cats, txt);
    if (!c) { c = makeCategory(txt); await saveCategory(c); }
    catId = c.id;
  }
  const rec = buildOverride(row.desc, row.autoCat, { name: $('edName').value, category: catId, icon: editing.icon });
  if (rec) await saveOverride(rec); else await deleteOverride(overrideKey(row.desc));
  editing = null;
  $('editDialog').close('ok');
  await render();
}

(function wireEditDialog() {
  $('edIcon').addEventListener('click', () => { $('edPicker').hidden = !$('edPicker').hidden; if (!$('edPicker').hidden) paintPicker(); });
  $('edPicker').addEventListener('click', ev => {
    const b = ev.target.closest('[data-icon]');
    if (!b) return;
    editing.icon = b.dataset.icon;
    paintPicker(); paintEditIcon();
  });
  $('edCat').addEventListener('input', () => { syncCatField(); showCatList(false); });
  $('edCat').addEventListener('keydown', ev => { if (ev.key === 'Escape' && listOpen()) { ev.stopPropagation(); hideCatList(); } if (ev.key === 'ArrowDown' && !listOpen()) showCatList(true); });
  $('edToggle').addEventListener('mousedown', ev => ev.preventDefault());
  $('edToggle').addEventListener('click', () => { if (!listOpen()) showCatList(true); else hideCatList(); $('edCat').focus(); });
  $('edList').addEventListener('mousedown', ev => ev.preventDefault());
  $('edList').addEventListener('click', ev => {
    const li = ev.target.closest('li[data-id]');
    if (!li) return;
    const c = view.cats.find(x => x.id === li.dataset.id);
    $('edCat').value = c.name;
    hideCatList(); syncCatField();
  });
  $('edCat').addEventListener('blur', hideCatList);
  addEventListener('resize', () => { if (listOpen()) placeCatList(); });
  $('editDialog').addEventListener('closed', hideCatList);
  $('edAdd').addEventListener('click', async () => {
    const txt = $('edCat').value.trim();
    if (!txt || findCategoryByName(view.cats, txt)) return;
    const c = makeCategory(txt);
    await saveCategory(c);
    view.cats = allCategoryList([...view.cats.filter(x => x.custom), c]);
    editing.catId = c.id;
    $('edCat').value = c.name;
    editing.icon = c.icon;
    hideCatList(); syncCatField(); paintEditIcon();
  });
  $('edName').addEventListener('keydown', ev => { if (ev.key === 'Enter') confirmEdit(); });
  $('edOk').addEventListener('click', confirmEdit);
  $('edCancel').addEventListener('click', () => { editing = null; $('editDialog').close('cancel'); });
})();

// Seleção da linha: clique seleciona (e desmarca a anterior); o lápis abre o modal
function selectRow(el) {
  const id = el.dataset.id;
  selectedId = selectedId === id ? null : id;
  document.querySelectorAll('#summary .tx').forEach(t => {
    const on = t.dataset.id === selectedId;
    t.classList.toggle('selected', on);
    t.setAttribute('aria-pressed', on);
    const b = t.querySelector('.tx-edit');
    if (b) b.tabIndex = on ? 0 : -1;
  });
}
$('summary').addEventListener('click', ev => {
  const row = ev.target.closest('.tx[data-id]');
  if (!row) return;
  if (ev.target.closest('.tx-edit')) { openEdit(row.dataset.id); return; }
  selectRow(row);
});
$('summary').addEventListener('keydown', ev => {
  const row = ev.target.closest('.tx[data-id]');
  if (row && ev.target === row && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); selectRow(row); }
});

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
  a.download = `pfm-backup-${new Date().toISOString().slice(0, 10)}.json`;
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
