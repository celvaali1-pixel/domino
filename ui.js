/* Rendering: tiles, board layout, hand, status, sheets. */
(function (root) {
  'use strict';

  const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  function ar(n) { return String(n).replace(/[0-9]/g, function (d) { return AR[+d]; }); }

  /* pip positions as [row, col] in a 3x3 grid, per half */
  const PIPS = {
    0: [],
    1: [[2, 2]],
    2: [[1, 1], [3, 3]],
    3: [[1, 1], [2, 2], [3, 3]],
    4: [[1, 1], [1, 3], [3, 1], [3, 3]],
    5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]],
    6: [[1, 1], [2, 1], [3, 1], [1, 3], [2, 3], [3, 3]]
  };

  function half(value) {
    const h = document.createElement('div');
    h.className = 'half';
    const list = PIPS[value] || [];
    for (let i = 0; i < list.length; i++) {
      const p = document.createElement('i');
      p.className = 'pip';
      p.style.gridArea = list[i][0] + ' / ' + list[i][1];
      h.appendChild(p);
    }
    return h;
  }

  /* a real domino: ivory face, dark divider with a brass spinner, two halves */
  function tile(t, opts) {
    opts = opts || {};
    const el = document.createElement('div');
    el.className = 'dtile ' + (opts.vertical ? 'v' : 'h') + (opts.cls ? ' ' + opts.cls : '');
    el.dataset.id = t.id;
    const a = opts.flip ? t.b : t.a;
    const b = opts.flip ? t.a : t.b;
    el.appendChild(half(a));
    const d = document.createElement('div');
    d.className = 'divider';
    el.appendChild(d);
    el.appendChild(half(b));
    if (opts.vertical) {
      el.style.setProperty('--w', opts.w ? opts.w + 'px' : '');
      el.style.setProperty('--h', opts.h ? opts.h + 'px' : '');
      if (opts.w) el.style.setProperty('--pip', Math.max(3.4, opts.w * 0.155) + 'px');
    }
    return el;
  }

  function back() {
    const b = document.createElement('i');
    b.className = 'back';
    return b;
  }

  /* ---- board layout: grows both ways, wraps into rows when the width runs out ----
     tile size is chosen per position: the biggest tile that still fits the box */
  const GAP = 5, ROW_GAP = 9, MAX_TW = 74, MIN_TW = 38;

  function metrics(n, boxW, boxH) {
    let best = null;
    for (let perRow = 3; perRow <= 6; perRow++) {
      const tw = Math.floor((boxW - (perRow - 1) * GAP) / perRow);
      if (tw < MIN_TW) continue;
      const th = Math.round(tw * 0.5);
      const rows = Math.ceil(Math.max(1, n) / perRow);
      const h = rows * th + (rows - 1) * ROW_GAP;
      if (h > boxH) continue;
      if (!best || tw > best.tw) best = { perRow: perRow, tw: tw, th: th };
    }
    if (!best) {
      const perRow = Math.max(2, Math.min(6, Math.floor((boxW + GAP) / (MIN_TW + GAP))));
      const tw = Math.floor((boxW - (perRow - 1) * GAP) / perRow);
      best = { perRow: perRow, tw: tw, th: Math.round(tw * 0.5) };
    }
    best.tw = Math.min(best.tw, MAX_TW);
    best.th = Math.round(best.tw * 0.5);
    return best;
  }

  function layout(chain, boxW, boxH) {
    const m = metrics(chain.length, boxW, boxH);
    const perRow = m.perRow, TW = m.tw, TH = m.th;
    const rows = Math.ceil(chain.length / perRow) || 1;
    const usedH = rows * TH + (rows - 1) * ROW_GAP;
    const top = Math.max(0, Math.round((boxH - usedH) / 2));
    const out = [];
    for (let i = 0; i < chain.length; i++) {
      const r = Math.floor(i / perRow);
      const j = i - r * perRow;
      const count = Math.min(perRow, chain.length - r * perRow);
      const rowW = count * TW + (count - 1) * GAP;
      const startX = Math.round((boxW - rowW) / 2);
      const x = r % 2 === 0
        ? startX + j * (TW + GAP)
        : startX + (count - 1 - j) * (TW + GAP);
      out.push({ x: x, y: top + r * (TH + ROW_GAP), entry: chain[i], idx: i });
    }
    return { items: out, perRow: perRow, rows: rows, top: top, tw: TW, th: TH };
  }

  function renderBoard(boardEl, chain, opts) {
    opts = opts || {};
    const boxW = boardEl.clientWidth;
    const boxH = boardEl.clientHeight;
    const prev = new Map();
    Array.prototype.forEach.call(boardEl.querySelectorAll('.dtile'), function (el) {
      prev.set(el.dataset.id, { left: el.style.left, top: el.style.top });
    });
    boardEl.innerHTML = '';
    if (!chain.length) return;
    const L = layout(chain, boxW, boxH);
    const lastIdx = chain.length - 1;
    for (let i = 0; i < L.items.length; i++) {
      const it = L.items[i];
      const el = tile(it.entry);
      el.style.width = L.tw + 'px';
      el.style.height = L.th + 'px';
      el.style.setProperty('--pip', Math.max(3.6, L.th * 0.19) + 'px');
      el.style.left = it.x + 'px';
      el.style.top = it.y + 'px';
      if (i === lastIdx && opts.animateLast !== false) el.classList.add('last', 'placed');
      else if (opts.highlightLast && i === lastIdx) el.classList.add('last');
      boardEl.appendChild(el);
    }
    if (opts.flyFrom) {
      const el = boardEl.lastElementChild;
      if (el) {
        const dx = Math.round(opts.flyFrom.x - (boxW / 2));
        const dy = Math.round(opts.flyFrom.y - (boxH / 2));
        el.style.setProperty('--dx', dx + 'px');
        el.style.setProperty('--dy', dy + 'px');
        el.style.setProperty('--dr', (opts.flyFrom.rot || 0) + 'deg');
      }
    }
  }

  /* ---- hand ---- */
  function renderHand(handEl, hand, opts) {
    opts = opts || {};
    const avail = handEl.clientWidth - 6;
    const n = Math.max(1, hand.length);
    const gap = n > 8 ? 3 : 5;
    let w = Math.floor((avail - gap * (n - 1)) / n);
    w = Math.max(26, Math.min(48, w));
    const h = Math.round(w * 2);
    handEl.style.gap = gap + 'px';
    handEl.style.height = (h + 8) + 'px';
    handEl.innerHTML = '';
    const legal = opts.legal || {};
    for (let i = 0; i < hand.length; i++) {
      const t = hand[i];
      const isLegal = !!legal[t.id];
      const cls = (opts.dim ? (isLegal ? 'legal' : 'dud') : '') + (opts.selected === t.id ? ' sel' : '');
      const el = tile(t, { vertical: true, w: w, h: h, cls: cls });
      el.style.animationDelay = Math.min(i * 22, 160) + 'ms';
      if (opts.onTap) el.addEventListener('click', function () { opts.onTap(t, el); });
      handEl.appendChild(el);
    }
  }

  function renderOppRack(el, count) {
    el.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const b = back();
      b.style.animationDelay = (i * 24) + 'ms';
      el.appendChild(b);
    }
  }

  function setStatus(pill, textEl, text, kind) {
    pill.className = 'pill ' + (kind || '');
    textEl.textContent = text;
  }

  const overlay = () => document.getElementById('overlay');
  const sheet = () => document.getElementById('sheet');

  function openSheet(html) {
    sheet().innerHTML = html;
    overlay().hidden = false;
  }
  function closeSheet() {
    overlay().hidden = true;
    sheet().innerHTML = '';
  }

  /* open-end readout */
  function renderEnds(host, ends) {
    let el = host.querySelector('.ends');
    if (!ends) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.className = 'ends';
      host.appendChild(el);
    }
    el.innerHTML = '<span class="e"><b>◀</b>' + ar(ends.l) + '</span><span class="e"><b>' + ar(ends.r) + '</b>▶</span>';
  }

  root.UI = {
    ar: ar, tile: tile, back: back, layout: layout,
    renderBoard: renderBoard, renderHand: renderHand, renderOppRack: renderOppRack,
    setStatus: setStatus, openSheet: openSheet, closeSheet: closeSheet, renderEnds: renderEnds
  };
})(window);
