// Админка Zakazko (мини-приложение для админов бота). Вид — как кабинет клиента и программа.
// Данные: сразу снимок из адреса (#a=, его кладёт бот в кнопку 🛠), затем свежие с сервера POST /admin
// (сервер проверяет подпись Telegram и что это админ). Действия — там же; ответы, которые удобнее в чате
// (ключ, файл оплат, оферта, сброс), бот присылает в чат.
const tg = window.Telegram && Telegram.WebApp;
const inTG = !!(tg && tg.platform && tg.platform !== 'unknown');
const dark = inTG ? tg.colorScheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
document.documentElement.classList.toggle('dark', dark);
if (tg) {
  tg.ready(); tg.expand();
  try { tg.setHeaderColor(dark ? '#16171B' : '#F4F6FA'); tg.setBackgroundColor(dark ? '#1C1D22' : '#FFFFFF'); } catch (e) { /* старый Telegram */ }
}
const API = 'https://bot.zakazko.workers.dev/admin';
const live = () => inTG && !!tg.initData;

const DAY = 86400000;
const TERMS = [[1, '1 мес'], [3, '3 мес'], [6, '6 мес'], [12, '1 год'], [24, '2 года']];
const PLANS = { agent: 'Агент', acc: 'Бухгалтер', full: 'Полная' };
const PLAN_BY_NAME = { 'Агент': 'agent', 'Бухгалтер': 'acc', 'Полная': 'full' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtCode = c => (String(c).match(/.{4}/g) || [c]).join('-');
const parseISO = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const ru = d => d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
const today = (() => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; })();
const daysLeft = iso => Math.round((parseISO(iso) - today) / DAY) + 1;
const kindOf = n => n <= 0 ? 'bad' : n <= 14 ? 'warn' : 'ok';
const som = x => String(Math.round(+x || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' сум';
const planChip = p => PLANS[p] ? `<span class="chip ${p}">${PLANS[p]}</span>` : '';

const ICON = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  pay: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6.5 15h4"/>',
  firm: '<path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M3 21h18M8 8h3M8 12h3M8 16h3"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  set: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>', renew: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
};
const ic = n => `<svg class="i" viewBox="0 0 24 24">${ICON[n]}</svg>`;

function toast(t) { const el = document.getElementById('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2200); }
function ask(text) { return new Promise(res => inTG && tg.showConfirm ? tg.showConfirm(text, res) : res(confirm(text))); }
const haptic = k => { try { tg.HapticFeedback.notificationOccurred(k); } catch (e) { /* */ } };

// ---------- данные ----------
let D = null, PAGE = sessionStorage.getItem('zk-adm') || 'home', BUSY = false;
const S = { filter: 'all', q: '', months: 12, plan: 'full', open: '' };

async function readHash() {
  const p = new URLSearchParams(location.hash.slice(1)).get('a');
  if (!p) return null;
  const b64 = p.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(b64 + '==='.slice((b64.length + 3) % 4)), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return JSON.parse(await new Response(stream).text());
}
async function api(act, arg) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ initData: tg.initData, act: act || '', arg: arg || '' }) });
  const j = await r.json().catch(() => ({ ok: false, error: 'Сервер не ответил.' }));
  if (j.d) D = j.d;
  return j;
}
async function refresh(silent) {
  if (!live()) { if (!silent) toast('Откройте админку кнопкой 🛠 в чате с ботом'); return; }
  try { const j = await api(); render(); if (!silent) toast(j.ok ? 'Обновлено' : j.error); }
  catch (e) { if (!silent) toast('Нет связи'); }
}
// Старые ссылки-действия (вне Telegram-подписи) — через чат, как раньше
function toBot(start) {
  if (!inTG) return toast('Откройте админку из Telegram');
  tg.openTelegramLink(`https://t.me/${(D && D.b) || 'Zakazko_bot'}?start=${start}`); tg.close();
}
async function act(name, arg, confirmText, fallback) {
  if (BUSY) return;
  if (confirmText && !(await ask(confirmText))) return;
  if (!live()) return fallback ? toBot(fallback) : toast('Откройте админку кнопкой 🛠 в чате с ботом');
  BUSY = true; document.body.classList.add('busy');
  try { const j = await api(name, arg); haptic(j.ok ? 'success' : 'error'); render(); toast(j.ok ? (j.msg || 'Готово') : j.error); return j; }
  catch (e) { toast('Нет связи — попробуйте ещё раз'); }
  finally { BUSY = false; document.body.classList.remove('busy'); }
}
const say = (cmd, confirmText) => act('say', cmd, confirmText);

