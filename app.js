/* Game flow: deal, turns, drawing, passing, scoring, match, save. */
(function () {
  'use strict';

  const TARGET = 100;
  const SAVE_KEY = 'domino.state.v1';

  const el = {};
  ['scoreYou', 'scoreOpp', 'roundLbl', 'meterYou', 'meterOpp', 'boneCount', 'boneyard',
    'oppRack', 'board', 'table', 'hand', 'btnDraw', 'btnSound', 'btnRestart', 'overlay',
    'sheet', 'status', 'statusText', 'endPick', 'pickL', 'pickR', 'hint', 'actions'
  ].forEach(function (id) { el[id] = document.getElementById(id); });

  const S = {
    v: 1,
    scores: [0, 0],
    round: 1,
    hands: [[], []],
    boneyard: [],
    chain: [],
    turn: 0,
    phase: 'play',
    voids: [{}, {}],
    startInfo: null,
    selected: null,
    passes: 0,
    sound: true,
    ended: null
  };

  let timers = [];
  let busy = false;
  let aiSeed = 12345;

  function later(fn, ms) {
    const id = setTimeout(function () {
      timers = timers.filter(function (t) { return t !== id; });
      fn();
    }, ms);
    timers.push(id);
    return id;
  }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }

  /* ---------- sound ---------- */
  let actx = null;
  function tone(freq, dur, type, vol, slide) {
    if (!S.sound) return;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = type || 'triangle';
      o.frequency.setValueAtTime(freq, actx.currentTime);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), actx.currentTime + dur);
      g.gain.setValueAtTime(0.0001, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(vol || 0.09, actx.currentTime + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
      o.connect(g); g.connect(actx.destination);
      o.start(); o.stop(actx.currentTime + dur + 0.02);
    } catch (e) { /* silent */ }
  }
  const snd = {
    tap: function () { tone(520, 0.05, 'sine', 0.05); },
    place: function () { tone(230, 0.09, 'triangle', 0.1, -90); tone(120, 0.07, 'sine', 0.06); },
    draw: function () { tone(300, 0.07, 'sine', 0.05, 60); },
    bad: function () { tone(150, 0.12, 'sawtooth', 0.045, -40); },
    win: function () { tone(523, 0.1, 'sine', 0.09); later(function () { tone(659, 0.12, 'sine', 0.09); }, 110); later(function () { tone(784, 0.18, 'sine', 0.09); }, 230); },
    lose: function () { tone(392, 0.14, 'sine', 0.08); later(function () { tone(294, 0.22, 'sine', 0.08); }, 140); }
  };

  /* ---------- persistence ---------- */
  function save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: S.v, scores: S.scores, round: S.round, hands: S.hands, boneyard: S.boneyard,
        chain: S.chain, turn: S.turn, phase: S.phase, voids: S.voids,
        startInfo: S.startInfo, passes: S.passes, sound: S.sound, ended: S.ended
      }));
    } catch (e) { /* private mode */ }
  }
  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const d = JSON.parse(raw);
      if (!d || d.v !== 1 || !Array.isArray(d.hands) || d.hands.length !== 2) return false;
      S.scores = d.scores || [0, 0];
      S.round = d.round || 1;
      S.hands = d.hands;
      S.boneyard = d.boneyard || [];
      S.chain = d.chain || [];
      S.turn = d.turn || 0;
      S.phase = d.phase || 'play';
      S.voids = d.voids || [{}, {}];
      S.startInfo = d.startInfo || null;
      S.passes = d.passes || 0;
      S.sound = d.sound !== false;
      S.ended = d.ended || null;
      return true;
    } catch (e) { return false; }
  }

  /* ---------- round / match ---------- */
  function newMatch(seed) {
    clearTimers();
    busy = false;
    S.scores = [0, 0];
    S.round = 1;
    S.ended = null;
    startRound(seed);
  }

  function startRound(seed) {
    const rand = seed != null ? Rules.rng(seed) : Math.random;
    const d = Rules.deal(rand);
    S.hands = [d.hands[0], d.hands[1]];
    S.boneyard = d.boneyard;
    S.chain = [];
    S.voids = [{}, {}];
    S.passes = 0;
    S.phase = 'play';
    S.selected = null;
    S.ended = null;
    S.startInfo = Rules.starter(S.hands);
    S.turn = S.startInfo.p;
    sortHand(0);
    sortHand(1);
    UI.closeSheet();
    save();
    render();
    if (S.turn === 1) aiTurn(900);
    else promptHuman();
  }

  function sortHand(p) {
    S.hands[p].sort(function (x, y) {
      const px = Rules.pips(x), py = Rules.pips(y);
      if (py !== px) return py - px;
      return Math.max(y.a, y.b) - Math.max(x.a, x.b);
    });
  }

  function openEnds() { return Rules.openEnds(S.chain); }

  function movesFor(p) {
    let moves = Rules.legalMoves(S.hands[p], S.chain);
    if (!S.chain.length && S.startInfo && S.startInfo.reason === 'double' && S.startInfo.p === p) {
      const forced = moves.filter(function (m) { return m.tile.id === S.startInfo.tileId; });
      if (forced.length) moves = forced;
    }
    return moves;
  }

  function legalMap(p) {
    const map = {};
    movesFor(p).forEach(function (m) { (map[m.tile.id] = map[m.tile.id] || []).push(m.end); });
    return map;
  }

  /* ---------- play ---------- */
  function removeFromHand(p, id) {
    const i = S.hands[p].findIndex(function (t) { return t.id === id; });
    if (i < 0) return null;
    return S.hands[p].splice(i, 1)[0];
  }

  function doPlay(p, tile, end, flyFrom) {
    removeFromHand(p, tile.id);
    S.chain = Rules.placeTile(S.chain, tile, end);
    S.passes = 0;
    S.selected = null;
    hideEndPick();
    snd.place();
    render({ flyFrom: flyFrom });
    save();
    if (S.hands[p].length === 0) {
      endRound(p);
      return true;
    }
    return false;
  }

  /* ---------- human turn ---------- */
  function promptHuman() {
    if (S.phase !== 'play' || S.turn !== 0) return;
    const moves = movesFor(0);
    if (moves.length) {
      const forced = !S.chain.length && S.startInfo.reason === 'double';
      if (forced) {
        const t = S.hands[0].find(function (x) { return x.id === S.startInfo.tileId; });
        status('أنت بتبدأ بدبل ' + UI.ar(t.a) + '|' + UI.ar(t.b), 'turn-you');
      } else if (!S.chain.length) {
        status('أنت بتبدأ — نزّل أول طوبة', 'turn-you');
      } else {
        status('دورك — العب طوبة', 'turn-you');
      }
      el.btnDraw.hidden = true;
      el.boneyard.classList.remove('active');
      el.hint.textContent = '';
      return;
    }
    if (S.boneyard.length) {
      status('مفيش طوبة تمشي — اسحب من الباطن', 'warn');
      el.btnDraw.hidden = false;
      el.boneyard.classList.add('active');
      el.hint.textContent = 'اسحب لحد ما تلاقي طوبة تعدي بيها';
      return;
    }
    /* nothing to play, boneyard empty: pass */
    status('مفيش طوبة خالص — بنعدّي', 'wait');
    el.btnDraw.hidden = true;
    el.boneyard.classList.remove('active');
    el.hint.textContent = '';
    later(function () { pass(0); }, 950);
  }

  function onTileTap(tile, node) {
    if (busy || S.phase !== 'play' || S.turn !== 0) return;
    const ends = legalMap(0)[tile.id];
    if (!ends || !ends.length) {
      snd.bad();
      node.style.animation = 'none';
      void node.offsetWidth;
      node.style.animation = 'shake .3s ease';
      status('الطوبة دي مش على الأطراف', 'warn');
      later(promptHuman, 1200);
      return;
    }
    snd.tap();
    if (S.selected === tile.id) { S.selected = null; render(); return; }
    S.selected = tile.id;
    if (ends.length > 1) {
      render();
      showEndPick(ends, tile);
      return;
    }
    render();
    playFromHand(tile, ends[0], node);
  }

  function playFromHand(tile, end, node) {
    const boardRect = el.board.getBoundingClientRect();
    let fly = null;
    if (node) {
      const r = node.getBoundingClientRect();
      fly = {
        x: (r.left + r.width / 2) - boardRect.left,
        y: (r.top + r.height / 2) - boardRect.top
      };
    }
    busy = true;
    later(function () {
      busy = false;
      const done = doPlay(0, tile, end, fly);
      if (!done) {
        S.turn = 1;
        save();
        render();
        aiTurn(760);
      }
    }, 90);
  }

  function showEndPick(ends, tile) {
    el.endPick.hidden = false;
    const endsNow = openEnds();
    el.pickL.querySelector('span:last-child').textContent = 'الشمال ' + endsNow.l;
    el.pickR.querySelector('span:first-child').textContent = endsNow.r + ' اليمين';
    el.pickL.onclick = function () { hideEndPick(); playFromHand(tile, 'l', null); };
    el.pickR.onclick = function () { hideEndPick(); playFromHand(tile, 'r', null); };
  }
  function hideEndPick() { el.endPick.hidden = true; }

  /* ---------- draw / pass ---------- */
  function draw(p, cb) {
    if (!S.boneyard.length) { if (cb) cb(); return null; }
    const t = S.boneyard.pop();
    S.hands[p].push(t);
    snd.draw();
    render();
    save();
    if (cb) cb(t);
    return t;
  }

  function pass(p) {
    if (S.phase !== 'play') return;
    const ends = openEnds();
    if (ends) { S.voids[p][ends.l] = 1; S.voids[p][ends.r] = 1; }
    S.passes++;
    S.selected = null;
    hideEndPick();
    save();
    if (S.passes >= 2) { endRound(null); return; }
    S.turn = 1 - p;
    render();
    if (S.turn === 1) aiTurn(700);
    else promptHuman();
  }

  /* ---------- opponent ---------- */
  function aiTurn(delay) {
    if (S.phase !== 'play' || S.turn !== 1) return;
    busy = true;
    status(S.chain.length ? 'Instinct بيفكر…' : 'Instinct بيبدأ الجولة…', 'turn-ai');
    el.hint.textContent = '';
    later(function () {
      busy = false;
      stepAi();
    }, delay || 800);
  }

  function stepAi() {
    if (S.phase !== 'play' || S.turn !== 1) return;
    const moves = movesFor(1);
    if (!moves.length) {
      if (S.boneyard.length) {
        status('Instinct بيسحب من الباطن…', 'turn-ai');
        draw(1);
        later(stepAi, 520);
        return;
      }
      status('Instinct معندوش — عدّى', 'wait');
      later(function () { pass(1); }, 620);
      return;
    }
    const mv = Ai.chooseMove({
      hand: S.hands[1], chain: S.chain, boneyard: S.boneyard.length,
      oppCount: S.hands[0].length, voids: S.voids[1],
      rand: Rules.rng(aiSeed = (aiSeed * 1103515245 + 12345) % 2147483647),
      forced: (!S.chain.length && S.startInfo.reason === 'double') ? S.startInfo.tileId : null
    });
    if (!mv) { pass(1); return; }
    status('Instinct بيلعب…', 'turn-ai');
    later(function () {
      const done = doPlay(1, mv.tile, mv.end, null);
      if (!done) {
        S.turn = 0;
        save();
        render();
        promptHuman();
      }
    }, 420);
  }

  /* ---------- round & match end ---------- */
  function endRound(outPlayer) {
    clearTimers();
    busy = false;
    S.phase = 'roundEnd';
    const sc = Rules.scoreRound(S.hands, outPlayer);
    S.ended = { winner: sc.winner, points: sc.points, tie: sc.tie, reason: sc.reason, out: outPlayer };
    if (!sc.tie) S.scores[sc.winner] += sc.points;
    const matchOver = S.scores[0] >= TARGET || S.scores[1] >= TARGET;
    save();
    render();
    if (!sc.tie && sc.winner === 0) snd.win();
    else if (!sc.tie) snd.lose();
    later(function () { showResult(sc, matchOver); }, 620);
  }

  function showResult(sc, matchOver) {
    const loser = sc.tie ? null : 1 - sc.winner;
    let html = '';
    if (matchOver) {
      const youWon = S.scores[0] >= TARGET;
      html += '<div class="crown">' + (youWon ? '🏆' : '🎯') + '</div>';
      html += '<h2>' + (youWon ? 'كسبت الماتش' : 'Instinct كسب الماتش') + '</h2>';
      html += '<div class="sub">' + (youWon ? 'لعب حلو — النتيجة النهائية' : 'قربت — النتيجة النهائية') + '</div>';
      html += '<div class="big">' + UI.ar(S.scores[0]) + ' — ' + UI.ar(S.scores[1]) + '</div>';
      html += '<div class="label">أنت — Instinct</div>';
      html += '<button class="btn primary" id="btnNext" type="button">ماتش جديد</button>';
    } else {
      if (sc.tie) {
        html += '<div class="crown">🤝</div><h2>الجولة اتقفلت</h2>';
        html += '<div class="sub">الطوب اتساوى — مفيش نقاط</div>';
      } else if (sc.winner === 0) {
        html += '<div class="crown">🏆</div><h2>كسبت الجولة</h2>';
        html += '<div class="sub">' + (sc.reason === 'out' ? 'نزّلت كل طوبك' : 'Instinct اتقفل ومعاه طوب أكتر') + '</div>';
        html += '<div class="big">+' + UI.ar(sc.points) + '</div>';
      } else {
        html += '<div class="crown">🎯</div><h2>Instinct كسب الجولة</h2>';
        html += '<div class="sub">' + (sc.reason === 'out' ? 'نزّل كل طوبه' : 'اتقفلت ومعاك طوب أكتر') + '</div>';
        html += '<div class="big">-' + UI.ar(sc.points) + '</div>';
      }
      if (loser != null && S.hands[loser].length) {
        html += '<div class="label">الطوب اللي فاضل لـ ' + (loser === 0 ? 'يك' : 'Instinct') + '</div>';
        html += '<div class="tiles-row" id="resTiles"></div>';
      }
      html += '<div class="score-line">أنت ' + UI.ar(S.scores[0]) + ' — ' + UI.ar(S.scores[1]) + ' Instinct</div>';
      html += '<button class="btn primary" id="btnNext" type="button">الجولة اللي بعدها</button>';
    }
    UI.openSheet(html);
    const row = document.getElementById('resTiles');
    if (row && loser != null) {
      S.hands[loser].slice().sort(function (x, y) { return Rules.pips(y) - Rules.pips(x); }).forEach(function (t) {
        row.appendChild(UI.tile(t, { w: 34, h: 68, vertical: true }));
      });
    }
    document.getElementById('btnNext').onclick = function () {
      UI.closeSheet();
      if (matchOver) { newMatch(); return; }
      S.round++;
      startRound();
    };
  }

  /* ---------- render ---------- */
  function status(text, kind) { UI.setStatus(el.status, el.statusText, text, kind); }

  function render(opts) {
    opts = opts || {};
    document.querySelector('.table-frame').classList.toggle('your-turn', S.phase === 'play' && S.turn === 0);
    el.scoreYou.textContent = UI.ar(S.scores[0]);
    el.scoreOpp.textContent = UI.ar(S.scores[1]);
    el.meterYou.style.width = Math.min(100, S.scores[0]) + '%';
    el.meterOpp.style.width = Math.min(100, S.scores[1]) + '%';
    el.roundLbl.textContent = 'جولة ' + UI.ar(S.round);
    el.boneCount.textContent = UI.ar(S.boneyard.length);
    UI.renderOppRack(el.oppRack, S.hands[1].length);
    UI.renderBoard(el.board, S.chain, {
      flyFrom: opts.flyFrom ? { x: opts.flyFrom.x, y: opts.flyFrom.y } : null,
      highlightLast: true
    });
    UI.renderEnds(el.table, openEnds());
    const lm = S.phase === 'play' && S.turn === 0 ? legalMap(0) : {};
    UI.renderHand(el.hand, S.hands[0], { legal: lm, selected: S.selected, onTap: onTileTap, dim: S.phase === 'play' && S.turn === 0 });
    if (S.phase === 'play' && S.turn === 0 && Object.keys(lm).length) {
      el.btnDraw.hidden = true;
      el.boneyard.classList.remove('active');
    }
  }

  /* ---------- events ---------- */
  el.btnDraw.addEventListener('click', function () {
    if (busy || S.phase !== 'play' || S.turn !== 0) return;
    if (!S.boneyard.length) return;
    draw(0);
    later(promptHuman, 60);
  });
  el.boneyard.addEventListener('click', function () {
    if (el.btnDraw.hidden) return;
    el.btnDraw.click();
  });

  el.btnSound.addEventListener('click', function () {
    S.sound = !S.sound;
    save();
    updateSoundBtn();
    if (S.sound) snd.tap();
  });
  function updateSoundBtn() {
    el.btnSound.classList.toggle('muted', !S.sound);
    const wave = document.getElementById('sndWave');
    const mute = document.getElementById('sndMute');
    if (wave) wave.style.display = S.sound ? '' : 'none';
    if (mute) mute.style.display = S.sound ? 'none' : '';
  }

  el.btnRestart.addEventListener('click', function () {
    UI.openSheet(
      '<h2>نبدأ من الأول؟</h2>' +
      '<div class="sub">النتيجة هتتصفّر والجولة هتتوزّع من جديد</div>' +
      '<button class="btn primary" id="btnYes" type="button">أيوة، من الأول</button>' +
      '<button class="btn ghost" id="btnNo" type="button">لا، كمّل</button>'
    );
    document.getElementById('btnYes').onclick = function () { newMatch(); };
    document.getElementById('btnNo').onclick = function () { UI.closeSheet(); };
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { hideEndPick(); S.selected = null; render(); }
  });

  window.addEventListener('resize', function () { render(); });

  /* ---------- boot ---------- */
  const qs = new URLSearchParams(location.search);
  const demo = parseInt(qs.get('demo') || '0', 10);

  if (demo > 0) {
    runDemo(demo, parseInt(qs.get('seed') || '777', 10));
  } else if (load()) {
    updateSoundBtn();
    render();
    if (S.phase === 'play' && S.turn === 1) aiTurn(900);
    else if (S.phase === 'play') promptHuman();
    else if (S.ended) {
      const sc = { winner: S.ended.winner, points: S.ended.points, tie: S.ended.tie, reason: S.ended.reason };
      showResult(sc, S.scores[0] >= TARGET || S.scores[1] >= TARGET);
    }
  } else {
    updateSoundBtn();
    newMatch();
  }

  /* plays N plies with the engine on both sides, for testing and screenshots */
  function runDemo(plies, seed) {
    updateSoundBtn();
    S.sound = false;
    const rand = Rules.rng(seed);
    S.scores = [0, 0];
    S.round = 1;
    const d = Rules.deal(rand);
    S.hands = [d.hands[0], d.hands[1]];
    S.boneyard = d.boneyard;
    S.chain = [];
    S.voids = [{}, {}];
    S.startInfo = Rules.starter(S.hands);
    S.turn = S.startInfo.p;
    S.phase = 'play';
    let done = 0, guard = 0;
    while (S.chain.length < plies && guard++ < 400) {
      if (S.hands[0].length <= 4 || S.hands[1].length <= 4) break;
      const p = S.turn;
      const moves = movesFor(p);
      if (!moves.length) {
        if (S.boneyard.length) { S.hands[p].push(S.boneyard.pop()); continue; }
        const ends = openEnds();
        if (ends) { S.voids[p][ends.l] = 1; S.voids[p][ends.r] = 1; }
        S.turn = 1 - p;
        continue;
      }
      const mv = Ai.chooseMove({
        hand: S.hands[p], chain: S.chain, boneyard: S.boneyard.length,
        oppCount: S.hands[1 - p].length, voids: S.voids[p], rand: rand,
        forced: (!S.chain.length && S.startInfo.reason === 'double') ? S.startInfo.tileId : null
      });
      if (!mv) break;
      removeFromHand(p, mv.tile.id);
      S.chain = Rules.placeTile(S.chain, mv.tile, mv.end);
      done++;
      if (!S.hands[p].length) break;
      S.turn = 1 - p;
    }
    S.turn = 0;
    S.phase = 'play';
    if (qs.get('noanim')) document.documentElement.classList.add('noanim');
    save();
    render();
    promptHuman();
  }

  /* offline after the first load (service workers need http/https) */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }

  /* test hook */
  window.__domino = { S: S, Rules: Rules, Ai: Ai, render: render, newMatch: newMatch };
})();
