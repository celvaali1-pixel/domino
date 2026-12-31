/* Domino opponent: plays with intent, not at random.
   Reads the table the way a decent club player does:
   - counts the tiles still unseen for every number,
   - remembers which numbers the opponent has shown they cannot match,
   - keeps both ends live for itself and dead for the opponent,
   - dumps heavy tiles once the boneyard runs dry. */
(function (root, factory) {
  const api = factory(root.Rules || (typeof require === 'function' ? require('./rules.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Ai = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Rules) {
  'use strict';

  /* how many tiles of each number exist in a double-six set */
  const SUIT_TOTAL = {};
  for (let v = 0; v <= 6; v++) SUIT_TOTAL[v] = 7;

  function countSuits(tiles, acc) {
    for (let i = 0; i < tiles.length; i++) {
      acc[tiles[i].a] = (acc[tiles[i].a] || 0) + 1;
      if (tiles[i].b !== tiles[i].a) acc[tiles[i].b] = (acc[tiles[i].b] || 0) + 1;
    }
    return acc;
  }

  /* ctx: {hand, chain, boneyard (count), oppCount, voids (object of arrays), rand} */
  function chooseMove(ctx) {
    const hand = ctx.hand;
    const chain = ctx.chain;
    let moves = Rules.legalMoves(hand, chain);
    if (ctx.forced) {
      const only = moves.filter(function (m) { return m.tile.id === ctx.forced; });
      if (only.length) moves = only;
    }
    if (!moves.length) return null;
    if (moves.length === 1) return moves[0];

    const played = {};
    countSuits(chain || [], played);
    const mine = {};
    countSuits(hand, mine);
    const voids = ctx.voids || {};
    const oppCount = ctx.oppCount || 0;
    const bone = ctx.boneyard || 0;
    const unknownPool = Math.max(1, oppCount + bone);
    const rand = ctx.rand || Math.random;

    function oppLikely(v) {
      if (voids[v]) return 0;
      const unseen = Math.max(0, SUIT_TOTAL[v] - (played[v] || 0) - (mine[v] || 0));
      return unseen * (oppCount / unknownPool);
    }

    let best = null;
    for (let i = 0; i < moves.length; i++) {
      const mv = moves[i];
      const tile = mv.tile;
      let s = 0;

      /* going out now wins the round outright */
      if (hand.length === 1) s += 1000;

      /* heavy tiles are a liability, especially in a blocked game */
      const weight = Rules.pips(tile);
      s += weight * (bone === 0 ? 0.85 : bone <= 4 ? 0.4 : 0.12);

      /* a double is a flexible card early, dead weight late */
      if (Rules.isDouble(tile)) s += bone > 6 ? -2.5 : 1.5;

      const after = Rules.placeTile(chain, tile, mv.end);
      const ends = Rules.openEnds(after);

      if (ends) {
        const endsList = ends.l === ends.r ? [ends.l] : [ends.l, ends.r];
        let mobility = 0;
        for (let j = 0; j < hand.length; j++) {
          const t = hand[j];
          if (t.id === tile.id) continue;
          for (let k = 0; k < endsList.length; k++) {
            if (t.a === endsList[k] || t.b === endsList[k]) { mobility++; break; }
          }
        }
        s += mobility * 1.6;

        for (let k = 0; k < endsList.length; k++) {
          const v = endsList[k];
          s -= oppLikely(v) * 3.2;
          if (voids[v]) s += 4.5;          /* the opponent cannot answer this number */
          if ((mine[v] || 0) >= 2) s += 1.2; /* I still hold cards on it */
        }

        if (ends.l === ends.r && voids[ends.l]) s += 14;
        else if (voids[ends.l] && voids[ends.r]) s += 12;

        /* leave the opponent with as little room as possible */
        if (oppCount === 0) s += 0;
        if (bone === 0 && oppCount > 0) {
          const dead = endsList.filter(function (v) { return voids[v]; }).length;
          s += dead * 6;
        }
      }

      s += rand() * 1.2;

      if (!best || s > best.score) best = { tile: tile, end: mv.end, score: s };
    }
    return { tile: best.tile, end: best.end };
  }

  return { chooseMove: chooseMove, SUIT_TOTAL: SUIT_TOTAL };
});