// журнал -> по одной записи на компьютер
function group(rows) {
  const by = new Map();
  for (const [issued, name, code, until, how, x, plan] of rows || []) {
    const g = by.get(code) || { code, h: [], active: false };
    g.h.push({ issued, until, how, x: !!x, plan: plan || '' });
    g.name = name || g.name;
    if (!x) Object.assign(g, { until, issued, plan: plan || '', active: true });
    else if (!g.active) g.until = until;
    by.set(code, g);
  }
  return [...by.values()].map(g => ({ ...g, pl: PLAN_BY_NAME[g.plan] || '', cancelled: !g.active, left: g.active ? daysLeft(g.until) : 0 }));
}
const firmOfCode = code => (D.f || []).find(f => f.pcs.some(p => p[0] === code));

// ---------- разделы ----------
const PAGES = [['home', 'Обзор', 'home', 'Работа'], ['pay', 'Оплаты', 'pay', 'Работа'], ['firms', 'Фирмы', 'firm', 'Работа'],
  ['keys', 'Ключи', 'key', 'Работа'], ['new', 'Выдать ключ', 'plus', 'Инструменты'], ['clients', 'Клиенты', 'users', 'Инструменты'],
  ['live', 'Работают сейчас', 'pc', 'Инструменты'], ['set', 'Настройки', 'set', 'Инструменты']];
const review = () => (D.o || []).filter(o => o.st === 'review');

function nav() {
  let g = '', h = '';
  const cnt = { pay: review().length, firms: (D.f || []).length, keys: group(D.r).length, clients: (D.c || []).length, live: (D.live || []).length };
  for (const [id, title, icon, grp] of PAGES) {
    if (grp !== g) { h += `<div class="nav-h">${grp}</div>`; g = grp; }
    h += `<button class="nav-i ${PAGE === id ? 'on' : ''}" data-page="${id}">${ic(icon)}${title}${cnt[id] ? `<span class="cnt">${cnt[id]}</span>` : ''}</button>`;
  }
  document.getElementById('nav').innerHTML = h;
}
const head = (t, lead, right = '') => `<div class="page-h"><div><h1>${t}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}</div>${right}</div>`;

