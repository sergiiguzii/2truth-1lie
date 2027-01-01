import * as G from './game.js?v=4';
import { connect } from './net.js?v=4';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('t2l1:' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('t2l1:' + k, JSON.stringify(v)); } catch { /* приватний режим */ } },
};
const AV = [...'🦊🐻🐸🐼🐙🦉🐯🐰🦁🐨🐷🐵🦄🐲🦖🦝🐺🐢🦩🐳'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const TOPICS = ['найдивніша їжа, яку доводилося пробувати', 'робота, про яку ніхто тут не знає', 'зустріч із відомою людиною',
  'шкільна історія', 'травма з безглуздої причини', 'подорож, що пішла не за планом', 'таємний талант', 'страх, у якому незручно зізнатися',
  'найдорожча дурна покупка', 'дитяча мрія', 'випадок із твариною', 'рекорд або перемога', 'найгірше побачення', 'звичка, про яку знають лише вдома',
  'пригода в транспорті', 'щось, чого ніколи в житті не було'];
const ONLINE_MS = 30000;

const code = decodeURIComponent(location.hash.slice(1)).replace(/[^a-z0-9]/gi, '');
const slot = code + (new URLSearchParams(location.search).get('as') || '');
const room = location.origin + location.pathname + '#' + code;
addEventListener('hashchange', () => location.reload());

let net = null, up = 0, g = null, me = null, found = true;
const docs = {}, seen = {};
let graceFrom = Date.now();
let av = store.get('av') || pick(AV);
let draft = { st: ['', '', ''], odd: null }, draftGn = 0, topic = '';

// ---------- синхронізація ----------
const isMe = (id) => me && me.id === id;
const online = (id) => isMe(id) || Date.now() - Math.max(seen[id] || 0, graceFrom) < ONLINE_MS;
const inGame = () => me && !me.left && (g.phase === 'lobby' ? G.roster(g, docs) : g.players).some((p) => p.id === me.id);

function leader() {
  const list = g.phase === 'lobby' ? G.roster(g, docs) : g.players;
  const ok = (id) => online(id) && !docs[id]?.left && list.some((p) => p.id === id);
  return ok(g.host) ? g.host : list.find((p) => ok(p.id))?.id;
}
const iLead = () => me && leader() === me.id;

function takeGame(x) {
  if (!x || typeof x.rev !== 'number' || !G.newer(x, g)) return false;
  const prev = g;
  g = x; found = true;
  store.set('g:' + slot, g);
  if (prev && (prev.phase !== g.phase || prev.turn !== g.turn)) {
    scrollTo(0, 0);
    if (g.phase !== 'lobby') navigator.vibrate?.(40);
  }
  return true;
}
function commit(x) {
  if (!x) return;
  if (takeGame(x)) net.send('g', g, true);
  update();
}
function saveMe(patch) {
  me = { ...me, ...patch, rev: (me.rev || 0) + 1 };
  docs[me.id] = me;
  store.set('me:' + slot, me);
  net?.send('p/' + me.id, me, true);
  update();
}
function onMessage(t, x) {
  if (t === 'g') {
    if (takeGame(x)) update();
  } else if (t.startsWith('p/')) {
    if (t.slice(2) !== x.id || isMe(x.id)) return;
    if (G.newer(x, docs[x.id])) { docs[x.id] = x; seen[x.id] ||= 0; update(); }
  } else if (t === 's') {
    if (isMe(x.id)) return;
    if (x.id) { const was = online(x.id); seen[x.id] = Date.now(); if (!was) update(); }
    // Хтось відстав: надсилаємо свіжіше. Відстали ми: просимо повторити.
    if (x.hello || (g && x.gr < g.rev)) repeat();
    if (x.gr > (g?.rev || 0) || (x.id && x.pr > (docs[x.id]?.rev || 0))) ask();
  }
}
let repeatT = 0;
function repeat() {
  if (repeatT) return;
  repeatT = setTimeout(() => {
    repeatT = 0;
    if (me) net.send('p/' + me.id, me, true);
    if (g) net.send('g', g, true);
  }, 100 + Math.random() * 500);
}
let asked = 0;
const ping = (hello) => net?.send('s', { id: me && !me.left ? me.id : null, pr: me?.rev || 0, gr: g?.rev || 0, hello });
function ask() { if (Date.now() - asked > 1500) { asked = Date.now(); ping(true); } }

async function enter() {
  net = await connect(code, {
    onMessage,
    onStatus(n, joined) {
      up = n;
      if (joined) { graceFrom = Date.now(); asked = 0; repeat(); ask(); }
      update();
    },
  });
  setInterval(() => { ping(false); update(); }, 7000);
  setTimeout(() => { if (!g) { found = false; update(); } }, 15000);
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    graceFrom = Date.now();
    net.revive(Date.now() - hiddenAt > 20000);
    asked = 0; ask(); wake(); update();
  });
  wake();
}
function wake() { navigator.wakeLock?.request('screen').catch(() => {}); }

