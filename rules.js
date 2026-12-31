/* Domino rules engine — double-six, Egyptian table rules.
   Pure logic, no DOM. Shared by the game and by the test harness. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Rules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX = 6;
  const HAND_SIZE = 7;

  function makeDeck() {
    const deck = [];
    for (let a = 0; a <= MAX; a++) {
      for (let b = a; b <= MAX; b++) deck.push({ a: a, b: b, id: a + '-' + b });
    }
    return deck;
  }

  function pips(t) { return t.a + t.b; }
  function isDouble(t) { return t.a === t.b; }

  /* deterministic rng so tests and demos are repeatable */
  function rng(seed) {
    let s = (seed >>> 0) || 0x9e3779b9;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  function shuffle(arr, rand) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function deal(rand) {
    const deck = shuffle(makeDeck(), rand || Math.random);
    return {
      hands: [deck.slice(0, HAND_SIZE), deck.slice(HAND_SIZE, HAND_SIZE * 2)],
      boneyard: deck.slice(HAND_SIZE * 2)
    };
  }

  function openEnds(chain) {
    if (!chain || !chain.length) return null;
    return { l: chain[0].a, r: chain[chain.length - 1].b };
  }

  function legalMoves(hand, chain) {
    if (!chain || !chain.length) return hand.map(function (t) { return { tile: t, end: 'first' }; });
    const ends = openEnds(chain);
    const out = [];
    for (let i = 0; i < hand.length; i++) {
      const t = hand[i];
      if (t.a === ends.l || t.b === ends.l) out.push({ tile: t, end: 'l' });
      if (t.a === ends.r || t.b === ends.r) out.push({ tile: t, end: 'r' });
    }
    return out;
  }

  function canPlay(hand, chain) { return legalMoves(hand, chain).length > 0; }

  /* chain entries are {a,b}: a faces the left end, b faces the right end.
     A tile is turned so the half that matches the open end faces the chain. */
  function placeTile(chain, tile, end) {
    if (!chain || !chain.length) return [{ a: tile.a, b: tile.b, id: tile.id }];
    const ends = openEnds(chain);
    if (end === 'l') {
      const open = ends.l;
      const entry = tile.b === open ? { a: tile.a, b: tile.b, id: tile.id }
                                    : { a: tile.b, b: tile.a, id: tile.id };
      return [entry].concat(chain);
    }
    const open = ends.r;
    const entry = tile.a === open ? { a: tile.a, b: tile.b, id: tile.id }
                                  : { a: tile.b, b: tile.a, id: tile.id };
    return chain.concat([entry]);
  }

  /* who opens the round: holder of the highest double, else the highest tile */
  function starter(hands) {
    let best = null;
    for (let p = 0; p < hands.length; p++) {
      for (let i = 0; i < hands[p].length; i++) {
        const t = hands[p][i];
        if (!isDouble(t)) continue;
        if (!best || t.a > best.tile.a) best = { p: p, tile: t };
      }
    }
    if (best) return { p: best.p, tileId: best.tile.id, reason: 'double' };

    let hi = null;
    for (let p = 0; p < hands.length; p++) {
      for (let i = 0; i < hands[p].length; i++) {
        const t = hands[p][i];
        const key = [pips(t), Math.max(t.a, t.b)];
        if (!hi || key[0] > hi.key[0] || (key[0] === hi.key[0] && key[1] > hi.key[1])) {
          hi = { p: p, tile: t, key: key };
        }
      }
    }
    return { p: hi.p, tileId: hi.tile.id, reason: 'high' };
  }

  function handPips(hand) {
    let n = 0;
    for (let i = 0; i < hand.length; i++) n += pips(hand[i]);
    return n;
  }

  /* outcome of a finished round: {winner, points, tie} */
  function scoreRound(hands, outPlayer) {
    if (outPlayer === 0 || outPlayer === 1) {
      return { winner: outPlayer, loser: 1 - outPlayer, points: handPips(hands[1 - outPlayer]), tie: false, reason: 'out' };
    }
    const a = handPips(hands[0]);
    const b = handPips(hands[1]);
    if (a === b) return { winner: null, loser: null, points: 0, tie: true, reason: 'blocked' };
    const winner = a < b ? 0 : 1;
    return { winner: winner, loser: 1 - winner, points: Math.max(a, b), tie: false, reason: 'blocked' };
  }

  return {
    MAX: MAX,
    HAND_SIZE: HAND_SIZE,
    makeDeck: makeDeck,
    pips: pips,
    isDouble: isDouble,
    rng: rng,
    shuffle: shuffle,
    deal: deal,
    openEnds: openEnds,
    legalMoves: legalMoves,
    canPlay: canPlay,
    placeTile: placeTile,
    starter: starter,
    handPips: handPips,
    scoreRound: scoreRound
  };
});