function pageHome() {
  const items = group(D.r), rv = review();
  const soon = items.filter(i => !i.cancelled && i.left > 0 && i.left <= 14 && !firmOfCode(i.code));
  const firmsSoon = (D.f || []).filter(f => f.u && daysLeft(f.u) <= 14);
  const month = (D.o || []).filter(o => o.st === 'done' && (Date.now() - parseRu(o.at)) < 30 * DAY).reduce((s, o) => s + (+o.sum || 0), 0);
  const att = [];
  if (rv.length) att.push(['bad', `${rv.length} ${rv.length === 1 ? 'оплата ждёт' : 'оплаты ждут'} проверки`, 'pay', 'Проверить']);
  for (const f of firmsSoon) att.push([daysLeft(f.u) <= 0 ? 'bad' : 'warn', `Фирма «${esc(f.n)}»: подписка ${daysLeft(f.u) <= 0 ? 'закончилась' : 'до ' + ru(parseISO(f.u))}`, 'firms', 'Фирмы']);
  if (soon.length) att.push(['warn', `${soon.length} отдельных ключей заканчиваются в ближайшие 14 дней`, 'keys:soon', 'Ключи']);
  return head('Обзор', 'Что требует внимания и как дела.') + `
    <div class="tiles">
      <button class="tile" data-go="pay"><b>${rv.length}</b><span>оплат на проверке</span></button>
      <button class="tile" data-go="firms"><b>${(D.f || []).length}</b><span>фирм</span></button>
      <button class="tile" data-go="keys"><b>${items.filter(i => !i.cancelled && i.left > 0).length}</b><span>действующих ключей</span></button>
      <button class="tile" data-go="live"><b>${(D.live || []).length}</b><span>работают сейчас</span></button></div>
    <section class="card att"><div class="card-t" style="margin-bottom:6px">Внимание</div>
      ${att.length ? att.map(([k, t, go, b]) => `<div class="alert"><i class="dot ${k}"></i><span>${t}</span><button class="btn sm" data-go="${go}">${b}</button></div>`).join('')
        : '<div class="small">Всё спокойно — проверять нечего.</div>'}</section>
    <section class="card"><div class="card-h"><div class="card-t">Оплачено за 30 дней</div><span class="sum">${som(month)}</span></div>
      <div class="small">По заказам в боте (картой и по счёту). Полный учёт для налоговой — «Оплаты» → «Файл для налоговой».</div></section>`;
}
function parseRu(s) { const m = /^(\d\d)\.(\d\d)\.(\d{4})/.exec(s || ''); return m ? new Date(+m[3], m[2] - 1, +m[1]).getTime() : 0; }

function orderRow(o, actions) {
  return `<div class="ord"><div style="min-width:0"><div class="nm" style="white-space:normal">${esc(o.firm ? '🏢 ' + o.firm : o.who || 'Клиент')}${o.u ? ` <span class="small">@${esc(o.u)}</span>` : ''}</div>
      <div class="small">${esc(o.what)}</div><div class="small">${esc(o.at)} · заказ ${esc(o.id)} · ${o.pay === 'inv' ? 'счёт' + (o.inn ? ', ИНН ' + esc(o.inn) : '') : 'карта'}</div></div>
    <div style="text-align:right"><div class="sum">${som(o.sum)}</div><span class="chip ${o.st === 'done' ? 'ok' : o.st === 'rejected' ? 'bad' : o.st === 'review' ? 'warn' : ''}">${esc(o.sl)}</span></div>
    ${actions ? `<div class="btns"><button class="btn sm pri" data-ok="${esc(o.id)}">Подтвердить оплату</button><button class="btn sm danger" data-no="${esc(o.id)}">Отклонить</button></div>` : ''}</div>`;
}
function pagePay() {
  const o = D.o || [], rv = review(), wait = o.filter(x => ['pay', 'shot', 'inn'].includes(x.st)), done = o.filter(x => ['done', 'rejected'].includes(x.st));
  const card = (t, list, a, empty) => `<section class="grp"><div class="grp-h"><div class="t">${t}</div><span class="small">${list.length}</span></div>
    ${list.length ? list.map(x => orderRow(x, a)).join('') : `<div class="ord"><span class="small">${empty}</span></div>`}</section>`;
  return head('Оплаты', 'Подтвердите оплату — клиенту сразу уйдут места или ключ.',
    '<button class="btn" data-say="/payments">Файл для налоговой</button>') +
    card('Ждут проверки', rv, true, 'Нет оплат на проверке.') +
    card('В процессе', wait, false, 'Нет начатых заказов.') +
    card('Последние', done.slice(0, 25), false, 'Пока пусто.');
}

