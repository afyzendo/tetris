(() => {
  'use strict';

  // ---------- Constants ----------
  const COLS = 10;
  const ROWS = 20;
  const LOCK_DELAY = 500;       // ms a grounded piece waits before locking
  const MAX_LOCK_RESETS = 15;   // moves/rotations that can postpone locking
  const CLEAR_TIME = 220;       // ms for the line-clear flash
  const BEST_KEY = 'blockfall.best';
  const LINE_POINTS = [0, 100, 300, 500, 800];

  const SHAPES = {
    I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
    J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
    L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
    O: [[1, 1], [1, 1]],
    S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
    T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
    Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
  };

  const COLORS = {
    I: '#2ec4b6',
    J: '#4361ee',
    L: '#ff9f1c',
    O: '#ffd23f',
    S: '#9ef01a',
    T: '#f15bb5',
    Z: '#ff5d73',
  };

  // Offsets tried in order when a rotation collides (simple wall/floor kicks)
  const KICKS = [[0, 0], [-1, 0], [1, 0], [0, -1], [-1, -1], [1, -1], [-2, 0], [2, 0]];

  // Auto-repeat for held keys / buttons
  const REPEAT = {
    left: { delay: 170, rate: 50 },
    right: { delay: 170, rate: 50 },
    soft: { delay: 60, rate: 40 },
  };

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const boardCanvas = $('board');
  const bctx = boardCanvas.getContext('2d');
  const nextCanvas = $('next');
  const nctx = nextCanvas.getContext('2d');
  const holdCanvas = $('hold');
  const hctx = holdCanvas.getContext('2d');
  const wrap = $('boardWrap');
  const overlay = $('overlay');
  const hud = { score: $('score'), best: $('best'), level: $('level'), lines: $('lines') };
  // Same query the CSS uses to hide the touch buttons
  const keyboardMode = window.matchMedia('(hover: hover) and (pointer: fine)');

  // ---------- State ----------
  let board = emptyBoard();
  let bag = [];
  let cur = null;
  let nextType = null;
  let holdType = null;
  let canHold = true;
  let score = 0, lines = 0, level = 1;
  let best = loadBest();
  let newBest = false;
  let state = 'menu'; // menu | playing | paused | over
  let dropAcc = 0, lockTimer = 0, lockResets = 0, lowestY = 0;
  let clearing = null;
  let cell = 24;

  // ---------- Storage ----------
  function loadBest() {
    try { return parseInt(localStorage.getItem(BEST_KEY), 10) || 0; } catch { return 0; }
  }
  function saveBest() {
    try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* storage unavailable */ }
  }

  // ---------- Board helpers ----------
  function emptyBoard() {
    return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  }

  function takeFromBag() {
    if (!bag.length) {
      bag = Object.keys(SHAPES);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
    }
    return bag.pop();
  }

  function collides(m, px, py) {
    for (let r = 0; r < m.length; r++) {
      for (let c = 0; c < m[r].length; c++) {
        if (!m[r][c]) continue;
        const x = px + c, y = py + r;
        if (x < 0 || x >= COLS || y >= ROWS) return true;
        if (y >= 0 && board[y][x]) return true;
      }
    }
    return false;
  }

  function rotateMatrix(m, dir) {
    const n = m.length;
    return m.map((row, r) => row.map((_, c) => (dir > 0 ? m[n - 1 - c][r] : m[c][n - 1 - r])));
  }

  function eachCell(m, fn) {
    for (let r = 0; r < m.length; r++)
      for (let c = 0; c < m[r].length; c++)
        if (m[r][c]) fn(c, r);
  }

  // ---------- Piece lifecycle ----------
  function spawn(type) {
    const m = SHAPES[type].map((r) => r.slice());
    cur = { type, m, x: Math.floor((COLS - m[0].length) / 2), y: type === 'I' ? -1 : 0 };
    dropAcc = 0;
    lockTimer = 0;
    lockResets = 0;
    lowestY = cur.y;
    if (collides(cur.m, cur.x, cur.y)) gameOver();
  }

  function spawnNext() {
    spawn(nextType);
    nextType = takeFromBag();
    drawPreviews();
  }

  function afterMove() {
    // Moving a grounded piece postpones locking, a limited number of times
    if (lockTimer > 0 && lockResets < MAX_LOCK_RESETS) {
      lockTimer = 0;
      lockResets++;
    }
  }

  function shift(dx) {
    if (collides(cur.m, cur.x + dx, cur.y)) return false;
    cur.x += dx;
    afterMove();
    return true;
  }

  function rotate(dir) {
    const m = rotateMatrix(cur.m, dir);
    for (const [dx, dy] of KICKS) {
      if (!collides(m, cur.x + dx, cur.y + dy)) {
        cur.m = m;
        cur.x += dx;
        cur.y += dy;
        afterMove();
        return true;
      }
    }
    return false;
  }

  function stepDown() {
    if (collides(cur.m, cur.x, cur.y + 1)) return false;
    cur.y++;
    if (cur.y > lowestY) { lowestY = cur.y; lockResets = 0; }
    return true;
  }

  function softDrop() {
    if (stepDown()) { score += 1; dropAcc = 0; updateHud(); }
  }

  function hardDrop() {
    let n = 0;
    while (stepDown()) n++;
    score += n * 2;
    lockPiece();
  }

  function doHold() {
    if (!canHold) return;
    const t = cur.type;
    if (holdType) spawn(holdType); else spawnNext();
    holdType = t;
    canHold = false;
    drawPreviews();
  }

  function lockPiece() {
    let overTop = false;
    eachCell(cur.m, (c, r) => {
      const y = cur.y + r;
      if (y < 0) overTop = true; else board[y][cur.x + c] = cur.type;
    });
    cur = null;
    canHold = true;
    if (overTop) { gameOver(); return; }

    const full = [];
    for (let y = 0; y < ROWS; y++) if (board[y].every(Boolean)) full.push(y);

    if (full.length) {
      score += LINE_POINTS[full.length] * level;
      lines += full.length;
      level = Math.floor(lines / 10) + 1;
      clearing = { rows: full, t: 0 };
    } else {
      spawnNext();
    }
    updateHud();
  }

  function finishClear() {
    for (const y of clearing.rows) {
      board.splice(y, 1);
      board.unshift(Array(COLS).fill(null));
    }
    clearing = null;
    spawnNext();
  }

  function gravity() {
    return Math.max(40, 1000 * Math.pow(0.82, level - 1));
  }

  // ---------- Game flow ----------
  function newGame() {
    board = emptyBoard();
    bag = [];
    holdType = null;
    canHold = true;
    score = 0; lines = 0; level = 1;
    newBest = false;
    clearing = null;
    held.clear();
    nextType = takeFromBag();
    state = 'playing';
    spawnNext();
    updateHud();
    showOverlay();
  }

  function gameOver() {
    state = 'over';
    held.clear();
    updateHud();
    showOverlay();
  }

  function setPaused(paused) {
    if (paused && state === 'playing') state = 'paused';
    else if (!paused && state === 'paused') state = 'playing';
    else return;
    held.clear();
    showOverlay();
  }

  function update(dt) {
    if (state !== 'playing') return;
    if (clearing) {
      clearing.t += dt;
      if (clearing.t >= CLEAR_TIME) finishClear();
      return;
    }
    if (!cur) return;

    if (collides(cur.m, cur.x, cur.y + 1)) {
      lockTimer += dt;
      if (lockTimer >= LOCK_DELAY) lockPiece();
    } else {
      lockTimer = 0;
      dropAcc += dt;
      const g = gravity();
      while (dropAcc >= g) {
        dropAcc -= g;
        if (!stepDown()) break;
      }
    }
  }

  // ---------- Input ----------
  function act(a) {
    if (a === 'pause') { setPaused(state === 'playing'); return; }
    if (state !== 'playing' || !cur) return;
    switch (a) {
      case 'left': shift(-1); break;
      case 'right': shift(1); break;
      case 'rotate': rotate(1); break;
      case 'rotateCCW': rotate(-1); break;
      case 'soft': softDrop(); break;
      case 'drop': hardDrop(); break;
      case 'hold': doHold(); break;
    }
  }

  const held = new Map(); // id -> { action, t, next }

  function press(id, action) {
    if (held.has(id)) return;
    act(action);
    const rep = REPEAT[action];
    if (rep) held.set(id, { action, t: 0, next: rep.delay });
  }

  function release(id) { held.delete(id); }

  function processRepeats(dt) {
    for (const h of held.values()) {
      h.t += dt;
      while (h.t >= h.next) {
        act(h.action);
        h.next += REPEAT[h.action].rate;
      }
    }
  }

  // Keyboard
  const KEYS = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'soft',
    ArrowUp: 'rotate', KeyX: 'rotate', KeyZ: 'rotateCCW',
    Space: 'drop', KeyC: 'hold', ShiftLeft: 'hold', ShiftRight: 'hold',
    KeyP: 'pause', Escape: 'pause',
  };

  document.addEventListener('keydown', (e) => {
    if (state !== 'playing' && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      if (state === 'paused') setPaused(false); else newGame();
      return;
    }
    const action = KEYS[e.code];
    if (!action) return;
    e.preventDefault();
    if (!e.repeat) press('k:' + e.code, action);
  });
  document.addEventListener('keyup', (e) => release('k:' + e.code));
  window.addEventListener('blur', () => held.clear());

  // On-screen buttons
  document.querySelectorAll('[data-action]').forEach((btn) => {
    const action = btn.dataset.action;
    const id = 'b:' + action;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      btn.classList.add('down');
      press(id, action);
    });
    const up = () => { btn.classList.remove('down'); release(id); };
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
  });

  $('holdPanel').addEventListener('pointerdown', (e) => { e.preventDefault(); act('hold'); });

  // Gestures on the board: tap = rotate, drag = move/soft drop,
  // quick flick down = hard drop, flick up = hold
  let gesture = null;

  boardCanvas.addEventListener('pointerdown', (e) => {
    if (state !== 'playing') return;
    e.preventDefault();
    try { boardCanvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    gesture = {
      id: e.pointerId, x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY,
      ax: 0, ay: 0, t0: performance.now(), axis: null, moved: false,
    };
  });

  boardCanvas.addEventListener('pointermove', (e) => {
    const g = gesture;
    if (!g || e.pointerId !== g.id || state !== 'playing') return;
    const dx = e.clientX - g.lx, dy = e.clientY - g.ly;
    g.lx = e.clientX; g.ly = e.clientY;

    if (!g.axis) {
      const tx = e.clientX - g.x0, ty = e.clientY - g.y0;
      if (Math.hypot(tx, ty) < 12) return;
      g.axis = Math.abs(tx) > Math.abs(ty) ? 'h' : 'v';
      g.ax = tx; g.ay = ty;
    } else if (g.axis === 'h') {
      g.ax += dx;
    } else {
      g.ay += dy;
    }

    const step = cell * 0.85;
    if (g.axis === 'h') {
      while (g.ax >= step) { act('right'); g.ax -= step; g.moved = true; }
      while (g.ax <= -step) { act('left'); g.ax += step; g.moved = true; }
    } else {
      while (g.ay >= step) { act('soft'); g.ay -= step; g.moved = true; }
      if (g.ay < 0) g.ay = Math.max(g.ay, -step);
    }
  });

  function endGesture(e) {
    const g = gesture;
    if (!g || e.pointerId !== g.id) return;
    gesture = null;
    if (e.type === 'pointercancel') return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    const dt = performance.now() - g.t0;
    if (!g.axis && dt < 350) act('rotate');
    else if (g.axis === 'v' && dt < 300 && dy > cell * 1.5) act('drop');
    else if (g.axis === 'v' && dy < -cell * 1.5 && Math.abs(dy) > Math.abs(dx)) act('hold');
  }
  boardCanvas.addEventListener('pointerup', endGesture);
  boardCanvas.addEventListener('pointercancel', endGesture);

  // Block iOS pinch zoom, double-tap zoom & scrolling.
  // Cancelling touchstart on the board and buttons stops Safari's own gestures
  // there; pointer events (used for gameplay) still fire.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  const noTouchDefault = (e) => { if (e.cancelable) e.preventDefault(); };
  for (const el of [boardCanvas, $('holdPanel'), ...document.querySelectorAll('[data-action]')]) {
    el.addEventListener('touchstart', noTouchDefault, { passive: false });
  }
  // Anywhere else: swallow the second tap of a quick double-tap (but keep
  // menu buttons working, they rely on click)
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTouchEnd < 350 && !e.target.closest('[data-cmd]') && e.cancelable) e.preventDefault();
    lastTouchEnd = now;
  }, { passive: false });

  // Auto-pause when the app goes to the background
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setPaused(true);
  });

  // ---------- Overlay ----------
  overlay.addEventListener('click', (e) => {
    const cmd = e.target.closest('[data-cmd]')?.dataset.cmd;
    if (cmd === 'play' || cmd === 'restart') newGame();
    else if (cmd === 'resume') setPaused(false);
  });

  const helpTouch = `
    <ul>
      <li><b>Tik</b> op het bord om te draaien</li>
      <li><b>Sleep</b> opzij om te schuiven, omlaag om sneller te vallen</li>
      <li><b>Veeg omlaag</b> om te laten vallen, <b>omhoog</b> om te bewaren</li>
      <li>Of gebruik de knoppen</li>
    </ul>`;
  const helpKeys = `
    <ul>
      <li><b>← →</b> schuiven &nbsp; <b>↓</b> sneller vallen</li>
      <li><b>↑ / X</b> draaien &nbsp; <b>Z</b> terugdraaien</li>
      <li><b>Spatie</b> laten vallen &nbsp; <b>C</b> bewaren &nbsp; <b>P</b> pauze</li>
    </ul>`;

  function showOverlay() {
    overlay.hidden = state === 'playing';
    if (state === 'menu') {
      overlay.innerHTML = `
        <div class="card">
          <h1>Famke's <span class="a">Blokjes</span></h1>
          ${keyboardMode.matches ? helpKeys : helpTouch}
          ${best ? `<p>Record: ${best}</p>` : ''}
          <button class="btn" data-cmd="play">Spelen</button>
        </div>`;
    } else if (state === 'paused') {
      overlay.innerHTML = `
        <div class="card">
          <h1>Pauze</h1>
          <button class="btn" data-cmd="resume">Verder</button>
          <button class="btn secondary" data-cmd="restart">Opnieuw beginnen</button>
        </div>`;
    } else if (state === 'over') {
      overlay.innerHTML = `
        <div class="card">
          <h1>Game over</h1>
          <p class="result">Score ${score}</p>
          <p class="${newBest ? 'newbest' : ''}">${newBest ? 'Nieuw record!' : `Record: ${best}`}</p>
          <button class="btn" data-cmd="play">Opnieuw spelen</button>
        </div>`;
    }
  }

  // ---------- HUD ----------
  function updateHud() {
    if (score > best) {
      best = score;
      newBest = true;
      saveBest(); // saved immediately so it survives the app being closed
    }
    hud.score.textContent = score;
    hud.best.textContent = best;
    hud.level.textContent = level;
    hud.lines.textContent = lines;
  }

  // ---------- Rendering ----------
  function pathRoundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }

  function drawBlock(ctx, x, y, s, color) {
    const p = Math.max(1, s * 0.06);
    pathRoundRect(ctx, x + p, y + p, s - 2 * p, s - 2 * p, s * 0.18);
    ctx.fillStyle = color;
    ctx.fill();
    pathRoundRect(ctx, x + p * 2.5, y + p * 2.5, s - p * 5, s * 0.2, s * 0.1);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fill();
  }

  function draw() {
    const W = cell * COLS, H = cell * ROWS;
    bctx.clearRect(0, 0, W, H);

    // grid
    bctx.strokeStyle = 'rgba(255,255,255,0.045)';
    bctx.lineWidth = 1;
    bctx.beginPath();
    for (let x = 1; x < COLS; x++) { bctx.moveTo(x * cell + 0.5, 0); bctx.lineTo(x * cell + 0.5, H); }
    for (let y = 1; y < ROWS; y++) { bctx.moveTo(0, y * cell + 0.5); bctx.lineTo(W, y * cell + 0.5); }
    bctx.stroke();

    // settled blocks
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++)
        if (board[y][x]) drawBlock(bctx, x * cell, y * cell, cell, COLORS[board[y][x]]);

    // line-clear flash
    if (clearing) {
      const a = 1 - clearing.t / CLEAR_TIME;
      bctx.fillStyle = `rgba(255,255,255,${0.9 * a})`;
      for (const y of clearing.rows) bctx.fillRect(0, y * cell, W, cell);
    }

    if (cur && state !== 'menu') {
      // ghost piece
      let gy = cur.y;
      while (!collides(cur.m, cur.x, gy + 1)) gy++;
      bctx.globalAlpha = 0.2;
      eachCell(cur.m, (c, r) => {
        if (gy + r >= 0) drawBlock(bctx, (cur.x + c) * cell, (gy + r) * cell, cell, COLORS[cur.type]);
      });
      bctx.globalAlpha = 1;
      // active piece
      eachCell(cur.m, (c, r) => {
        if (cur.y + r >= 0) drawBlock(bctx, (cur.x + c) * cell, (cur.y + r) * cell, cell, COLORS[cur.type]);
      });
    }
  }

  function drawPreview(ctx, canvas, type, dim) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    if (!type) return;
    const m = SHAPES[type];
    let minR = 9, maxR = -1, minC = 9, maxC = -1;
    eachCell(m, (c, r) => {
      minR = Math.min(minR, r); maxR = Math.max(maxR, r);
      minC = Math.min(minC, c); maxC = Math.max(maxC, c);
    });
    const rows = maxR - minR + 1, cols = maxC - minC + 1;
    const s = Math.min(w / 4.2, h / 2.3);
    const ox = (w - cols * s) / 2, oy = (h - rows * s) / 2;
    ctx.globalAlpha = dim ? 0.35 : 1;
    eachCell(m, (c, r) => drawBlock(ctx, ox + (c - minC) * s, oy + (r - minR) * s, s, COLORS[type]));
    ctx.globalAlpha = 1;
  }

  function drawPreviews() {
    drawPreview(nctx, nextCanvas, nextType, false);
    drawPreview(hctx, holdCanvas, holdType, !canHold);
  }

  function fitCanvas(canvas, ctx, w, h) {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function resize() {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    cell = Math.max(8, Math.floor(Math.min(w / COLS, h / ROWS)));
    boardCanvas.style.width = cell * COLS + 'px';
    boardCanvas.style.height = cell * ROWS + 'px';
    fitCanvas(boardCanvas, bctx, cell * COLS, cell * ROWS);
    fitCanvas(nextCanvas, nctx, nextCanvas.clientWidth, nextCanvas.clientHeight);
    fitCanvas(holdCanvas, hctx, holdCanvas.clientWidth, holdCanvas.clientHeight);
    drawPreviews();
    draw();
  }

  window.addEventListener('resize', resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(wrap);
  keyboardMode.addEventListener?.('change', () => { if (state === 'menu') showOverlay(); });
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));

  // ---------- Main loop ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(100, now - last);
    last = now;
    processRepeats(dt);
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  // ---------- Boot ----------
  updateHud();
  showOverlay();
  resize();
  requestAnimationFrame(frame);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const sw = navigator.serviceWorker;
    const hadController = !!sw.controller;
    // A new version took over: reload to show it, but never in the middle of a game
    sw.addEventListener('controllerchange', () => {
      if (hadController && state === 'menu') location.reload();
    });
    sw.register('sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        // Home-screen apps are resumed, not reloaded: check for updates then too
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) reg.update().catch(() => {});
        });
      })
      .catch(() => { /* offline support is optional */ });
  }
})();