// Коли всі готові, крок робить ведучий, а якщо він не на зв'язку, то хтось інший.
let autoT = 0;
function auto() {
  if (autoT || !net || !up || !inGame() || !G.autoStep(g, docs, me.id)) return;
  const i = g.players.findIndex((p) => p.id === me.id);
  const fresh = Date.now() - graceFrom < 2500 ? 2500 : 0;
  autoT = setTimeout(() => { autoT = 0; commit(G.autoStep(g, docs, me.id)); update(); },
    fresh + (iLead() ? 350 : 2500 + i * 400));
}

// ---------- вигляд ----------
const points = (n) => {
  const a = n % 10, b = n % 100;
  return n + (a === 1 && b !== 11 ? ' бал' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? ' бали' : ' балів');
};
const person = (id) => g.players.find((p) => p.id === id) || docs[id] || { name: 'Гравець', av: '🙂' };
const tag = (id) => { const p = person(id); return `${esc(p.av)} ${esc(p.name)}`; };
const names = (ids) => ids.map(tag).join(', ');
// У вузькій нижній панелі довгий список імен замінюємо числом.
const brief = (list) => (list.length > 3 ? `${list.length} ${list.length < 5 ? 'гравці' : 'гравців'}` : names(list.map((p) => p.id)));
const big = (id) => { const p = person(id); return `<span class="e">${esc(p.av)}</span> ${esc(p.name)}`; };
const oddWord = () => (g.mode === 'lie' ? 'брехня' : 'правда');
const modeName = (m) => (m === 'lie' ? '2 правди, 1 брехня' : '2 брехні, 1 правда');

function trace(hot, seed, h = 34) {
  let r = seed * 9301 + 7, d = `M0 ${h / 2}`;
  const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  for (let x = 7; x <= 500; x += 7) {
    const wild = hot && x > 130 && x < 390;
    const a = wild ? h * 0.5 : h * 0.09;
    d += ` L${x} ${(h / 2 + (x % 2 ? 1 : -1) * a * (0.35 + 0.65 * rnd())).toFixed(1)}`;
  }
  return `<svg class="trace" viewBox="0 0 500 ${h}" aria-hidden="true"><path pathLength="1" class="${hot ? 'hot' : ''}" d="${d}"/></svg>`;
}

const whoForm = (label) => `
  <form data-form="who" class="gap">
    <label class="field" for="name">Твоє ім'я</label>
    <div class="who">
      <button type="button" class="av" data-act="av" aria-label="Змінити аватар">${av}</button>
      <input type="text" id="name" maxlength="18" autocomplete="nickname" required value="${esc(store.get('name') || '')}">
    </div>
    <button class="btn gap">${label}</button>
  </form>`;

const people = (list, right, small) => `<ul class="people">${list.map((p) => `
  <li class="${isMe(p.id) ? 'me' : ''} ${online(p.id) ? '' : 'off'}"><span class="e">${esc(p.av)}</span>
  <span class="n">${esc(p.name)}${small?.(p) ? `<small>${small(p)}</small>` : ''}</span>${right?.(p) || ''}</li>`).join('')}</ul>`;

const ranking = () => {
  const s = G.scores(g);
  const list = [...g.players].sort((a, b) => (s[b.id] || 0) - (s[a.id] || 0));
  return { s, list, html: people(list, (p) => `<span class="r">${points(s[p.id] || 0)}</span>`) };
};