function pageFirms() {
  const f = D.f || [];
  if (!f.length) return head('Фирмы', 'Подписки для фирм.') + '<div class="empty"><b>Фирм пока нет</b>Клиент оформляет подписку для фирмы в боте.</div>';
  return head('Фирмы', 'Места, компьютеры и управляющие каждой фирмы.') + f.map(x => {
    const left = x.u ? daysLeft(x.u) : 0;
    const seats = Object.entries(x.s).map(([p, [u, n]]) => `<div class="pl-h">${planChip(p)}<span class="n">занято ${u} из ${n}</span><div class="bar"><i class="acc-c" style="width:${n ? Math.round(u / n * 100) : 0}%"></i></div></div>`).join('');
    const pcs = x.pcs.map(([c, n, p]) => `<div class="slot" style="color:var(--text)">${planChip(p)}<span>${esc(n || 'Компьютер')} <span class="code">${fmtCode(c)}</span></span></div>`).join('');
    const team = x.tm.map(([n, u, r]) => `${r === 'owner' ? '👑' : '🛠'} ${esc(n || '—')}${u ? ' @' + esc(u) : ''}`).join(' · ');
    return `<section class="grp"><div class="grp-h"><div class="t">${esc(x.n)}<span class="small">${x.i ? 'ИНН ' + esc(x.i) + ' · ' : ''}${team}${x.staff ? ` · сотрудников по ссылке: ${x.staff}` : ''}</span></div>
        <span class="chip ${kindOf(left)}">${left > 0 ? 'до ' + ru(parseISO(x.u)) : 'закончилась'}</span></div>
      ${seats}${pcs || '<div class="slot"><span>Компьютеров пока нет</span></div>'}
      <div style="padding:10px 16px;border-top:1px solid var(--border)"><button class="lnk" data-owner="${esc(x.k)}">Сменить владельца…</button>
        <div class="inl" id="own-${esc(x.k)}"><div class="inrow" style="width:100%"><input placeholder="@username нового владельца" id="ownv-${esc(x.k)}">
          <button class="btn sm pri" data-ownergo="${esc(x.k)}" data-q="${esc(x.i || x.n)}">Назначить</button></div></div></div></section>`;
  }).join('');
}

function pageKeys() {
  const items = group(D.r);
  let list = items.filter(i => S.filter === 'all' || (S.filter === 'ok' && i.left > 14) ||
    (S.filter === 'soon' && i.left > 0 && i.left <= 14) || (S.filter === 'bad' && i.left <= 0));
  const q = S.q.trim().toLowerCase(), qc = q.replace(/[-\s]/g, '').toUpperCase();
  if (q) list = list.filter(i => (i.name || '').toLowerCase().includes(q) || (qc && i.code.includes(qc)));
  list.sort((a, b) => a.left - b.left);
  const chips = [['all', 'Все'], ['soon', 'Скоро истекают'], ['bad', 'Истекли / отменены'], ['ok', 'Активны']]
    .map(([f, t]) => `<button data-f="${f}" class="${S.filter === f ? 'on' : ''}">${t}</button>`).join('');
  const rows = list.map(i => {
    const fm = firmOfCode(i.code);
    const hist = i.h.slice().reverse().map(h => `<li><span>${esc(h.issued.slice(0, 10))} · ${h.how === 'b' ? 'бот' : h.how === 'h' ? 'bat' : '—'}</span><span>${h.x ? '<s>' : ''}до ${esc(ru(parseISO(h.until)))}${h.plan ? ' · ' + esc(h.plan) : ''}${h.x ? '</s> отменён' : ''}</span></li>`).join('');
    return `<div class="item ${S.open === i.code ? 'open' : ''}"><div class="lr k-lr" data-row="${i.code}">
        <div style="min-width:0"><div class="nm">${esc(i.name || 'Без названия')}</div><div class="code">${fmtCode(i.code)}${fm ? ' · 🏢 ' + esc(fm.n) : ''}</div></div>
        <div class="c2">${planChip(i.pl)}</div><div class="c3 small">${i.cancelled ? '—' : 'до ' + ru(parseISO(i.until))}</div>
        <div><span class="chip ${kindOf(i.left)}">${i.cancelled ? 'отменён' : i.left > 0 ? i.left + ' дн.' : 'истёк'}</span></div></div>
      <div class="det"><ul class="hist">${hist}</ul>
        ${fm ? `<div class="small" style="margin-top:8px">Компьютер фирмы «${esc(fm.n)}» — продлевается вместе с фирмой.</div>` : `
        <div class="small" style="margin-top:10px">Продлить (новый ключ от сегодня, подписка — как сейчас):</div>
        <div class="chips" style="margin-top:6px">${TERMS.map(([n, t]) => `<button data-renew="${i.code}|${n}|${i.pl}">${t}</button>`).join('')}</div>`}
        ${i.cancelled ? '' : `<div class="btns" style="margin-top:10px"><button class="btn sm danger" data-cancel="${i.code}" data-name="${esc(i.name || fmtCode(i.code))}">Отменить ключ</button></div>`}</div></div>`;
  }).join('');
  return head('Ключи', 'Все выданные ключи — по компьютерам.') + `
    <div class="card" style="padding:12px"><input id="q" placeholder="Поиск: клиент или код" value="${esc(S.q)}"><div class="chips" style="margin-top:10px">${chips}</div></div>
    <div class="list">${rows || '<div class="empty" style="border:0">Ничего не найдено</div>'}</div>`;
}

