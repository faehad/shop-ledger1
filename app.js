import { empty, day, ops, rows, rollover, validate, csv, round } from './core.js';
import { tx, getKey } from './db.js';
import { t, errText } from './i18n.js';

let S = empty(), view = 'inv', lang = 'en', notice = false;
try { lang = localStorage.lang || 'en'; } catch {}

const $ = (q) => document.querySelector(q);
const T = (k) => t(lang, k);
const h = (v) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const digits = (v) => v.replace(/[٠-٩۰-۹]/g, (c) => c.charCodeAt(0) & 15).replace(/[٫,]/g, '.');
const say = (m) => {
  const el = $('#msg');
  if (!el) return;
  el.textContent = m;
  clearTimeout(say._t);
  say._t = setTimeout(() => { el.textContent = ''; }, 3000);
};

async function commit(fn) {
  try {
    S = await tx((s = empty(), kv) => {
      const n = structuredClone(s);
      fn(n, kv, s);
      kv.put(n, 'state');
      return n;
    });
    render();
    return true;
  } catch (e) {
    say(errText(lang, e.message));
    return false;
  }
}

const run = (op, args) =>
  commit((s) => {
    const d = day();
    if (d < s.lastSeen) throw Error('clock');
    rollover(s, d);
    ops[op](s, args, d);
  });

const boot = () =>
  commit((s, kv) => {
    const done = rollover(s, day());
    done.forEach((m) => kv.put(structuredClone(s), 'snap:' + m));
    if (done.length) notice = true;
  });

const field = (label, name, attr = '') => `<label>${T(label)}<input name="${name}" ${attr}></label>`;
const qty = (name = 'qty') => field('qty', name, 'inputmode="decimal" required');
const picker = () =>
  `${field('search', 'find', 'type="search" autocomplete="off"')}<label><select name="item_id" size="5">${S.items.map((i) => `<option value="${i.id}">${h(i.name)}: ${i.quantity} ${i.unit}</option>`).join('')}</select></label>`;
const form = (body) => `<form>${body}<button>${T('save')}</button></form>`;

const line = (r) => {
  const i = S.items.find((x) => x.id === r.item_id) || { name: '?', unit: '' };
  const open = r.type !== 'adjustments' && S.monthly_locks?.[r.date.slice(0, 7)]?.status !== 'LOCKED';
  return `<div class="row"><span>${h(i.name)}<br><small>${r.date}, ${T(r.type === 'sales' ? 'sold' : r.type === 'stock_in' ? 'in' : 'adj')} ${h(r.reason || r.note || '')}</small></span><span class="tag">${r.qty} ${i.unit}</span>${open ? `<span><button data-edit="${r.type}:${r.id}">${T('edit')}</button> <button data-void="${r.type}:${r.id}">${T('void')}</button></span>` : ''}</div>`;
};

const total = (id, type, p) =>
  round(rows(S, p).filter((r) => r.item_id === id && r.type === type).reduce((a, r) => a + r.qty, 0));

const views = {
  inv: () =>
    `${field('search', 'find', 'type="search"')}${S.items.map((i) => `<div class="row" data-name="${h(i.name.toLowerCase())}"><span>${h(i.name)}</span><span class="tag">${i.quantity} ${i.unit}</span><button data-item="${i.id}">${T('edit')}</button></div>`).join('')}
    <form><h3>${T('add')}</h3><input type="hidden" name="id">${field('name', 'name', 'required')}<label>${T('unit')}<select name="unit">${['piece', 'pack', 'kg', 'm', 'L'].map((u) => `<option>${u}</option>`).join('')}</select></label>${field('opening', 'opening', 'inputmode="decimal"')}<button>${T('save')}</button></form>`,
  sale: () => form(picker() + qty() + field('note', 'note')),
  restock: () => form(picker() + qty() + field('date', 'date', `type="date" value="${day()}" max="${day()}"`) + field('note', 'note')),
  adj: () =>
    form(picker() + qty('delta').replace('inputmode="decimal"', 'inputmode="text" placeholder="-2 / 5"') + field('reason', 'reason', 'required') + field('month', 'target_month', 'type="month"')) +
    rows(S, '').filter((r) => r.type === 'adjustments').reverse().map(line).join(''),
  history: () => `${field('date', 'month', `type="month" value="${day().slice(0, 7)}"`)}${field('date', 'day', 'type="date"')}<div id="out"></div>`,
  backup: () =>
    `<p>${T('stored')}: ${S.items.length + rows(S, '').length}<br>${T('last')}: ${(S.lastExport || '').slice(0, 10) || T('never')}</p>
    <p><button data-do="json">${T('share')}</button> <button data-do="csv">${T('csv')}</button></p>${field('restore', 'file', 'type="file" accept=".json"')}<button data-do="undo">${T('undo')}</button>
    <h3>${T('records')}</h3>${Object.values(S.backup_logs || {}).reverse().map((l) => `<div class="row"><span>${l.file_name} (${l.tx_count}) ${l.status}</span><button data-snap="${l.year_month}">⤓</button></div>`).join('')}`,
};