const views = {
  home: () => ({ main: `
    <h1>2 брехні, 1 правда</h1>
    <div class="gap">${trace(1, 3, 48)}${trace(1, 8, 48)}${trace(0, 5)}</div>
    ${whoForm('Створити гру')}
    <h2 class="gap">Як грати</h2>
    <ol class="rules"><li>Створи гру й кинь друзям посилання. Грає від 2 до 10 людей.</li>
    <li>Кожен пише про себе три твердження: два вигадані й одне правдиве.</li>
    <li>Усі по черзі вгадують, де правда.</li>
    <li>Вгадуєш: +1 бал. Обманюєш когось: +1 бал за кожного.</li></ol>` }),

  load: () => ({ main: `<h2 class="gap">Шукаємо гру</h2>${trace(1, 4, 64)}<p class="gap soft">${up ? 'Чекаємо на відповідь від гравців.' : 'Підключаємось.'}</p>` }),

  lost: () => ({ main: `<h2 class="gap">${up ? 'Цієї гри вже немає' : 'Немає зв\'язку'}</h2>
    <p>${up ? 'Попроси нове посилання або створи свою гру. Якщо гру щойно створили, попроси ведучого відкрити її на екрані.' : 'Перевір інтернет. Підключимось самі, щойно він з\'явиться.'}</p>`,
  bar: '<button class="btn" data-act="home">Створити свою гру</button>' }),

  join: () => {
    const list = G.waiting(g, docs);
    return { main: `<h1 style="font-size:clamp(64px,20vw,110px)">${modeName(g.mode)}</h1>
      <p class="gap">${list.length ? `Уже тут: ${names(list.map((p) => p.id))}` : 'Тут поки нікого.'}</p>
      ${list.length >= G.MAX ? '<p class="note gap">Місць немає: уже 10 гравців. Можеш зайти й почекати, раптом хтось вийде.</p>' : ''}
      ${whoForm('Приєднатися')}` };
  },

  out: () => ({ main: `<h2 class="gap">${me.left ? 'Ти поза грою' : 'Ведучий прибрав тебе з гри'}</h2>`,
    bar: (me.left ? '<button class="btn" data-act="back">Повернутися в гру</button>' : '') + '<button class="btn alt" data-act="home">Створити свою гру</button>' }),

  lobby: () => {
    const list = G.roster(g, docs), lead = iLead();
    const seg = (m) => `<button data-act="mode" data-v="${m}" aria-pressed="${g.mode === m}">${modeName(m)}</button>`;
    return { main: `<h2>Клич друзів</h2>
      <div class="share">${qr()}<div><button class="btn" data-act="share">Надіслати посилання</button>
      <button class="btn alt" data-act="copy">Скопіювати</button></div></div>
      ${inGame() ? '' : '<p class="note">Місць немає: уже 10 гравців. Якщо хтось вийде, ти потрапиш у гру.</p>'}
      <p class="field">У грі ${list.length} з ${G.MAX}</p>
      ${people(list, (p) => lead && !isMe(p.id) ? `<button class="x" data-act="kick" data-v="${p.id}" aria-label="Прибрати: ${esc(p.name)}">✕</button>` : '',
    (p) => [p.id === leader() && 'ведучий', !online(p.id) && 'не на зв\'язку'].filter(Boolean).join(', '))}
      ${lead ? `<fieldset class="gap"><legend>Що пише кожен</legend><div class="seg">${seg('truth')}${seg('lie')}</div></fieldset>`
    : `<p class="gap">Кожен пише: ${modeName(g.mode)}.</p>`}`,
    bar: lead ? `<button class="btn" data-act="start" ${list.length < G.MIN ? 'disabled' : ''}>${list.length < G.MIN ? 'Чекаємо ще хоча б одного' : 'Почати гру'}</button>`
      : `<p>Чекаємо, поки ${tag(leader() || g.host)} почне гру.</p>` };
  },

  write: () => {
    const w = G.writers(g, docs), left = w.filter((p) => !G.isReady(g, docs, p.id));
    const ready = G.isReady(g, docs, me?.id), lead = iLead();
    const force = lead && w.length - left.length >= G.MIN && left.length
      ? '<button class="btn alt" data-act="force">Грати без тих, хто не встиг</button>' : '';
    const status = left.length ? `<p>Ще пишуть: ${brief(left)}</p>` : '<p>Усі готові.</p>';
    if (!inGame() || ready) return {
      key: 'wait', main: `${spect()}<h2>${inGame() ? 'Твої твердження готові' : 'Гравці пишуть'}</h2>
      ${people(w, (p) => `<span class="r">${G.isReady(g, docs, p.id) ? 'готово' : 'пише'}</span>`)}`,
      bar: (ready ? '<button class="btn alt" data-act="edit">Змінити мої твердження</button>' : status) + force,
    };
    return { key: 'form' + g.gn, main: `<h2>${modeName(g.mode)}</h2>
      <p>Напиши про себе три твердження і познач, де ${oddWord()}.</p>
      <form id="cards">${[0, 1, 2].map((i) => `<div class="st">
        <label class="field" for="s${i}">Твердження ${i + 1}</label>
        <textarea id="s${i}" data-i="${i}" maxlength="140" rows="2">${esc(draft.st[i])}</textarea>
        <label class="odd"><input type="radio" name="odd" value="${i}" ${draft.odd === i ? 'checked' : ''}>Це ${oddWord()}</label></div>`).join('')}</form>
      <button class="link" data-act="topic">Підкинути тему</button> <span id="topic" class="soft">${esc(topic)}</span>`,
    bar: `<button class="btn" data-act="ready">Готово</button>${status}${force}` };
  },

  vote: () => {
    const a = G.author(g), c = g.cards[a], vs = G.voters(g, docs);
    const left = vs.filter((p) => G.voteOf(g, docs, p.id) === undefined);
    const mine = me && G.voteOf(g, docs, me.id), can = inGame() && a !== me.id;
    const body = c.st.map((s, i) => can
      ? `<button class="opt" data-act="vote" data-v="${i}" aria-pressed="${mine === i}">${esc(s)}</button>`
      : `<div class="opt">${esc(s)}</div>`).join('');
    return { main: `${spect()}<h2>${isMe(a) ? 'Тримай обличчя' : big(a)}</h2>
      <p>${isMe(a) ? 'Друзі читають твої твердження. Не видай себе.' : can ? `Де ${oddWord()}? Вибір можна змінити, поки голосують інші.` : 'Триває голосування.'}</p>
      <div class="opts">${body}</div>`,
    bar: `<p>${left.length ? `Ще думають: ${brief(left)}` : 'Усі проголосували.'}</p>`
      + (iLead() && left.length && left.length < vs.length ? '<button class="btn alt" data-act="reveal">Відкрити, не чекаючи</button>' : '') };
  },

  reveal: () => {
    const a = G.author(g), c = g.cards[a], res = g.results[a], pts = G.turnPoints(g, a);
    const body = c.st.map((s, i) => {
      const lie = G.isLie(g, a, i), who = Object.keys(res).filter((v) => res[v] === i);
      return `<div class="opt ${lie ? 'lie' : ''}">${esc(s)}${trace(lie, i + g.turn * 3 + 2, lie ? 56 : 34)}
        <div class="v"><b>${lie ? 'Брехня' : 'Правда'}</b><span>${names(who)}</span></div></div>`;
    }).join('');
    const got = Object.entries(pts).map(([id, n]) => `${tag(id)} +${n}`).join(', ');
    const last = g.turn + 1 >= g.order.length;
    return { main: `${spect()}<h2>${big(a)}</h2><div class="opts">${body}</div>
      <p class="gap late"><b>${got || 'Цього разу без балів'}</b></p>
      <div class="gap late">${ranking().html}</div>`,
    bar: iLead() ? `<button class="btn" data-act="next">${last ? 'Показати підсумок' : `Далі: ${tag(g.order[g.turn + 1])}`}</button>`
      : `<p>Далі натискає ${tag(leader() || g.host)}.</p>` };
  },

  end: () => {
    const { s, list } = ranking(), top = s[list[0]?.id] || 0;
    const win = list.filter((p) => (s[p.id] || 0) === top);
    const fooled = (id) => Object.entries(g.results[id] || {}).filter(([, i]) => i !== g.cards[id]?.odd).length;
    return { main: `${spect()}<h2>${top ? win.length > 3 ? 'Нічия на вершині' : (win.length > 1 ? 'Нічия: ' : 'Перемога: ') + win.map((p) => big(p.id)).join(', ') : 'Ніхто нічого не набрав'}</h2>
      ${trace(1, 6, 64)}<div class="gap">${people(list, (p) => `<span class="r">${points(s[p.id] || 0)}</span>`,
    (p) => `обдурено: ${fooled(p.id)}`)}</div>`,
    bar: iLead() ? '<button class="btn" data-act="again">Ще раунд, бали лишаються</button><button class="btn alt" data-act="lobby">Почати з нуля</button>'
      : `<p>Чекаємо, чи ${tag(leader() || g.host)} почне ще раунд.</p>` };
  },
};
const spect = () => (inGame() ? '' : '<p class="note">Гра вже йде. Дивись, а в наступному раунді граєш і ти.</p>');