function pageNew() {
  return head('Выдать ключ', 'Ключ придёт в чат с ботом — его можно сразу переслать клиенту.') + `<section class="card">
    <div class="field"><label>Код компьютера клиента</label><input id="code" placeholder="ABCD-EFGH-IJKL-MNOP" autocomplete="off" autocapitalize="characters" spellcheck="false">
      <div class="note" id="codeNote">Код показывается в окне активации программы.</div></div>
    <div class="field"><label>Название клиента</label><input id="nm" placeholder="Например, Ромашка — Алишер" maxlength="80"></div>
    <div class="field"><label>Подписка</label><div class="chips">${Object.entries(PLANS).map(([p, t]) => `<button data-plan="${p}" class="${S.plan === p ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <div class="field"><label>Срок</label><div class="chips">${TERMS.map(([n, t]) => `<button data-m="${n}" class="${S.months === n ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <button class="btn pri" id="issue" disabled>${ic('key')}Выдать ключ</button>
    <div class="note">Прежний ключ этого компьютера перестанет действовать. Своя дата окончания — отправьте код боту и выберите «Своя дата».</div></section>`;
}

function pageClients() {
  const byCode = new Map(group(D.r).map(i => [i.code, i]));
  if (!(D.c || []).length) return head('Клиенты', 'Кто подключён к боту.') + '<div class="empty"><b>Клиентов пока нет</b>Клиент пишет боту — и появляется здесь.</div>';
  return head('Клиенты', 'Кто подключён к боту и какие компьютеры за ним.') + `<div class="list">${D.c.map(([name, user, codes, chat]) => `<div class="ord">
      <div><div class="nm">${esc(name || 'Без имени')}${user ? ` <span class="small">@${esc(user)}</span>` : ''}</div>
      ${codes.map(c => { const i = byCode.get(c); return `<div class="small" style="display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap"><span class="code">${fmtCode(c)}</span>
        ${i ? `<span class="chip ${kindOf(i.left)}">${i.cancelled ? 'отменён' : i.left > 0 ? 'до ' + ru(parseISO(i.until)) : 'истёк'}</span>` : '<span class="chip">ключа нет</span>'}
        <button class="lnk" data-unlink="${chat}-${c}">Отвязать</button></div>`; }).join('') || '<div class="small">Компьютеров нет</div>'}</div>
      <div class="small">id ${esc(chat)}</div></div>`).join('')}</div>`;
}

function pageLive() {
  const l = D.live || [];
  const t = s => { const d = new Date(s * 1000); return ru(d) + ' ' + d.toTimeString().slice(0, 5); };
  return head('Работают сейчас', 'Где программа запущена прямо сейчас (обновляется раз в 10 минут).') +
    (l.length ? `<div class="list">${l.map(([c, n, host, user, since, ver]) => `<div class="ord"><div style="min-width:0"><div class="nm">${esc(n || fmtCode(c))}</div>
      <div class="small">${esc(host)} / ${esc(user)} · с ${t(since)}</div></div><div class="small">${ver ? 'v' + esc(ver) : ''}</div></div>`).join('')}</div>`
      : '<div class="empty"><b>Сейчас нигде не запущена</b>Или стоят старые версии без учёта мест.</div>');
}

function pageSet() {
  const p = D.pay || {}, price = D.price || {}, disc = D.disc || {};
  const terms = [1, 3, 6, 12];
  return head('Настройки', 'Оплата, цены, документы и служебное.') + `
    <section class="card"><div class="card-t" style="margin-bottom:10px">Карта для оплаты</div>
      <div class="small" style="margin-bottom:8px">${p.card ? `Сейчас: <b>${esc(p.card)}</b>${p.holder ? ' — ' + esc(p.holder) : ''}` : 'Оплата картой выключена — клиентам предлагается написать в поддержку.'}</div>
      <div class="inrow"><input id="card" placeholder="8600 1234 5678 9012 Имя Фамилия"><button class="btn" id="cardSave">Сохранить</button></div>
      ${p.card ? '<div class="btns" style="margin-top:8px"><button class="btn sm danger" id="cardOff">Выключить оплату картой</button></div>' : ''}
      <div class="small" style="margin-top:8px">Перечисление с расчётного счёта: ${D.inv ? 'по счёту в боте' : 'по договору, через поддержку'}.</div></section>
    <section class="card"><div class="card-t" style="margin-bottom:6px">Цены</div>
      <table class="prices"><tr><th>Подписка</th>${terms.map(n => `<th>${n === 12 ? '1 год' : n + ' мес'}${disc[n] ? ` −${disc[n]}%` : ''}</th>`).join('')}</tr>
      ${['agent', 'acc', 'full'].map(pl => `<tr><td>${planChip(pl)}</td>${terms.map(n => `<td>${som(Math.round((price[pl] || 0) * n * (100 - (disc[n] || 0)) / 100))}</td>`).join('')}</tr>`).join('')}</table>
      <div class="small" style="margin-top:8px">Цены меняются в коде бота (PRICE_MONTH, DISCOUNT).</div></section>
    <section class="card"><div class="card-t" style="margin-bottom:10px">Документы и рассылки</div>
      <div class="btns" style="margin-top:0"><button class="btn" data-say="/offer">${ic('send')}Оферта (PDF) в чат</button>
        <button class="btn" data-say="/payments">${ic('send')}Файл оплат за год</button>
        <button class="btn" data-say="/release">${ic('send')}Рассылка о новой версии…</button></div>
      <div class="small" style="margin-top:8px">Ответ придёт в чат с ботом. Рассылка сначала покажет черновик — отправите оттуда.</div></section>
    <section class="card"><div class="card-h"><div class="card-t">Журнал работы бота</div><span class="small">последние ${(D.log || []).length}</span></div>
      <pre class="log">${esc((D.log || []).slice().reverse().join('\n') || 'пусто')}</pre></section>
    <section class="card"><div class="card-t" style="margin-bottom:6px">Для тестов</div>
      <div class="small">Сброс очистит журнал ключей, клиентов, фирмы и заказы (учёт оплат останется). Бот спросит в чате, отменять ли ключи.</div>
      <div class="btns"><button class="btn danger" data-say="/reset" data-confirm="Открыть сброс в чате? Сам сброс — только после кнопки там.">🧪 Сбросить всё…</button></div></section>
    <footer>Данные на ${esc(D.t || '')}</footer>`;
}

function render() {
  if (!D) { document.getElementById('app').innerHTML = '<div class="empty"><b>Нет данных</b>Откройте админку кнопкой 🛠 в чате с ботом.</div>'; return; }
  D.c = D.c || []; D.r = D.r || [];
  if (!PAGES.some(p => p[0] === PAGE)) PAGE = 'home';
  document.getElementById('when').textContent = D.t || '—';
  nav();
  const app = document.getElementById('app');
  app.innerHTML = { home: pageHome, pay: pagePay, firms: pageFirms, keys: pageKeys, new: pageNew, clients: pageClients, live: pageLive, set: pageSet }[PAGE]();
  bind(app);
}
function go(page) {
  const [p, f] = page.split(':'); PAGE = p; if (f) S.filter = f; S.open = '';
  sessionStorage.setItem('zk-adm', p); render(); window.scrollTo(0, 0);
}

function bind(app) {
  const $ = s => app.querySelectorAll(s);
  document.querySelectorAll('[data-page]').forEach(b => b.onclick = () => go(b.dataset.page));
  $('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  $('[data-say]').forEach(b => b.onclick = () => say(b.dataset.say, b.dataset.confirm));
  $('[data-ok]').forEach(b => b.onclick = () => { const o = D.o.find(x => x.id === b.dataset.ok);
    act('pay_ok', o.id, `Подтвердить оплату ${som(o.sum)} (заказ ${o.id})? Клиенту сразу уйдут места или ключ.`); });
  $('[data-no]').forEach(b => b.onclick = () => act('pay_no', b.dataset.no, `Отклонить оплату по заказу ${b.dataset.no}? Клиенту напишем, что оплата не подтверждена.`));
  $('[data-owner]').forEach(b => b.onclick = () => document.getElementById('own-' + b.dataset.owner).classList.toggle('on'));
  $('[data-ownergo]').forEach(b => b.onclick = () => {
    let u = document.getElementById('ownv-' + b.dataset.ownergo).value.trim();
    if (!u) return toast('Впишите @username или id');
    if (!/^\d+$/.test(u) && !u.startsWith('@')) u = '@' + u;
    say(`/firm_owner ${b.dataset.q} ${u}`, `Сделать ${u} владельцем фирмы? Прежний владелец потеряет доступ.`);
  });
  // ключи
  $('[data-f]').forEach(b => b.onclick = () => { S.filter = b.dataset.f; render(); });
  const q = document.getElementById('q');
  if (q) q.oninput = () => { S.q = q.value; const pos = q.selectionStart; render(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(pos, pos); };
  $('[data-row]').forEach(r => r.onclick = () => { S.open = S.open === r.dataset.row ? '' : r.dataset.row;
    $('.item').forEach(x => x.classList.toggle('open', x.querySelector('[data-row]').dataset.row === S.open)); });
  $('[data-renew]').forEach(b => b.onclick = (e) => { e.stopPropagation(); const [c, n, pl] = b.dataset.renew.split('|');
    const t = TERMS.find(x => x[0] === +n)[1];
    act('issue', `${c}|${n}|${pl}|`, `Выдать новый ключ на ${t}? Прежний ключ перестанет действовать.`, `k-${c}-${n}${pl ? '-' + pl : ''}`); });
  $('[data-cancel]').forEach(b => b.onclick = (e) => { e.stopPropagation();
    act('cancel', b.dataset.cancel, `Отменить ключ «${b.dataset.name}»? Программа на этом компьютере перестанет работать.`, `x-${b.dataset.cancel}`); });
  $('[data-unlink]').forEach(b => b.onclick = () => { const [c, k] = b.dataset.unlink.split('-');
    act('unlink', b.dataset.unlink, `Отвязать компьютер ${fmtCode(k)} от этого клиента?`, `u-${c}-${k}`); });
  // выдать ключ
  $('[data-plan]').forEach(b => b.onclick = () => { S.plan = b.dataset.plan; $('[data-plan]').forEach(x => x.classList.toggle('on', x === b)); });
  $('[data-m]').forEach(b => b.onclick = () => { S.months = +b.dataset.m; $('[data-m]').forEach(x => x.classList.toggle('on', x === b)); });
  const code = document.getElementById('code');
  if (code) {
    const nm = document.getElementById('nm'), btn = document.getElementById('issue'), note = document.getElementById('codeNote');
    const items = group(D.r);
    const check = () => {
      const raw = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
      code.value = raw.match(/.{1,4}/g)?.join('-') || '';
      const ok = /^[A-Z2-7]{16}$/.test(raw), known = items.find(i => i.code === raw), fm = ok && firmOfCode(raw);
      if (known && !nm.value) nm.value = known.name || '';
      if (known && known.pl && !check.planSet) { S.plan = known.pl; $('[data-plan]').forEach(x => x.classList.toggle('on', x.dataset.plan === S.plan)); check.planSet = 1; }
      note.innerHTML = !raw ? 'Код показывается в окне активации программы.' : !ok ? 'Нужно 16 знаков: буквы A–Z и цифры 2–7.'
        : fm ? `⚠️ Это компьютер фирмы «${esc(fm.n)}» — обычно ключ ему выдаёт фирма.`
        : known ? `Уже есть: <b>${esc(known.name || '—')}</b>, ${known.cancelled ? 'ключ отменён' : 'ключ до ' + ru(parseISO(known.until))}.` : 'Новый компьютер.';
      btn.disabled = !(ok && nm.value.trim());
      return raw;
    };
    code.oninput = check; nm.oninput = check;
    btn.onclick = () => { const raw = check(); if (btn.disabled) return;
      act('issue', `${raw}|${S.months}|${S.plan}|${nm.value.trim()}`, `Выдать ключ «${PLANS[S.plan]}» на ${TERMS.find(x => x[0] === S.months)[1]} для «${nm.value.trim()}»?`,
        `k-${raw}-${S.months}-${S.plan}`); };
  }
  // настройки
  const cs = document.getElementById('cardSave');
  if (cs) cs.onclick = () => { const v = document.getElementById('card').value.trim(); if (!v) return toast('Впишите номер карты и имя');
    act('card', v, 'Сохранить новую карту для оплаты? Её увидят клиенты при оплате.'); };
  const co = document.getElementById('cardOff');
  if (co) co.onclick = () => act('card', 'off', 'Выключить оплату картой?');
}

document.getElementById('refresh').onclick = () => refresh();
readHash().catch(() => null).then(d => { D = d; render(); refresh(true); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });

// На телефоне разделы листаются свайпом влево/вправо (как в кабинете)
(function swipe() {
  const narrow = matchMedia('(max-width: 760px)'), app = document.getElementById('app');
  let x0 = 0, y0 = 0, mode = '';
  document.addEventListener('touchstart', (e) => {
    mode = !narrow.matches || e.touches.length > 1 || e.target.closest('input, pre, .chips, [data-noswipe]') ? 'no' : '';
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (mode) return;
    const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) mode = Math.abs(dx) > 1.5 * Math.abs(dy) ? 'h' : 'no';
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (mode !== 'h') return;
    const dx = e.changedTouches[0].clientX - x0, ids = PAGES.map(p => p[0]), i = ids.indexOf(PAGE);
    if (Math.abs(dx) < 70) return;
    const j = dx < 0 ? i + 1 : i - 1;
    if (j < 0 || j >= ids.length) return;
    go(ids[j]);
    app.classList.remove('swipe-in-l', 'swipe-in-r'); void app.offsetWidth; app.classList.add(dx < 0 ? 'swipe-in-l' : 'swipe-in-r');
    document.querySelector('.nav-i.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    try { tg.HapticFeedback.selectionChanged(); } catch (err) { /* */ }
  });
})();
