// Чиста логіка гри: без мережі й DOM. Стан гри (g) один на всіх,
// а документ гравця (docs[id]) змінює лише сам гравець.
export const MIN = 2, MAX = 10;

export const newer = (a, b) => !b || a.rev > b.rev || (a.rev === b.rev && String(a.by || '') > String(b.by || ''));
const step = (g, by, patch) => ({ ...g, ...patch, rev: g.rev + 1, by });

export const createGame = (host) => ({
  rev: 1, by: host, host, phase: 'lobby', mode: 'truth', gn: 0,
  kicked: [], base: {}, players: [], order: [], cards: {}, results: {}, turn: 0,
});

export const waiting = (g, docs) => Object.values(docs)
  .filter((d) => d.name && !d.left && !g.kicked.includes(d.id))
  .sort((a, b) => a.joined - b.joined || (a.id < b.id ? -1 : 1));
export const roster = (g, docs) => waiting(g, docs).slice(0, MAX);

const gone = (docs, id) => !!docs[id]?.left;
export const isReady = (g, docs, id) => docs[id]?.card?.gn === g.gn;
export const voteOf = (g, docs, id) => {
  const v = docs[id]?.votes;
  return v && v.gn === g.gn ? v.m[g.order[g.turn]] : undefined;
};
export const author = (g) => g.order[g.turn];
export const voters = (g, docs) => g.players.filter((p) => p.id !== author(g) && !gone(docs, p.id));
export const writers = (g, docs) => g.players.filter((p) => !gone(docs, p.id));
export const isLie = (g, id, i) => (g.mode === 'lie') === (g.cards[id].odd === i);

export function start(g, docs, by, keepScores) {
  const list = roster(g, docs);
  if (list.length < MIN) return null;
  return step(g, by, {
    phase: 'write', gn: g.gn + 1, base: keepScores ? scores(g) : {},
    players: list.map(({ id, name, av }) => ({ id, name, av })),
    order: [], cards: {}, results: {}, turn: 0,
  });
}

// Однаковий порядок на всіх пристроях, навіть якщо двоє зроблять крок одночасно.
function hash(s) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

export function beginPlay(g, docs, by) {
  const ready = writers(g, docs).filter((p) => isReady(g, docs, p.id));
  if (ready.length < MIN) return null;
  const cards = {};
  for (const p of ready) cards[p.id] = { st: docs[p.id].card.st, odd: docs[p.id].card.odd };
  const order = ready.map((p) => p.id).sort((a, b) => hash(a + g.gn) - hash(b + g.gn) || (a < b ? -1 : 1));
  return step(g, by, { phase: 'vote', players: ready, cards, order, turn: 0 });
}

export function reveal(g, docs, by) {
  const votes = {};
  for (const p of voters(g, docs)) {
    const v = voteOf(g, docs, p.id);
    if (v !== undefined) votes[p.id] = v;
  }
  return step(g, by, { phase: 'reveal', results: { ...g.results, [author(g)]: votes } });
}

export const nextTurn = (g, by) => g.turn + 1 < g.order.length
  ? step(g, by, { phase: 'vote', turn: g.turn + 1 })
  : step(g, by, { phase: 'end' });

export const toLobby = (g, by) => step(g, by, {
  phase: 'lobby', base: {}, players: [], order: [], cards: {}, results: {}, turn: 0,
});
export const setMode = (g, by, mode) => step(g, by, { mode });
export const kick = (g, by, id) => step(g, by, {
  kicked: [...g.kicked, id], players: g.players.filter((p) => p.id !== id),
});

// Крок, який відбувається сам, коли всі зробили своє.
export function autoStep(g, docs, by) {
  if (g.phase === 'write') {
    const w = writers(g, docs);
    return w.length >= MIN && w.every((p) => isReady(g, docs, p.id)) ? beginPlay(g, docs, by) : null;
  }
  if (g.phase === 'vote') {
    const v = voters(g, docs);
    return v.length && v.every((p) => voteOf(g, docs, p.id) !== undefined) ? reveal(g, docs, by) : null;
  }
  return null;
}

// Вгадав: +1. За кожного, хто помилився: +1 автору.
export function turnPoints(g, id) {
  const pts = {};
  for (const [v, i] of Object.entries(g.results[id] || {})) {
    const who = i === g.cards[id].odd ? v : id;
    pts[who] = (pts[who] || 0) + 1;
  }
  return pts;
}
export function scores(g) {
  const s = { ...g.base };
  for (const id of Object.keys(g.results))
    for (const [p, n] of Object.entries(turnPoints(g, id))) s[p] = (s[p] || 0) + n;
  return s;
}