let qrHtml = '';
function qr() {
  if (!qrHtml) {
    const q = qrcode(0, 'M'); q.addData(room); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    qrHtml = `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="QR-код із посиланням на гру"><path fill="#12304d" d="${d}"/></svg>`;
  }
  return qrHtml;
}

function current() {
  if (!code) return 'home';
  if (!g) return found ? 'load' : 'lost';
  if (!me) return 'join';
  if (me.left || g.kicked.includes(me.id)) return 'out';
  return g.phase;
}
const last = {};
const put = (sel, html, key = html) => { if (last[sel] !== key) { last[sel] = key; $(sel).innerHTML = html; } };
function update() {
  if (g && g.phase === 'write' && draftGn !== g.gn) {
    draftGn = g.gn; topic = '';
    const d = store.get('draft:' + slot);
    draft = d?.gn === g.gn ? d : { st: ['', '', ''], odd: null };
  }
  const name = current(), v = views[name]();
  const playing = ['lobby', 'write', 'vote', 'reveal', 'end'].includes(name);
  put('#top', playing ? `<span>${['vote', 'reveal'].includes(name) ? `Гравець ${g.turn + 1} з ${g.order.length}` : modeName(g.mode)}</span>
    ${up ? '<button class="link" data-act="leave">Вийти</button>' : '<span class="dot">Відновлюємо зв\'язок</span>'}` : '');
  put('#main', v.main, v.key || (name === 'join' && document.activeElement?.id === 'name' ? last['#main'] : v.main));
  put('#bar', v.bar || '');
  if (g && me) auto();
}