function history() {
  const p = $('[name=day]')?.value || $('[name=month]')?.value || '';
  const m = p.slice(0, 7);
  $('#out').innerHTML =
    S.items.map((i) => `<div class="row"><span>${h(i.name)}</span><small>${T('stock')} ${i.quantity}, ${T('sold')} ${total(i.id, 'sales', m)}, ${T('in')} ${total(i.id, 'stock_in', m)}</small></div>`).join('') +
    '<hr>' +
    rows(S, p).reverse().map(line).join('');
}

function render() {
  document.documentElement.lang = lang === 'ku' ? 'ku-Arab' : 'en';
  document.documentElement.dir = lang === 'ku' ? 'rtl' : 'ltr';
  $('#title').textContent = T('title');
  $('#lang').textContent = lang === 'ku' ? 'English' : 'کوردی';
  const lastExp = S.lastExport || '';
  const stale = Date.now() - Date.parse(lastExp || 0) > 7 * 864e5;
  $('#banner').innerHTML =
    (day() < S.lastSeen ? `<p class="tag">${T('clock')}</p>` : '') +
    (notice || stale
      ? `<p class="row"><span>${notice ? T('banner') + ' ' : ''}${T('last')}: ${lastExp.slice(0, 10) || T('never')}, ${T('stored')}: ${S.items.length + rows(S, '').length}</span><button data-do="json">⤴</button></p>`
      : '');
  $('nav').innerHTML = Object.keys(views).map((k) => `<button data-view="${k}" class="${k === view ? 'on' : ''}">${T(k)}</button>`).join('');
  $('main').innerHTML = views[view]();
  if (view === 'history') history();
}

async function send(name, text, type) {
  const file = new File([text], name, { type });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    return true;
  } catch {
    return false;
  }
}

document.addEventListener('input', (e) => {
  const { name, value } = e.target;
  const q = value.toLowerCase();
  if (name === 'find') {
    const sel = $('[name=item_id]');
    if (sel) {
      [...sel.options].forEach((o) => { o.hidden = !o.text.toLowerCase().includes(q); });
      sel.value = '';
    } else {
      document.querySelectorAll('[data-name]').forEach((r) => { r.hidden = !r.dataset.name.includes(q); });
    }
  }
  if (name === 'month' && $('[name=day]')) $('[name=day]').value = '';
  if (name === 'month' || name === 'day') history();
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  for (const k of ['qty', 'delta', 'opening']) if (d[k]) d[k] = digits(d[k]);
  const btn = e.target.querySelector('button');
  if (btn) btn.disabled = true;
  const ok =
    view === 'inv'
      ? await run('saveItem', d)
      : view === 'adj'
        ? await run('adjust', d)
        : await run('record', { ...d, type: view === 'sale' ? 'sales' : 'stock_in', date: d.date || day() });
  if (btn) btn.disabled = false;
  if (ok) say(T('done'));
});

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;

  if (b.id === 'lang') {
    lang = lang === 'en' ? 'ku' : 'en';
    try { localStorage.lang = lang; } catch {}
    render();
    return;
  }
  if (d.view) {
    view = d.view;
    render();
    return;
  }
  if (d.item) {
    const i = S.items.find((x) => x.id === +d.item);
    const f = $('form');
    if (i && f) {
      f.id.value = i.id;
      f.elements.name.value = i.name;
      f.unit.value = i.unit;
      f.scrollIntoView();
    }
    return;
  }
  if (d.edit || d.void) {
    const [type, id] = (d.edit || d.void).split(':');
    const v = d.edit ? prompt(T('qty')) : confirm(T('void') + '?') || undefined;
    if (v) await run('amend', { type, id: +id, qty: d.edit ? digits(v) : null });
    return;
  }
  if (d.do === 'json' || d.do === 'csv') {
    const json = d.do === 'json';
    const ok = await send(`shop_ledger_${day()}.${d.do}`, json ? JSON.stringify(S) : csv(S), json ? 'application/json' : 'text/csv');
    if (ok && json) {
      await commit((s) => {
        s.lastExport = new Date().toISOString();
        Object.values(s.backup_logs || {}).forEach((l) => { l.status = 'SHARED'; });
        notice = false;
      });
    }
    return;
  }
  if (d.snap) {
    const snap = await getKey('snap:' + d.snap);
    if (snap) {
      await send(`shop_ledger_${d.snap}.json`, JSON.stringify(snap), 'application/json');
    }
    return;
  }
  if (d.do === 'undo' && confirm(T('undo') + '?')) {
    const safety = await getKey('safety');
    if (safety) {
      await tx((_, kv) => {
        kv.put(safety, 'state');
        return safety;
      });
      await boot();
    }
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.name !== 'file' || !e.target.files?.[0]) return;
  try {
    const data = validate(JSON.parse(await e.target.files[0].text()));
    if (confirm(T('confirm'))) {
      const ok = await commit((s, kv, old) => {
        kv.put(old, 'safety');
        const seen = s.lastSeen;
        Object.assign(s, data, { lastSeen: seen });
        rollover(s, day());
      });
      if (ok) say(T('done'));
    }
  } catch {
    say(T('file'));
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && day() !== S.lastSeen) boot();
});

navigator.storage?.persist?.();
navigator.serviceWorker?.register('./sw.js');
boot();