// ---------- дії ----------
let toastT;
function toast(s) {
  $('#toast').textContent = s; $('#toast').classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => $('#toast').classList.remove('on'), 2200);
}
async function copy() {
  try { await navigator.clipboard.writeText(room); toast('Посилання скопійовано'); } catch { prompt('Скопіюй посилання', room); }
}
const lead = (f) => () => { if (iLead()) commit(f()); };
const acts = {
  av() { av = pick(AV.filter((x) => x !== av)); store.set('av', av); $('.av').textContent = av; },
  async share() {
    if (!navigator.share) return copy();
    try { await navigator.share({ title: '2 брехні, 1 правда', text: 'Заходь у гру', url: room }); } catch (e) { if (e.name !== 'AbortError') copy(); }
  },
  copy,
  home() { location.href = location.pathname + location.search; },
  leave() { if (confirm('Вийти з гри? Повернутися можна за тим самим посиланням.')) saveMe({ left: true }); },
  back() { saveMe({ left: false }); },
  start: lead(() => G.start(g, docs, me.id, false)),
  again: lead(() => G.start(g, docs, me.id, true)),
  lobby: lead(() => G.toLobby(g, me.id)),
  next: lead(() => (g.phase === 'reveal' ? G.nextTurn(g, me.id) : null)),
  reveal: lead(() => (g.phase === 'vote' ? G.reveal(g, docs, me.id) : null)),
  force: lead(() => (g.phase === 'write' ? G.beginPlay(g, docs, me.id) : null)),
  mode(v) { lead(() => G.setMode(g, me.id, v))(); },
  kick(v) { if (confirm(`Прибрати гравця ${person(v).name}?`)) lead(() => G.kick(g, me.id, v))(); },
  topic() { topic = pick(TOPICS.filter((t) => t !== topic)); $('#topic').textContent = topic; },
  edit() { saveMe({ card: null }); },
  ready() {
    const st = draft.st.map((s) => s.trim());
    const empty = st.findIndex((s) => !s);
    if (empty >= 0) { toast('Напиши всі три твердження'); return $('#s' + empty).focus(); }
    if (draft.odd === null) return toast(`Познач, де ${oddWord()}`);
    saveMe({ card: { gn: g.gn, st, odd: draft.odd } });
    scrollTo(0, 0);
  },
  vote(v) {
    if (g.phase !== 'vote') return;
    const m = me.votes?.gn === g.gn ? me.votes.m : {};
    saveMe({ votes: { gn: g.gn, m: { ...m, [G.author(g)]: +v } } });
  },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) acts[b.dataset.act](b.dataset.v);
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'name') return store.set('name', t.value);
  if (t.dataset.i) draft.st[+t.dataset.i] = t.value.replace(/\n/g, ' ');
  else if (t.name === 'odd') draft.odd = +t.value;
  else return;
  store.set('draft:' + slot, { ...draft, gn: g.gn });
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.dataset.form !== 'who') return;
  const name = $('#name').value.trim();
  if (!name) return toast("Впиши ім'я");
  store.set('name', name); store.set('av', av);
  const id = crypto.randomUUID().slice(0, 13);
  const doc = { id, name, av, joined: Date.now(), rev: 0 };
  if (code) { me = doc; document.activeElement?.blur(); saveMe({}); ping(false); return; }
  // Нова гра: зберігаємо стан і переходимо за посиланням кімнати.
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const c = [...crypto.getRandomValues(new Uint8Array(14))].map((b) => abc[b % 32]).join('');
  const s = c + (new URLSearchParams(location.search).get('as') || '');
  store.set('me:' + s, { ...doc, rev: 1 }); store.set('g:' + s, G.createGame(id));
  location.hash = c;
});

if (code) {
  me = store.get('me:' + slot); g = store.get('g:' + slot);
  if (me) docs[me.id] = me;
  enter();
}
update();
