/* Zenith — app.js (v1.1) */
(function () {
  'use strict';
  const Z = window.ZCore;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'zenith.v1', SNAPKEY = 'zenith.snaps';
  const VERSION = '1.1.0';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const todayKey = () => Z.key(new Date());
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ================= 保存データ ================= */
  function blank() {
    return { schema: Z.SCHEMA, tasks: [], goals: {}, settings: { sound: true, fx: reduce ? 0 : 2, zoom: 0.8, mode: 'sheet', theme: 'auto' }, started: null, anchor: null, lastBackup: 0 };
  }
  function fillState(st) {
    const b = blank(), out = Object.assign(b, st);
    out.settings = Object.assign(blank().settings, st.settings || {});
    out.goals = st.goals || {};
    return out;
  }
  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY));
      if (raw) return fillState(Z.migrate(raw).state);
    } catch (e) { /* 初回 */ }
    return blank();
  }
  let S = load();
  function save() { try { S.schema = Z.SCHEMA; localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 保存不可でも動作継続 */ } }
  let saveT = 0;
  function saveSoon() { clearTimeout(saveT); saveT = setTimeout(save, 300); }
  if (!S.started) S.started = todayKey();
  if (!S.anchor) S.anchor = Z.weekStart(S.started);
  save();
  const uid = () => Z.makeId();
  const findTask = id => S.tasks.find(t => t.id === id);
  const tasksOn = k => S.tasks.filter(t => t.date === k);
  const touch = t => { t.updated = Date.now(); };
  const ttl = t => t.title || (t.subject ? t.subject + 'の学習' : '学習');
  const blockStart = k => Z.blockStart(S.anchor, k);
  function newTask(date, f) {
    return Object.assign({ id: uid(), date, title: '', subject: null, minutes: null, pf: '', pt: '', memo: '', done: false, doneAt: null, created: Date.now(), updated: Date.now() }, f || {});
  }

  const ui = { tab: 'today', board: blockStart(todayKey()), pop: null, enter: false, lastRatio: 0, placing: null, finaleT: 0, zoom: S.settings.zoom, dayOpen: null, dayKey: null, scrollToday: true };

  /* ================= テーマ（曜日ごとに色調と図形が変わる） ================= */
  const THEMES = [
    { id: 'azure', name: '蒼', en: 'AZURE', h1: 210, h2: 262, s: 92, l: 70, sides: 3 },
    { id: 'gold', name: '金', en: 'GOLD', h1: 44, h2: 26, s: 92, l: 66, sides: 6 },
    { id: 'crimson', name: '紅', en: 'CRIMSON', h1: 352, h2: 14, s: 88, l: 66, sides: 5 },
    { id: 'emerald', name: '翠', en: 'EMERALD', h1: 160, h2: 190, s: 80, l: 62, sides: 4 },
    { id: 'amethyst', name: '紫', en: 'AMETHYST', h1: 276, h2: 322, s: 85, l: 71, sides: 5 },
    { id: 'amber', name: '橙', en: 'AMBER', h1: 26, h2: 352, s: 94, l: 66, sides: 6 },
    { id: 'sakura', name: '桜', en: 'SAKURA', h1: 336, h2: 300, s: 82, l: 77, sides: 8 },
    { id: 'silver', name: '銀', en: 'SILVER', h1: 220, h2: 244, s: 16, l: 80, sides: 6 },
    { id: 'indigo', name: '藍', en: 'INDIGO', h1: 232, h2: 200, s: 82, l: 69, sides: 7 },
    { id: 'spring', name: '若草', en: 'SPRING', h1: 96, h2: 152, s: 72, l: 62, sides: 3 },
    { id: 'aurora', name: '極光', en: 'AURORA', h1: 170, h2: 285, s: 88, l: 66, sides: 7 },
    { id: 'coral', name: '珊瑚', en: 'CORAL', h1: 8, h2: 40, s: 90, l: 71, sides: 4 },
    { id: 'moon', name: '月', en: 'MOON', h1: 192, h2: 218, s: 70, l: 75, sides: 8 },
    { id: 'dusk', name: '黄昏', en: 'TWILIGHT', h1: 302, h2: 22, s: 85, l: 69, sides: 5 }
  ];
  const THEME_BY_ID = Object.fromEntries(THEMES.map(t => [t.id, t]));
  /** 毎日おまかせ：日付から決まる並び（連続した日は必ず違う色、14日で全テーマを一巡） */
  function autoTheme(k) { return THEMES[(((Z.dayNum(k) * 5) % THEMES.length) + THEMES.length) % THEMES.length]; }
  let THEME = THEMES[0];
  function applyTheme() {
    THEME = THEME_BY_ID[S.settings.theme] || autoTheme(todayKey());
    const r = document.documentElement.style;
    r.setProperty('--h1', THEME.h1); r.setProperty('--h2', THEME.h2);
    r.setProperty('--s', THEME.s + '%'); r.setProperty('--l', THEME.l + '%');
  }
  applyTheme();
  function applyFxClass() { document.body.classList.toggle('no-fx', S.settings.fx === 0); }

  /* ================= 背景（ゆっくり動く幾何学模様） ================= */
  const BG = (() => {
    const cv = $('#bg'), c = cv.getContext('2d');
    let W = 0, H = 0, D = 1, stars = [], last = 0, running = false;
    function size() {
      D = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth; H = window.innerHeight;
      cv.width = W * D; cv.height = H * D;
      c.setTransform(D, 0, 0, D, 0, 0);
      stars = Array.from({ length: 70 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.3 + .3, p: Math.random() * 6.28, s: Math.random() * .0012 + .0004 }));
    }
    function poly(cx, cy, r, n, rot) {
      c.beginPath();
      for (let i = 0; i < n; i++) {
        const a = rot + i * 6.2832 / n, x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
        i ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.closePath();
    }
    function draw(t) {
      c.clearRect(0, 0, W, H);
      const cx = W / 2, cy = H * 0.27, base = Math.min(W, H * 0.7);
      const g = c.createRadialGradient(cx, cy, 0, cx, cy, base * 1.1);
      g.addColorStop(0, `hsla(${THEME.h1},${THEME.s}%,65%,.20)`);
      g.addColorStop(.5, `hsla(${THEME.h2},${THEME.s}%,55%,.06)`);
      g.addColorStop(1, 'transparent');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.lineWidth = 1;
      for (let i = 0; i < 28; i++) {
        const a = i * 6.2832 / 28 + t * 0.00002;
        c.strokeStyle = `hsla(${THEME.h1},${THEME.s}%,75%,${i % 2 ? .035 : .06})`;
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * H * 1.2, cy + Math.sin(a) * H * 1.2); c.stroke();
      }
      for (let i = 0; i < 9; i++) {
        const r = base * (0.16 + i * 0.145) + Math.sin(t * 0.0004 + i) * 5;
        const rot = t * 0.00005 * (i % 2 ? 1 : -1) + i * 0.21;
        c.strokeStyle = `hsla(${i % 2 ? THEME.h1 : THEME.h2},${THEME.s}%,72%,${Math.max(.02, .2 - i * .02)})`;
        c.lineWidth = i === 0 ? 1.6 : 1;
        poly(cx, cy, r, THEME.sides, rot); c.stroke();
        if (i % 3 === 1) { c.setLineDash([2, 7]); poly(cx, cy, r * 1.06, THEME.sides, -rot); c.stroke(); c.setLineDash([]); }
      }
      for (let i = 0; i < 5; i++) {
        const r = base * (0.3 + i * 0.22), a = t * 0.00012 * (1 + i * .35) + i * 1.7;
        c.fillStyle = `hsla(${i % 2 ? 44 : THEME.h1},${i % 2 ? 95 : THEME.s}%,75%,.7)`;
        c.beginPath(); c.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.8, 0, 6.2832); c.fill();
      }
      for (const s of stars) {
        const a = .25 + .5 * (0.5 + 0.5 * Math.sin(t * s.s + s.p));
        c.fillStyle = `rgba(255,255,255,${a * .7})`;
        c.beginPath(); c.arc(s.x, s.y, s.r, 0, 6.2832); c.fill();
      }
    }
    function frame(t) {
      if (!running) return;
      if (t - last > 33) { last = t; draw(t); }
      requestAnimationFrame(frame);
    }
    function start() {
      if (running) return;
      if (S.settings.fx === 0) { draw(0); return; }
      running = true; requestAnimationFrame(frame);
    }
    function refresh() { running = false; start(); if (!running) draw(0); }
    window.addEventListener('resize', () => { size(); if (!running) draw(0); });
    size(); start();
    return { refresh };
  })();

  /* ================= 演出エンジン（上品な光の粒） ================= */
  const FX = (() => {
    const cv = $('#fx'), c = cv.getContext('2d');
    let W = 0, H = 0, D = 1, P = [], R = [], raf = 0, last = 0, rainUntil = 0;
    function size() {
      D = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth; H = window.innerHeight;
      cv.width = W * D; cv.height = H * D; c.setTransform(D, 0, 0, D, 0, 0);
    }
    window.addEventListener('resize', size); size();
    const lv = () => S.settings.fx;
    const hues = () => [THEME.h1, THEME.h2, THEME.h1, 44, 48];
    function burst(x, y, o) {
      o = o || {};
      const L = lv(); if (!L) return;
      const n = Math.round((o.n || 24) * (L === 1 ? .55 : 1)), pw = o.power || 1, hs = hues();
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.2832, sp = (1.6 + Math.random() * 4.6) * pw, k = Math.random();
        P.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.1 * pw,
          life: 0, max: 650 + Math.random() * 600, s: 2 + Math.random() * 4.2 * pw,
          rot: Math.random() * 6.28, vr: (Math.random() - .5) * .14,
          kind: k < .5 ? 0 : k < .88 ? 1 : 2, hue: hs[(Math.random() * hs.length) | 0], g: .055
        });
      }
      if (o.ring !== false) R.push({ x, y, r: 6, max: 70 * pw, life: 0, dur: 620, hue: hs[2] });
      run();
    }
    function rainDrops() {
      const hs = hues();
      for (let i = 0; i < 2; i++) P.push({
        x: Math.random() * W, y: -10, vx: (Math.random() - .5) * .6, vy: 1.4 + Math.random() * 2,
        life: 0, max: 1700 + Math.random() * 900, s: 2 + Math.random() * 3, rot: Math.random() * 6, vr: .05,
        kind: Math.random() < .6 ? 0 : 1, hue: Math.random() < .6 ? 44 : hs[0], g: .01
      });
    }
    function finale() {
      if (!lv()) return;
      const n = lv() === 1 ? 4 : 8;
      for (let i = 0; i < n; i++) setTimeout(() => burst(W * (.15 + Math.random() * .7), H * (.18 + Math.random() * .36), { n: 38, power: 1.5 }), i * 230);
      rainUntil = performance.now() + 2200; run();
    }
    function run() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }
    function star(s) {
      c.beginPath(); c.moveTo(0, -s);
      c.quadraticCurveTo(0, 0, s, 0); c.quadraticCurveTo(0, 0, 0, s);
      c.quadraticCurveTo(0, 0, -s, 0); c.quadraticCurveTo(0, 0, 0, -s); c.fill();
    }
    function loop(now) {
      const dt = Math.min(48, now - last); last = now;
      const k = dt / 16.7;
      if (now < rainUntil) rainDrops();
      c.clearRect(0, 0, W, H);
      c.globalCompositeOperation = 'lighter';
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i]; p.life += dt;
        if (p.life >= p.max) { P.splice(i, 1); continue; }
        p.vy += p.g * k; p.vx *= Math.pow(.985, k); p.vy *= Math.pow(.992, k);
        p.x += p.vx * k; p.y += p.vy * k; p.rot += p.vr * k;
        const t = p.life / p.max, a = Math.pow(1 - t, 1.4), col = `hsla(${p.hue},${p.hue === 44 || p.hue === 48 ? 95 : THEME.s}%,${68 + 12 * (1 - t)}%,${a})`;
        c.fillStyle = col; c.strokeStyle = col;
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot);
        if (p.kind === 0) star(p.s * (1.1 - t * .4) * 1.5);
        else if (p.kind === 1) { c.beginPath(); c.arc(0, 0, p.s * .5 * (1 - t * .5), 0, 6.2832); c.fill(); }
        else { c.lineWidth = 1.4; c.beginPath(); c.moveTo(-p.s * 1.6, 0); c.lineTo(p.s * 1.6, 0); c.stroke(); }
        c.restore();
      }
      for (let i = R.length - 1; i >= 0; i--) {
        const r = R[i]; r.life += dt;
        if (r.life >= r.dur) { R.splice(i, 1); continue; }
        const t = r.life / r.dur, e = 1 - Math.pow(1 - t, 3);
        c.strokeStyle = `hsla(${r.hue},${r.hue === 44 ? 95 : THEME.s}%,72%,${(1 - t) * .7})`; c.lineWidth = 2 * (1 - t) + .5;
        c.beginPath(); c.arc(r.x, r.y, r.r + r.max * e, 0, 6.2832); c.stroke();
      }
      c.globalCompositeOperation = 'source-over';
      if (P.length || R.length || now < rainUntil) raf = requestAnimationFrame(loop);
      else { raf = 0; c.clearRect(0, 0, W, H); }
    }
    return { burst, finale };
  })();

  /* ================= 効果音（控えめ） ================= */
  let AC = null;
  function audio() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(f, t0, dur, type, vol) {
    const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + t0;
    o.type = type || 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol || .05, t + .012);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + .05);
  }
  const SND = {
    tap() { tone(520, 0, .09, 'sine', .022); },
    tick() { tone(880, 0, .28, 'sine', .05); tone(1320, .07, .34, 'triangle', .032); },
    snap() { tone(196, 0, .12, 'square', .022); tone(660, .035, .22, 'sine', .04); },
    fan() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * .11, .6, 'sine', .045)); },
    rank() { [659, 784, 988, 1319].forEach((f, i) => tone(f, i * .09, .5, 'triangle', .04)); }
  };
  function sound(n) { if (S.settings.sound && SND[n]) { try { SND[n](); } catch (e) { /* 音が出せなくても続行 */ } } }

  /* ================= 小物 ================= */
  let toastT = 0;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2800);
  }
  const IC = { check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' };
  function fmtJP(k) {
    const d = Z.parseKey(k);
    return { md: (d.getMonth() + 1) + '月' + d.getDate() + '日', wd: Z.WD[d.getDay()], m: d.getMonth() + 1, d: d.getDate(), w: d.getDay() };
  }
  const dotted = k => k.replace(/-/g, '.');
  function relLabel(k) {
    const n = Z.diffDays(todayKey(), k);
    return n === 0 ? '今日' : n === 1 ? '明日' : n === 2 ? '明後日' : n === -1 ? '昨日' : n > 0 ? n + '日後' : Math.abs(n) + '日前';
  }
  const MSG = {
    start: ['一歩目が、いちばん軽い。', '今日の自分に、星をひとつ。', '天頂は、積み重ねの先にある。', '始めた者から、航路は開く。', '小さな一手が、今日を決める。', '風は、動き出した船にだけ吹く。'],
    mid: ['いい風が吹いている。このまま。', '半分を越えれば、あとは追い風。', '手応えを信じて、進もう。', '止まらなければ、必ず着く。'],
    done: ['本日の航路、完走。見事。', '今日の星は、もう手の中。', '積み上げた一日が、明日を押し出す。'],
    empty: ['白紙の航路は、可能性そのもの。', '明日の自分に、道しるべを。']
  };
  function pick(arr) { return arr[Math.floor(Date.now() / 86400000) % arr.length]; }
  function greet() { const h = new Date().getHours(); return h < 5 ? '夜更けの航海' : h < 11 ? 'おはよう' : h < 17 ? 'こんにちは' : 'こんばんは'; }
  function totalDone() { return S.tasks.reduce((n, t) => n + (t.done ? 1 : 0), 0); }
  const agoLabel = ms => { if (!ms) return 'まだありません'; const d = Math.floor((Date.now() - ms) / 86400000); return d <= 0 ? '今日' : d + '日前'; };

  /* ================= 今日 ================= */
  function metaTags(t) {
    const pg = Z.fmtPages(t);
    return (t.subject ? `<span class="tag" data-s="${esc(t.subject)}">${esc(t.subject)}</span>` : '') +
      (pg ? `<span class="tag plain">${esc(pg)}</span>` : '') + (t.minutes ? `<span class="tag plain">${t.minutes}分</span>` : '');
  }
  function taskHTML(t, i, extra) {
    const carry = extra === 'carry' ? `<span class="tag plain">${fmtJP(t.date).md}から</span>` : '';
    const mv = extra === 'carry' ? `<span class="mv" data-act="move-today" data-id="${t.id}">今日へ</span>` : '';
    return `<div class="task ${t.done ? 'done' : ''} ${extra === 'carry' ? 'carry' : ''} ${ui.pop === t.id ? 'pop' : ''}" data-act="done" data-id="${t.id}" data-s="${esc(t.subject || '')}" style="--i:${i}">
      <button class="chk" aria-label="完了">${IC.check}</button>
      <div class="tx"><div class="tt">${esc(ttl(t))}</div><div class="tm">${carry}${metaTags(t)}</div></div>${mv}</div>`;
  }
  function renderToday() {
    const today = todayKey(), list = tasksOn(today);
    const open = list.filter(t => !t.done), done = list.filter(t => !!t.done);
    const carry = S.tasks.filter(t => t.date < today && !t.done && Z.diffDays(t.date, today) <= 30).sort((a, b) => a.date < b.date ? -1 : 1);
    const d = fmtJP(today), day = Z.diffDays(S.started, today) + 1;
    const ratio = list.length ? done.length / list.length : 0;
    const msg = !list.length ? pick(MSG.empty) : !open.length ? pick(MSG.done) : done.length ? pick(MSG.mid) : pick(MSG.start);
    const goal = S.goals[blockStart(today)];
    const C = 2 * Math.PI * 40;
    let h = `<div class="eyebrow">${d.md}　${d.wd}曜日　·　${Z.rokuyo(today)}　·　航海 ${day} 日目</div>
      <div class="hero"><div><h1 class="display">今日の航路</h1><div class="meta">${esc(greet())}。${esc(msg)}</div></div>
      <div class="ring ${list.length && !open.length ? 'full' : ''}"><svg viewBox="0 0 100 100"><circle class="tr" cx="50" cy="50" r="40"/><circle class="pg" cx="50" cy="50" r="40" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - ui.lastRatio)}" data-to="${C * (1 - ratio)}"/></svg>
      <div class="tx"><div>${done.length}<small>/ ${list.length}</small></div></div></div></div>
      <button class="goal" data-act="edit-goal" data-key="${blockStart(today)}"><b>目標</b><span>${goal ? esc(goal) : 'タップして、この3週間の目標を書く'}</span></button>`;
    if (!list.length) {
      h += `<div class="panel"><div class="glyph">✦</div><h3>今日の航路は白紙です</h3><p>下の ＋ か、このボタンから<br>今日・明日以降の予定を書き込もう。</p>
        <button class="btn primary big" data-act="open-add" data-date="${today}">予定を書き込む</button></div>`;
    } else if (!open.length) {
      h += `<div class="panel gold"><div class="glyph">✦</div><h3>本日の航路、完走</h3><p>${list.length}件、すべて達成。<br>明日の航路も、いまのうちに。</p>
        <button class="btn gold big" data-act="open-add">明日の予定を書き込む</button></div>`;
    } else {
      const f = open[0];
      h += `<div class="focus ${ui.enter ? 'enter' : ''}" data-s="${esc(f.subject || '')}"><div class="lab">いま、これ</div>
        <div class="ft">${esc(ttl(f))}</div>
        <div class="fm">${metaTags(f)}<span class="tag plain">残り ${open.length} 件</span></div>
        ${f.memo ? `<div class="fmemo">${esc(f.memo)}</div>` : ''}
        <button class="btn primary big" data-act="done" data-id="${f.id}">完了する</button></div>`;
      if (open.length > 1) h += `<div class="sec">のこりの航路 <b>${open.length - 1}</b></div><div class="tasks">${open.slice(1).map((t, i) => taskHTML(t, i)).join('')}</div>`;
    }
    if (done.length) h += `<div class="sec">達成 <b>${done.length}</b></div><div class="tasks">${done.map((t, i) => taskHTML(t, i)).join('')}</div>`;
    if (carry.length) h += `<div class="sec">持ち越し <b>${carry.length}</b></div><div class="tasks">${carry.map((t, i) => taskHTML(t, i, 'carry')).join('')}</div>`;
    $('#view-today').innerHTML = h;
    const pg = $('#view-today .pg');
    if (pg) requestAnimationFrame(() => requestAnimationFrame(() => pg.setAttribute('stroke-dashoffset', pg.dataset.to)));
    ui.lastRatio = ratio; ui.pop = null; ui.enter = false;
  }

  function toggleTask(id, x, y) {
    const t = findTask(id); if (!t) return;
    const before = Z.rankInfo(totalDone()).idx;
    t.done = !t.done; t.doneAt = t.done ? Date.now() : null; touch(t);
    save();
    if (t.done) { FX.burst(x, y, { n: 26 }); sound('tick'); ui.pop = id; ui.enter = true; } else sound('tap');
    renderAll();
    if (t.done) {
      const after = Z.rankInfo(totalDone());
      if (after.idx > before) setTimeout(() => { sound('rank'); toast('称号が昇格　—　' + after.name); FX.burst(window.innerWidth / 2, 90, { n: 30, power: 1.2 }); }, 700);
      const today = todayKey();
      if (t.date === today) {
        const l = tasksOn(today);
        if (l.length && l.every(v => v.done)) setTimeout(finale, after.idx > before ? 2400 : 520);
      }
    }
  }
  function finale() {
    const el = $('#finale'), st = Z.calcStreak(S.tasks, todayKey()), n = tasksOn(todayKey()).length;
    el.innerHTML = `<div class="in"><div class="st">✦</div><h2>完走</h2><p>本日の航路、${n}件すべて達成。</p><p>${esc(pick(MSG.done))}</p>
      <div class="sk">連続 <b>${st}</b> 日</div><div class="tp">TAP TO CLOSE</div></div>`;
    el.classList.add('show'); el.setAttribute('aria-hidden', 'false');
    sound('fan'); FX.finale();
    clearTimeout(ui.finaleT); ui.finaleT = setTimeout(closeFinale, 6500);
  }
  function closeFinale() { const el = $('#finale'); el.classList.remove('show'); el.setAttribute('aria-hidden', 'true'); clearTimeout(ui.finaleT); }
  $('#finale').addEventListener('click', closeFinale);

  /* ================= 航路（3週間シート / パズル） ================= */
  function routeHead() {
    const start = ui.board, end = Z.addDays(start, 20), mode = S.settings.mode, goal = S.goals[start];
    const sf = fmtJP(start), ef = fmtJP(end);
    return `<div class="route-head"><div><div class="eyebrow">ROUTE · ${sf.m}.${sf.d} – ${ef.m}.${ef.d}</div><h2 class="display">航路</h2></div>
        <div class="nav"><button data-act="board-prev" aria-label="前の3週間">‹</button><button class="t" data-act="board-today">今日</button><button data-act="board-next" aria-label="次の3週間">›</button></div></div>
      <div class="rbar"><button class="goal" data-act="edit-goal" data-key="${start}"><b>目標</b><span>${goal ? esc(goal) : 'タップして目標を書く'}</span></button>
        <div class="seg"><button data-act="mode" data-v="sheet" class="${mode === 'sheet' ? 'on' : ''}">表</button><button data-act="mode" data-v="puzzle" class="${mode === 'puzzle' ? 'on' : ''}">パズル</button></div></div>`;
  }
  function placeInfo(start) {
    const dm = Z.dayMap(S.tasks), sorted = ui.placing ? [...ui.placing].sort() : [];
    const vis = sorted.filter(k => { const n = Z.diffDays(start, k); return n >= 0 && n < 21 && dm[k]; });
    return { dm, vis, step: Math.min(150, 1800 / Math.max(1, vis.length)) };
  }
  function placeStyle(k, pi, step) {
    return pi >= 0 ? ` placing" style="--delay:${Math.round(300 + pi * step)}ms;--dx:${((pi * 37) % 11 - 5) * 10}px;--rot:${((pi * 53) % 9 - 4) * 9}deg` : '';
  }

  function renderSheet() {
    const today = todayKey(), start = ui.board, by = {};
    for (const t of S.tasks) (by[t.date] || (by[t.date] = [])).push(t);
    const { vis, step } = placeInfo(start);
    let weeks = '';
    for (let w = 0; w < 3; w++) {
      let cells = '';
      for (let c = 0; c < 7; c++) {
        const k = Z.addDays(start, w * 7 + c), f = fmtJP(k), list = by[k] || [];
        const dn = list.filter(t => t.done).length;
        const st = list.length ? (dn === list.length ? 'full' : k < today ? 'miss' : 'has') : 'none';
        const pi = vis.indexOf(k);
        const wcl = f.w === 6 ? 'sat' : f.w === 0 ? 'sun' : '';
        const ens = list.map(t => {
          const pg = Z.fmtPages(t);
          return `<div class="en ${t.done ? 'done' : ''}" data-s="${esc(t.subject || '')}"><div class="el">${t.subject ? `<span class="sj">${esc(t.subject)}</span>` : ''}${t.minutes ? `<span class="mn">${t.minutes}分</span>` : ''}<i class="ck">${t.done ? '✓' : ''}</i></div>${t.title ? `<div class="ec">${esc(t.title)}</div>` : ''}${pg ? `<div class="ep">${esc(pg)}</div>` : ''}</div>`;
        }).join('');
        cells += `<div class="dcell ${st} ${k === today ? 'today' : ''} ${k < today ? 'past' : ''}${placeStyle(k, pi, step)}" data-act="open-day" data-date="${k}" role="button" tabindex="0" aria-label="${f.md}">
          <div class="dh ${wcl}"><span class="mm">${f.m}月</span><span class="dd">${f.d}</span><span class="wd">${f.wd}<i>${Z.rokuyo(k)}</i></span></div>
          <div class="db"><div class="card">${ens}</div></div></div>`;
      }
      weeks += `<div class="wrow"><div class="wno"><span>WEEK</span><b>${w + 1}</b></div>${cells}</div>`;
    }
    return `<div class="sheet-scroll" id="ss"><div class="sheet-wrap" id="sw"><div class="sheet" id="sh">${weeks}
        <div class="sfoot"><span>${dotted(start)} — ${dotted(Z.addDays(start, 20))}</span><span>積み重ねが、力になる</span><span>${Z.rokuyo(today) ? '航路 · STUDY NAVIGATION' : ''}</span></div></div></div></div>
      <div class="zoombar"><button data-act="zoom-out" aria-label="縮小">−</button><span id="zl">${Math.round(ui.zoom * 100)}%</span><button data-act="zoom-in" aria-label="拡大">＋</button><i></i><button class="w" data-act="zoom-fit">全体</button><button class="w" data-act="zoom-today">今日へ</button></div>`;
  }

  /* --- パズル盤 --- */
  const pathCache = {};
  function buildPath(e) {
    const edges = [
      { O: [0, 0], d: [1, 0], n: [0, -1], t: e[0] }, { O: [100, 0], d: [0, 1], n: [1, 0], t: e[1] },
      { O: [100, 100], d: [-1, 0], n: [0, 1], t: e[2] }, { O: [0, 100], d: [0, -1], n: [-1, 0], t: e[3] }
    ];
    let p = 'M0 0';
    for (const E of edges) {
      const P = (u, v) => (E.O[0] + E.d[0] * u + E.n[0] * v).toFixed(2) + ' ' + (E.O[1] + E.d[1] * u + E.n[1] * v).toFixed(2);
      const s = E.t;
      if (!s) { p += ' L' + P(100, 0); continue; }
      const cross = E.d[0] * E.n[1] - E.d[1] * E.n[0];
      const sweep = (cross * s < 0) ? 1 : 0;
      p += ' L' + P(42, 0) + ' C' + P(46, 0) + ' ' + P(44, s * 5) + ' ' + P(44, s * 10) +
        ' A10.5 10.5 0 1 ' + sweep + ' ' + P(56, s * 10) +
        ' C' + P(56, s * 5) + ' ' + P(54, 0) + ' ' + P(58, 0) + ' L' + P(100, 0);
    }
    return p + ' Z';
  }
  function piecePath(row, col) {
    const e = [row > 0 ? -1 : 0, col < 6 ? 1 : 0, row < 2 ? 1 : 0, col > 0 ? -1 : 0], k = e.join(',');
    return pathCache[k] || (pathCache[k] = buildPath(e));
  }
  function renderPuzzle() {
    const today = todayKey(), start = ui.board, { dm, vis, step } = placeInfo(start);
    let cells = '';
    for (let i = 0; i < 21; i++) {
      const k = Z.addDays(start, i), r = Math.floor(i / 7), c = i % 7, m = dm[k], dd = Z.parseKey(k), dayN = dd.getDate();
      let st = 'empty', ct = '';
      if (m) { if (m.done === m.total) { st = 'full'; ct = IC.check; } else { st = k < today ? 'miss' : 'plan'; ct = String(m.total - m.done); } }
      const pi = vis.indexOf(k), label = (dayN === 1 || i === 0) ? (dd.getMonth() + 1) + '/' + dayN : dayN;
      const pth = piecePath(r, c), tf = 'translate(2 2) scale(.96)';
      cells += `<button class="cell ${st} ${k === today ? 'today' : ''}${placeStyle(k, pi, step)}" data-act="open-day" data-date="${k}" aria-label="${fmtJP(k).md}">
        <svg class="slot" viewBox="0 0 100 100"><path d="${pth}" transform="${tf}"/></svg>
        <div class="pc"><svg viewBox="0 0 100 100"><path d="${pth}" transform="${tf}"/></svg></div>
        <div class="lb"><span class="dn">${label}</span>${ct ? `<span class="ct">${ct}</span>` : ''}</div></button>`;
    }
    return `<div class="pzwrap"><div class="wk">${['月', '火', '水', '木', '金', '土', '日'].map(w => `<span>${w}</span>`).join('')}</div>
      <div class="board">${cells}</div>
      <div class="legend"><span><i style="background:linear-gradient(135deg,var(--accent),var(--accent2))"></i>予定あり（数字は残り）</span><span><i style="background:linear-gradient(135deg,#ffe9a6,#f0a53c)"></i>完走</span><span><i style="border:1px dashed var(--faint)"></i>白紙</span></div>
      <p class="hint">ピースをタップすると、その日の中身を見たり直したりできます。</p></div>`;
  }

  function renderRoute() {
    const mode = S.settings.mode;
    $('#view-route').innerHTML = routeHead() + (mode === 'sheet' ? renderSheet() : renderPuzzle());
    if (mode === 'sheet') bindSheet();
  }

  /* --- ズーム --- */
  const ZMIN = 0.3, ZMAX = 2.4;
  function sheetEls() { return { ss: $('#ss'), sw: $('#sw'), sh: $('#sh'), zl: $('#zl') }; }
  function applyZoom(z, fx, fy) { // fx, fy: スクロール領域内で固定したい点（px）
    const { ss, sw, sh, zl } = sheetEls(); if (!ss) return;
    const old = ui.zoom, nz = clamp(z, ZMIN, ZMAX);
    if (fx === undefined) { fx = ss.clientWidth / 2; fy = ss.clientHeight / 2; }
    const cx = (ss.scrollLeft + fx) / old, cy = (ss.scrollTop + fy) / old;
    ui.zoom = nz;
    sh.style.setProperty('--z', nz);
    sw.style.width = Math.ceil(sh.offsetWidth * nz) + 'px';
    sw.style.height = Math.ceil(sh.offsetHeight * nz) + 'px';
    ss.scrollLeft = cx * nz - fx; ss.scrollTop = cy * nz - fy;
    if (zl) zl.textContent = Math.round(nz * 100) + '%';
  }
  function fitZoom() { const { ss, sh } = sheetEls(); return ss ? clamp((ss.clientWidth - 2) / sh.offsetWidth, ZMIN, 1) : .5; }
  function scrollToDay(k, smooth) {
    const { ss } = sheetEls(), el = $('.dcell[data-date="' + k + '"]'); if (!ss || !el) return;
    const z = ui.zoom, x = Math.max(0, el.offsetLeft * z - 40), y = Math.max(0, el.offsetTop * z - 8);
    ss.scrollTo({ left: x, top: y, behavior: smooth ? 'smooth' : 'auto' });
  }
  function bindSheet() {
    const { ss, sw, sh } = sheetEls(); if (!ss) return;
    sh.style.setProperty('--z', ui.zoom);
    sw.style.width = Math.ceil(sh.offsetWidth * ui.zoom) + 'px';
    sw.style.height = Math.ceil(sh.offsetHeight * ui.zoom) + 'px';
    let pinch = null;
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    ss.addEventListener('touchstart', e => {
      if (e.touches.length === 2) { const r = ss.getBoundingClientRect(); pinch = { d: dist(e.touches), z: ui.zoom, fx: (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, fy: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top }; }
    }, { passive: true });
    ss.addEventListener('touchmove', e => {
      if (pinch && e.touches.length === 2) { e.preventDefault(); applyZoom(pinch.z * dist(e.touches) / pinch.d, pinch.fx, pinch.fy); }
    }, { passive: false });
    const end = e => { if (pinch && e.touches.length < 2) { pinch = null; S.settings.zoom = ui.zoom; saveSoon(); } };
    ss.addEventListener('touchend', end, { passive: true }); ss.addEventListener('touchcancel', end, { passive: true });
    ss.addEventListener('wheel', e => { // PC：Ctrl+ホイール / トラックパッドのピンチ
      if (!e.ctrlKey) return;
      e.preventDefault(); const r = ss.getBoundingClientRect();
      applyZoom(ui.zoom * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top); S.settings.zoom = ui.zoom; saveSoon();
    }, { passive: false });
    if (ui.scrollToday) {
      ui.scrollToday = false;
      const t = todayKey();
      if (Z.diffDays(ui.board, t) >= 0 && Z.diffDays(ui.board, t) < 21) requestAnimationFrame(() => scrollToDay(t, false));
    }
  }
  function zoomTo(z) { applyZoom(z); S.settings.zoom = ui.zoom; saveSoon(); sound('tap'); }

  function placePieces(dates) {
    const sorted = [...new Set(dates)].sort();
    if (!sorted.length) return;
    const first = sorted[0];
    if (Z.diffDays(ui.board, first) < 0 || Z.diffDays(ui.board, first) > 20) ui.board = blockStart(first);
    ui.placing = new Set(sorted);
    renderRoute();
    setTab('route', true);
    const vis = sorted.filter(k => { const n = Z.diffDays(ui.board, k); return n >= 0 && n < 21; });
    const step = Math.min(150, 1800 / Math.max(1, vis.length));
    const sheetMode = S.settings.mode === 'sheet';
    if (sheetMode && vis.length) requestAnimationFrame(() => scrollToDay(vis[0], false));
    vis.forEach((k, i) => {
      setTimeout(() => {
        const el = sheetMode ? $('.dcell[data-date="' + k + '"] .card') : $('.cell[data-date="' + k + '"] .slot');
        if (!el || ui.tab !== 'route') return;
        const r = el.getBoundingClientRect();
        if (sheetMode) { const sr = $('#ss').getBoundingClientRect(); if (r.bottom < sr.top || r.top > sr.bottom || r.right < sr.left || r.left > sr.right) return; }
        FX.burst(r.left + Math.min(r.width, 160) / 2, r.top + Math.min(r.height, 120) / 2, { n: 14, power: .75 });
        sound('snap');
      }, 300 + i * step + 660);
    });
    clearTimeout(ui.pt);
    ui.pt = setTimeout(() => { ui.placing = null; }, 300 + vis.length * step + 1500);
  }

  /* ================= 軌跡 ================= */
  function renderLog() {
    const today = todayKey(), total = totalDone(), streak = Z.calcStreak(S.tasks, today), rk = Z.rankInfo(total), dm = Z.dayMap(S.tasks);
    let t30 = 0, d30 = 0;
    for (let i = 0; i < 30; i++) { const m = dm[Z.addDays(today, -i)]; if (m) { t30 += m.total; d30 += m.done; } }
    const rate = t30 ? Math.round(d30 / t30 * 100) : 0;
    const days = Array.from({ length: 7 }, (_, i) => { const k = Z.addDays(today, i - 6); return { k, m: dm[k] || { total: 0, done: 0 } }; });
    const mx = Math.max(3, ...days.map(d => d.m.total));
    $('#view-log').innerHTML = `
      <div class="eyebrow">LOG</div><h2 class="display">軌跡</h2>
      <div class="cards">
        <div class="stat" style="--i:0"><div class="k">連続完走</div><div class="v">${streak}<small>日</small></div></div>
        <div class="stat rank" style="--i:1"><div class="k">称号</div><div class="nm">${esc(rk.name)}</div>
          <div class="bar"><i data-w="${Math.round(rk.progress * 100)}"></i></div>
          <div class="nx">${rk.next ? `次の称号「${esc(rk.next)}」まで あと ${rk.need} 件` : '最高位に到達しました'}</div></div>
        <div class="two">
          <div class="stat" style="--i:2"><div class="k">累計の達成</div><div class="v">${total}<small>件</small></div></div>
          <div class="stat" style="--i:3"><div class="k">直近30日</div><div class="v">${rate}<small>%</small></div></div>
        </div>
        <div class="stat" style="--i:4"><div class="k">この7日間</div>
          <div class="week">${days.map(d => `<div class="d ${d.k === today ? 't' : ''}"><div class="col" style="height:${Math.max(6, d.m.total / mx * 100)}%"><i style="height:${d.m.total ? d.m.done / d.m.total * 100 : 0}%"></i></div><div class="lab">${Z.WD[Z.weekday(d.k)]}</div></div>`).join('')}</div></div>
      </div>`;
    requestAnimationFrame(() => requestAnimationFrame(() => { const b = $('#view-log .bar i'); if (b) b.style.width = b.dataset.w + '%'; }));
  }

  /* ================= 設定 ================= */
  function renderSettings() {
    const fx = S.settings.fx;
    $('#view-settings').innerHTML = `
      <div class="eyebrow">SETTINGS</div><h2 class="display">設定</h2>
      <div class="group">
        <button class="row" data-act="open-theme"><div><div class="rt"><span class="tdot"></span>テーマ</div><div class="rs">${S.settings.theme === 'auto' ? '毎日おまかせ（今日は「' + THEME.name + '」）' : '「' + THEME.name + '」を使用中'}</div></div><span class="chev">›</span></button>
        <button class="row" data-act="toggle-sound"><div><div class="rt">効果音</div><div class="rs">完了やピースがはまる瞬間の小さな音</div></div><div class="sw ${S.settings.sound ? 'on' : ''}"></div></button>
        <div class="row"><div><div class="rt">演出</div><div class="rs">光の粒・動く背景の量</div></div>
          <div class="seg"><button data-act="fx" data-v="2" class="${fx === 2 ? 'on' : ''}">標準</button><button data-act="fx" data-v="1" class="${fx === 1 ? 'on' : ''}">控えめ</button><button data-act="fx" data-v="0" class="${fx === 0 ? 'on' : ''}">なし</button></div></div>
        <div class="row"><div><div class="rt">航路シートの開始日</div><div class="rs">3週間ごとに区切る基準（月曜に合わせます）</div></div>
          <input class="inp mini" type="date" data-f2="anchor" value="${S.anchor}"></div>
      </div>
      <div class="group">
        <button class="row" data-act="open-import"><div><div class="rt">読み込み・復元</div><div class="rs">「航路」のテキストやバックアップを取り込む</div></div><span class="chev">›</span></button>
        <button class="row" data-act="open-backup"><div><div class="rt">書き出し・バックアップ</div><div class="rs">最後の書き出し：${agoLabel(S.lastBackup)}</div></div><span class="chev">›</span></button>
        <button class="row" data-act="wipe"><div><div class="rt" style="color:#ff9aa8">すべてのデータを消去</div><div class="rs">消去前に自動で復元ポイントを残します</div></div><span class="chev">›</span></button>
      </div>
      <div class="about">Zenith v${VERSION}　·　データ形式 schema ${Z.SCHEMA}<br>iPhone：Safariの共有ボタン →「ホーム画面に追加」でアプリになります。<br>データはこの端末の中だけに保存されます。定期的に書き出しておくと安心です。</div>`;
  }

  /* ================= シート（下から出る入力画面） ================= */
  let sheetClose = null;
  function openSheet(html, mount, onClose) {
    const sh = $('#sheet');
    sh.innerHTML = html; sh.scrollTop = 0; sheetClose = onClose || null;
    document.body.classList.add('sheet-open');
    if (mount) mount(sh);
  }
  function closeSheet() {
    if (!document.body.classList.contains('sheet-open')) return;
    document.body.classList.remove('sheet-open');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    clearTimeout(saveT); save();
    const f = sheetClose; sheetClose = null; if (f) f();
  }
  const subjChips = (cls, attr) => Z.SUBJECTS.map(s => `<button class="chip" ${attr}="${s}" data-s="${s}">${s}</button>`).join('');

  /* --- 書き込みシート --- */
  function openAdd(opts) {
    opts = opts || {};
    const today = todayKey();
    const D = { date: opts.date || Z.addDays(today, 1), mode: 'once', until: null, untilTouched: false, items: [], subject: null };
    const defUntil = () => Z.addDays(D.date, D.mode === 'weekly' ? 27 : D.mode === 'weekdays' ? 13 : 6);
    openSheet(`<div class="grab"></div>
      <div class="sh-head"><div><div class="eyebrow">WRITE</div><h3>航路に書き込む</h3></div><button class="x" data-act="close" aria-label="閉じる">✕</button></div>
      <span class="lbl">いつ</span>
      <div class="chips" id="qd">${[['今日', 0], ['明日', 1], ['明後日', 2], ['来週', 7]].map(([n, v]) => `<button class="chip" data-off="${v}">${n}</button>`).join('')}</div>
      <input class="inp" type="date" id="fd" style="margin-top:10px">
      <span class="lbl">くり返し</span>
      <div class="chips" id="fm">${[['once', 'この日だけ'], ['daily', '毎日'], ['weekdays', '平日'], ['weekly', '毎週']].map(([v, n]) => `<button class="chip" data-m="${v}">${n}</button>`).join('')}</div>
      <div id="fu" hidden><span class="lbl">いつまで</span><input class="inp" type="date" id="fui"></div>
      <span class="lbl">教科</span>
      <div class="chips" id="fs">${subjChips('', 'data-sj')}</div>
      <span class="lbl">内容</span>
      <textarea class="inp" id="ft" rows="2" placeholder="例：二次方程式 ワーク"></textarea>
      <div class="composer2"><input class="inp" id="fpf" inputmode="numeric" placeholder="p.開始"><span>〜</span><input class="inp" id="fpt" inputmode="numeric" placeholder="終了"><input class="inp" id="fmn" type="number" inputmode="numeric" placeholder="分" min="1" max="600"><button class="btn primary" id="fadd" aria-label="追加">＋</button></div>
      <div class="draft" id="fl"></div>
      <div class="preview" id="fp"></div>
      <button class="btn primary big" id="fgo" disabled>航路に刻む</button>`, sh => {
      const $s = q => $(q, sh), fd = $s('#fd'), fui = $s('#fui'), ft = $s('#ft'), fpf = $s('#fpf'), fpt = $s('#fpt'), fmn = $s('#fmn');
      const pending = () => !!(ft.value.trim() || fpf.value.trim() || D.subject);
      function sync() {
        fd.value = D.date;
        $$('#qd .chip', sh).forEach(b => b.classList.toggle('on', Z.addDays(today, +b.dataset.off) === D.date));
        $$('#fm .chip', sh).forEach(b => b.classList.toggle('on', b.dataset.m === D.mode));
        $$('#fs .chip', sh).forEach(b => b.classList.toggle('on', b.dataset.sj === D.subject));
        const rep = D.mode !== 'once'; $s('#fu').hidden = !rep;
        if (rep) { if (!D.until || D.until < D.date || !D.untilTouched) D.until = defUntil(); fui.value = D.until; }
        $s('#fl').innerHTML = D.items.map((it, i) => `<div class="dr" data-s="${esc(it.subject || '')}"><div class="t">${esc(it.title || '（内容なし）')}</div>${it.subject ? `<span class="tag" data-s="${esc(it.subject)}">${esc(it.subject)}</span>` : ''}${Z.fmtPages(it) ? `<span class="tag plain">${esc(Z.fmtPages(it))}</span>` : ''}${it.minutes ? `<span class="tag plain">${it.minutes}分</span>` : ''}<button class="rm" data-rm="${i}" aria-label="削除">✕</button></div>`).join('');
        const n = D.items.length + (pending() ? 1 : 0), dates = Z.expandDates(D.date, D.mode, D.until), f = fmtJP(D.date);
        $s('#fp').innerHTML = n ? `<b>${dates.length}</b> 日分 ×　<b>${n}</b> 件　＝　<b>${dates.length * n}</b> 件を、${f.md}（${f.wd}）${dates.length > 1 ? 'から' : ''}に刻みます` : '最初のひとつを書いてみよう。';
        $s('#fgo').disabled = !n;
      }
      function addItem() {
        if (!pending()) return false;
        const m = parseInt(fmn.value, 10);
        D.items.push({ title: ft.value.trim(), subject: D.subject, minutes: m > 0 ? m : null, pf: fpf.value.trim(), pt: fpt.value.trim() });
        ft.value = ''; fpf.value = ''; fpt.value = ''; fmn.value = ''; sound('tap'); sync(); return true;
      }
      sh.addEventListener('click', e => {
        const q = e.target.closest('[data-off],[data-m],[data-sj],[data-rm],#fadd,#fgo'); if (!q) return;
        if (q.dataset.off !== undefined) { D.date = Z.addDays(today, +q.dataset.off); D.untilTouched = false; }
        else if (q.dataset.m) { D.mode = q.dataset.m; D.untilTouched = false; }
        else if (q.dataset.sj) D.subject = D.subject === q.dataset.sj ? null : q.dataset.sj;
        else if (q.dataset.rm !== undefined) D.items.splice(+q.dataset.rm, 1);
        else if (q.id === 'fadd') { addItem(); ft.focus(); return; }
        else if (q.id === 'fgo') { commit(); return; }
        sync();
      });
      fd.addEventListener('change', () => { if (fd.value) { D.date = fd.value; D.untilTouched = false; } sync(); });
      fui.addEventListener('change', () => { if (fui.value) { D.until = fui.value; D.untilTouched = true; } sync(); });
      [ft, fpf, fpt].forEach(el => el.addEventListener('input', sync));
      function commit() {
        addItem();
        if (!D.items.length) return;
        const dates = Z.expandDates(D.date, D.mode, D.until);
        for (const k of dates) for (const it of D.items) S.tasks.push(newTask(k, { title: it.title, subject: it.subject, minutes: it.minutes, pf: it.pf, pt: it.pt }));
        save(); closeSheet(); renderAll();
        setTimeout(() => placePieces(dates), 260); sound('tap');
      }
      sync();
      setTimeout(() => { try { ft.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 450);
    });
  }

  /* --- 1日の詳細エディタ --- */
  const isEmpty = t => !t.title && !t.subject && !t.pf && !t.pt && !t.memo && !t.minutes && !t.done;
  function dayPanel(t) {
    return `<div class="dp">
      <span class="lbl">教科</span><div class="chips">${Z.SUBJECTS.map(s => `<button class="chip ${t.subject === s ? 'on' : ''}" data-act="day-subj" data-id="${t.id}" data-v="${s}" data-s="${s}">${s}</button>`).join('')}</div>
      <span class="lbl">内容</span><textarea class="inp" rows="3" data-f="title" data-id="${t.id}" placeholder="やること（複数行OK）">${esc(t.title)}</textarea>
      <span class="lbl">ページ</span><div class="pgrow"><input class="inp" data-f="pf" data-id="${t.id}" inputmode="numeric" placeholder="開始" value="${esc(t.pf)}"><span>〜</span><input class="inp" data-f="pt" data-id="${t.id}" inputmode="numeric" placeholder="終了" value="${esc(t.pt)}"></div>
      <div class="two2"><div><span class="lbl">目安（分）</span><input class="inp" type="number" inputmode="numeric" data-f="minutes" data-id="${t.id}" value="${t.minutes || ''}"></div>
        <div><span class="lbl">日付を変える</span><input class="inp" type="date" data-f="date" data-id="${t.id}" value="${t.date}"></div></div>
      <span class="lbl">詳細メモ</span><textarea class="inp" rows="3" data-f="memo" data-id="${t.id}" placeholder="つまずきやすい所・やり方・振り返りなど">${esc(t.memo)}</textarea>
      <div class="dbtns"><button class="btn sm" data-act="day-up" data-id="${t.id}" aria-label="上へ">↑ 上へ</button><button class="btn sm" data-act="day-down" data-id="${t.id}" aria-label="下へ">↓ 下へ</button><button class="btn sm danger" data-act="day-del" data-id="${t.id}">削除</button></div></div>`;
  }
  function dayBody(k) {
    const f = fmtJP(k), list = tasksOn(k);
    const rows = list.map(t => {
      const open = ui.dayOpen === t.id;
      return `<div class="de ${open ? 'open' : ''} ${t.done ? 'done' : ''}" data-s="${esc(t.subject || '')}">
        <div class="dr1"><button class="chk" data-act="day-toggle" data-id="${t.id}" aria-label="完了">${IC.check}</button>
          <button class="dm" data-act="dexp" data-id="${t.id}"><span class="dt">${esc(ttl(t))}</span><span class="dmeta">${metaTags(t)}</span></button>
          <span class="cv">${open ? '▴' : '▾'}</span></div>${open ? dayPanel(t) : ''}</div>`;
    }).join('');
    return `<div class="grab"></div>
      <div class="sh-head"><div><div class="eyebrow">DAY · ${esc(Z.rokuyo(k))}</div><h3>${f.md}<small>${f.wd}曜日　·　${relLabel(k)}${list.length ? `　·　${list.filter(t => t.done).length}/${list.length} 完了` : ''}</small></h3></div><button class="x" data-act="close" aria-label="閉じる">✕</button></div>
      <div class="rows">${rows || '<div class="empty-day">この日はまだ白紙です。</div>'}</div>
      <button class="btn primary big" data-act="day-new" style="margin-top:14px">＋ この日に予定を足す</button>
      <button class="btn ghost big" data-act="open-add" data-date="${k}" style="min-height:48px;font-size:14px;margin-top:8px">複数まとめて・くり返しで書き込む</button>`;
  }
  function openDay(k) {
    const hadBefore = tasksOn(k).length > 0;
    ui.dayKey = k; ui.dayOpen = null; ui.dayMoved = new Set();
    ui.refreshDay = () => { const sh = $('#sheet'), y = sh.scrollTop; sh.innerHTML = dayBody(ui.dayKey); sh.scrollTop = y; };
    openSheet(dayBody(k), null, () => {
      ui.refreshDay = null;
      const before = S.tasks.length;
      S.tasks = S.tasks.filter(t => !isEmpty(t));
      if (S.tasks.length !== before) save();
      renderAll();
      const place = [...ui.dayMoved]; if (!hadBefore && tasksOn(k).length) place.push(k);
      ui.dayKey = null; ui.dayOpen = null;
      if (place.length) setTimeout(() => placePieces(place), 200);
    });
  }
  function applyField(el, commit) {
    const t = findTask(el.dataset.id); if (!t) return;
    const f = el.dataset.f, v = el.value;
    if (f === 'minutes') { const n = parseInt(v, 10); t.minutes = n > 0 ? n : null; }
    else if (f === 'date') { if (!commit || !v) return; t.date = v; ui.dayMoved && ui.dayMoved.add(v); }
    else if (f === 'title' || f === 'memo') t[f] = v;
    else t[f] = v.trim();
    touch(t);
    if (!commit) { saveSoon(); return; }
    save(); renderAll();
    if (f === 'date') { toast(fmtJP(t.date).md + 'へ移しました'); ui.dayOpen = null; if (ui.refreshDay) ui.refreshDay(); }
  }

  /* --- 目標 --- */
  function openGoal(bk) {
    openSheet(`<div class="grab"></div>
      <div class="sh-head"><div><div class="eyebrow">GOAL · ${dotted(bk)} — ${dotted(Z.addDays(bk, 20))}</div><h3>この3週間の目標</h3></div><button class="x" data-act="close" aria-label="閉じる">✕</button></div>
      <textarea class="inp" id="gt" rows="3" maxlength="120" style="margin-top:16px;min-height:110px" placeholder="例：期末テスト 5教科 平均80点">${esc(S.goals[bk] || '')}</textarea>
      <button class="btn primary big" id="gs" style="margin-top:16px">この目標で進む</button>`, sh => {
      $('#gs', sh).onclick = () => {
        const v = $('#gt', sh).value.trim();
        if (v) S.goals[bk] = v; else delete S.goals[bk];
        save(); closeSheet(); renderAll(); sound('snap'); FX.burst(window.innerWidth / 2, 130, { n: 22 });
      };
      setTimeout(() => { try { $('#gt', sh).focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 450);
    });
  }

  /* --- テーマ --- */
  function themeBody() {
    const auto = S.settings.theme === 'auto' || !THEME_BY_ID[S.settings.theme];
    const today = autoTheme(todayKey()), tomorrow = autoTheme(Z.addDays(todayKey(), 1));
    return `<div class="grab"></div>
      <div class="sh-head"><div><div class="eyebrow">THEME</div><h3>テーマ<small>色調を選ぶと、すぐ全体に反映されます</small></h3></div><button class="x" data-act="close" aria-label="閉じる">✕</button></div>
      <button class="tauto ${auto ? 'on' : ''}" data-act="theme" data-v="auto"><span class="dice">✦</span><span><div class="tt1">毎日おまかせ</div><div class="tt2">今日は「${today.name}」・明日は「${tomorrow.name}」。毎日ちがう色で、${THEMES.length}日で一巡します</div></span></button>
      <div class="tgrid">${THEMES.map(t => `<button class="tcard ${!auto && S.settings.theme === t.id ? 'on' : ''}" data-act="theme" data-v="${t.id}" style="--ca:${t.h1};--cb:${t.h2};--cs:${t.s}%;--cl:${t.l}%"><span class="nm">${t.name}</span><span class="en2">${t.en}</span></button>`).join('')}</div>`;
  }
  function openTheme() {
    ui.refreshTheme = () => { const sh = $('#sheet'), y = sh.scrollTop; sh.innerHTML = themeBody(); sh.scrollTop = y; };
    openSheet(themeBody(), null, () => { ui.refreshTheme = null; });
  }
  function setTheme(v, x, y) {
    S.settings.theme = v; save(); applyTheme(); BG.refresh(); sound('snap');
    FX.burst(x, y, { n: 22, power: 1 });
    renderSettings(); renderRoute(); if (ui.refreshTheme) ui.refreshTheme();
    toast(v === 'auto' ? '毎日おまかせ　—　今日は「' + THEME.name + '」' : 'テーマ　—　「' + THEME.name + '」');
  }

  /* ================= バックアップ（書き出し・復元ポイント・読み込み） ================= */
  const packJSON = () => JSON.stringify(Z.pack(S, VERSION));
  function loadSnaps() { try { return JSON.parse(localStorage.getItem(SNAPKEY)) || []; } catch (e) { return []; } }
  function addSnap(label) {
    if (!S.tasks.length && !Object.keys(S.goals).length) return;
    const arr = loadSnaps();
    arr.unshift({ id: uid(), at: Date.now(), label, n: S.tasks.length, json: packJSON() });
    while (arr.length > 8) arr.pop();
    for (let keep = arr.length; keep >= 1; keep--) {
      try { localStorage.setItem(SNAPKEY, JSON.stringify(arr.slice(0, keep))); return; } catch (e) { /* 容量不足なら古いものから減らす */ }
    }
  }
  function autoSnap() {
    const tk = todayKey();
    if (!loadSnaps().some(s => s.label === '自動' && Z.key(new Date(s.at)) === tk)) addSnap('自動');
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function shareOrSave(name, text, type) {
    try {
      const f = new File([text], name, { type });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'Zenith' }); return true; }
    } catch (e) { if (e && e.name === 'AbortError') return false; }
    download(name, text, type); return true;
  }
  async function copyText(text) { try { await navigator.clipboard.writeText(text); toast('コピーしました'); return true; } catch (e) { toast('コピーできませんでした。ファイル保存を使ってください'); return false; } }
  function markBackup() { S.lastBackup = Date.now(); save(); renderSettings(); }
  const stampName = ext => 'zenith-' + todayKey().replace(/-/g, '') + ext;
  const fmtAt = ms => { const d = new Date(ms); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + Z.pad(d.getHours()) + ':' + Z.pad(d.getMinutes()); };

  function applyState(st, mode) {
    addSnap('復元前');
    if (mode === 'merge') {
      const m = Z.mergeStates(S, st);
      S.tasks = m.tasks; S.goals = Object.assign({}, m.goals);
      toast(`統合しました（追加 ${m.added} 件・更新 ${m.updated} 件）`);
    } else {
      S = fillState(st);
      if (!S.started) S.started = todayKey();
      if (!S.anchor) S.anchor = Z.weekStart(S.started);
      toast('復元しました');
    }
    save(); ui.board = blockStart(todayKey()); ui.zoom = S.settings.zoom; ui.scrollToday = true;
    applyTheme(); applyFxClass(); BG.refresh(); renderAll();
  }

  function openBackup() {
    const snaps = loadSnaps();
    openSheet(`<div class="grab"></div>
      <div class="sh-head"><div><div class="eyebrow">BACKUP</div><h3>書き出し・バックアップ</h3><small style="color:var(--mute);font-size:13px">最後の書き出し：${agoLabel(S.lastBackup)}　·　予定 ${S.tasks.length} 件</small></div><button class="x" data-act="close" aria-label="閉じる">✕</button></div>
      <span class="lbl">完全バックアップ（JSON）</span>
      <p class="note" style="margin-top:0">予定・目標・設定をすべて含みます。将来のバージョンでも読み込め、何度書き出して読み込み直しても同じ内容に戻ります。</p>
      <div class="chips" style="margin-top:10px"><button class="btn primary sm" id="bj-save">保存・共有</button><button class="btn sm" id="bj-copy">コピー</button></div>
      <span class="lbl">航路テキスト</span>
      <p class="note" style="margin-top:0">読みやすい文章の形です。そのまま「読み込み」に貼り付ければ戻せます（メモ・完了も含みます）。</p>
      <div class="chips" style="margin-top:10px"><button class="btn sm" id="bt-save">保存・共有</button><button class="btn sm" id="bt-copy">コピー</button></div>
      <span class="lbl">復元ポイント（自動・この端末内）</span>
      <div class="rows" id="snaps">${snaps.length ? snaps.map(s => `<div class="drow"><div style="flex:1;min-width:0"><div style="font-weight:700">${esc(s.label)}　<span style="color:var(--mute);font-weight:600">${fmtAt(s.at)}</span></div><div style="font-size:12.5px;color:var(--mute)">予定 ${s.n} 件</div></div><button class="btn sm" data-act="snap-restore" data-id="${s.id}">戻す</button></div>`).join('') : '<div class="empty-day">まだありません。毎日1回、自動で作られます。</div>'}</div>
      <button class="btn ghost big" id="snap-now" style="min-height:48px;font-size:14px;margin-top:10px">いまの状態を復元ポイントに保存</button>
      <p class="note">復元ポイントはこの端末のブラウザ内にあります。端末の入れ替えや、ブラウザのデータ消去に備えて、ときどきファイルでも書き出してください。</p>`, sh => {
      $('#bj-save', sh).onclick = async () => { if (await shareOrSave(stampName('.json'), packJSON(), 'application/json')) { markBackup(); toast('書き出しました'); } };
      $('#bj-copy', sh).onclick = async () => { if (await copyText(packJSON())) markBackup(); };
      $('#bt-save', sh).onclick = async () => { if (await shareOrSave(stampName('.txt'), Z.exportText(S.tasks), 'text/plain')) { markBackup(); toast('書き出しました'); } };
      $('#bt-copy', sh).onclick = async () => { if (await copyText(Z.exportText(S.tasks))) markBackup(); };
      $('#snap-now', sh).onclick = () => { addSnap('手動'); toast('復元ポイントを保存しました'); openBackup(); };
    });
  }

  /* --- 読み込み・復元（JSON も 航路テキスト も自動判定） --- */
  function detect(text) {
    const s = String(text || '').trim();
    if (!s) return null;
    if (s[0] === '{') {
      try { const m = Z.migrate(JSON.parse(s)); return { kind: 'json', state: m.state, from: m.from, newer: m.newer }; }
      catch (e) { return { kind: 'bad', msg: e.message || '読み取れませんでした' }; }
    }
    const r = Z.parseRoute(s, todayKey());
    const have = new Set(S.tasks.map(t => t.date + '|' + t.title + '|' + (t.subject || '')));
    const items = r.items.filter(i => !have.has(i.date + '|' + i.title + '|' + (i.subject || '')));
    return { kind: 'text', items, dup: r.items.length - items.length, ignored: r.ignored };
  }
  function openImport() {
    openSheet(`<div class="grab"></div>
      <div class="sh-head"><div><div class="eyebrow">IMPORT</div><h3>読み込み・復元</h3></div><button class="x" data-act="close" aria-label="閉じる">✕</button></div>
      <p class="note">「航路」のテキスト、または書き出したバックアップ（JSON）を貼り付けるか、ファイルを選んでください。形式は自動で判定します。</p>
      <textarea class="inp" id="it" placeholder="12/15（火）&#10;数学　ワーク p.20〜25　30分&#10;英語：単語 50個&#10;※ 解の公式を使う&#10;&#10;12/16&#10;理科　計算問題 20分"></textarea>
      <label class="btn ghost sm" style="margin-top:10px;display:inline-flex">ファイルを選ぶ<input type="file" id="ifile" accept=".json,.txt,.csv,text/plain,application/json" hidden></label>
      <div class="found" id="ifound">貼り付けるとここに結果が出ます。</div>
      <div id="iact" style="margin-top:16px;display:grid;gap:10px"></div>`, sh => {
      const ta = $('#it', sh); let res = null;
      function update() {
        res = detect(ta.value); const box = $('#ifound', sh), act = $('#iact', sh); act.innerHTML = '';
        if (!res) { box.innerHTML = '貼り付けるとここに結果が出ます。'; return; }
        if (res.kind === 'bad') { box.innerHTML = '読み取れませんでした：' + esc(res.msg); return; }
        if (res.kind === 'json') {
          const n = res.state.tasks.length;
          box.innerHTML = `<b>バックアップ</b>を検出（予定 ${n} 件・目標 ${Object.keys(res.state.goals).length} 件）${res.from < Z.SCHEMA ? `<br>旧形式（schema ${res.from}）を最新に自動変換します。` : ''}${res.newer ? '<br><b>新しいバージョンのデータです。</b>読み取れる範囲で取り込みます。' : ''}`;
          act.innerHTML = '<button class="btn primary big" id="i-rep">いまのデータを置き換えて復元</button><button class="btn big" id="i-mrg">いまのデータに統合して取り込む</button><p class="note" style="margin:0">どちらも実行前に、いまの状態を復元ポイントとして自動保存します。</p>';
          $('#i-rep', sh).onclick = () => { if (confirm('いまのデータをバックアップの内容に置き換えます。よろしいですか？')) { closeSheet(); applyState(res.state, 'replace'); } };
          $('#i-mrg', sh).onclick = () => { closeSheet(); applyState(res.state, 'merge'); };
        } else {
          const days = [...new Set(res.items.map(i => i.date))].sort();
          box.innerHTML = res.items.length
            ? `<b>${res.items.length}</b> 件・<b>${days.length}</b> 日分を検出${res.dup ? `（登録済み ${res.dup} 件は除外）` : ''}${res.ignored ? `／読み取れなかった行 ${res.ignored}` : ''}<ul>${res.items.slice(0, 6).map(i => `<li>${fmtJP(i.date).md}　${i.subject ? esc(i.subject) + '｜' : ''}${esc(i.title)}${Z.fmtPages(i) ? ' ' + esc(Z.fmtPages(i)) : ''}${i.minutes ? '（' + i.minutes + '分）' : ''}</li>`).join('')}${res.items.length > 6 ? `<li>…ほか ${res.items.length - 6} 件</li>` : ''}</ul>`
            : (res.dup ? 'すべて登録済みでした。' : '読み取れる予定が見つかりません。日付（例：12/15）の行を入れてみてください。');
          if (res.items.length) {
            act.innerHTML = '<button class="btn primary big" id="i-go">航路に刻む</button>';
            $('#i-go', sh).onclick = () => {
              addSnap('読み込み前');
              for (const i of res.items) S.tasks.push(newTask(i.date, { title: i.title, subject: i.subject, minutes: i.minutes, pf: i.pf, pt: i.pt, memo: i.memo, done: i.done, doneAt: i.done ? Date.now() : null }));
              save(); const dates = res.items.map(i => i.date);
              closeSheet(); renderAll(); setTimeout(() => placePieces(dates), 260);
            };
          }
        }
      }
      ta.addEventListener('input', update);
      $('#ifile', sh).addEventListener('change', e => {
        const f = e.target.files && e.target.files[0]; if (!f) return;
        const rd = new FileReader(); rd.onload = () => { ta.value = String(rd.result || ''); update(); }; rd.readAsText(f);
      });
    });
  }

  /* ================= 画面切替・描画 ================= */
  function renderAll() { renderToday(); renderRoute(); renderLog(); renderSettings(); }
  function setTab(t, silent) {
    ui.tab = t;
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + t));
    $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    $('#main').scrollTop = 0;
    if (t === 'log') renderLog();
    if (t === 'route' && !silent && S.settings.mode === 'sheet') requestAnimationFrame(() => { const k = todayKey(); if (Z.diffDays(ui.board, k) >= 0 && Z.diffDays(ui.board, k) < 21) scrollToDay(k, false); });
    if (!silent) sound('tap');
  }

  /* ================= イベント ================= */
  function pt(e, el) {
    if (e && e.clientX) return [e.clientX, e.clientY];
    const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];
  }
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest('.btn'); if (!b) return;
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2;
    const s = document.createElement('span'); s.className = 'ripple';
    s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    b.appendChild(s); setTimeout(() => s.remove(), 650);
  });
  function moveTask(id, dir) {
    const t = findTask(id); if (!t) return;
    const same = S.tasks.filter(x => x.date === t.date), i = same.indexOf(t), j = i + dir;
    if (j < 0 || j >= same.length) return;
    const a = S.tasks.indexOf(same[i]), b = S.tasks.indexOf(same[j]);
    [S.tasks[a], S.tasks[b]] = [S.tasks[b], S.tasks[a]];
    save(); sound('tap'); renderAll(); if (ui.refreshDay) ui.refreshDay();
  }
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act, id = el.dataset.id;
    switch (act) {
      case 'tab': setTab(el.dataset.tab); break;
      case 'close': closeSheet(); break;
      case 'done': { const [x, y] = pt(e, el); e.stopPropagation(); toggleTask(id, x, y); break; }
      case 'move-today': { e.stopPropagation(); const t = findTask(id); if (t) { t.date = todayKey(); touch(t); save(); sound('snap'); renderAll(); toast('今日の航路に移しました'); } break; }
      case 'open-add': closeSheetThen(() => openAdd({ date: el.dataset.date })); break;
      case 'open-day': openDay(el.dataset.date); break;
      case 'edit-goal': openGoal(el.dataset.key); break;
      case 'mode': S.settings.mode = el.dataset.v; save(); sound('tap'); ui.scrollToday = true; renderRoute(); break;
      case 'board-prev': ui.board = Z.addDays(ui.board, -21); sound('tap'); renderRoute(); break;
      case 'board-next': ui.board = Z.addDays(ui.board, 21); sound('tap'); renderRoute(); break;
      case 'board-today': ui.board = blockStart(todayKey()); sound('tap'); ui.scrollToday = true; renderRoute(); break;
      case 'zoom-in': zoomTo(ui.zoom * 1.25); break;
      case 'zoom-out': zoomTo(ui.zoom / 1.25); break;
      case 'zoom-fit': zoomTo(fitZoom()); { const { ss } = sheetEls(); if (ss) ss.scrollTo({ left: 0, top: 0 }); } break;
      case 'zoom-today': { ui.board = blockStart(todayKey()); if ($('#ss')) { renderRoute(); } ui.scrollToday = false; sound('tap'); requestAnimationFrame(() => scrollToDay(todayKey(), true)); break; }
      case 'dexp': ui.dayOpen = ui.dayOpen === id ? null : id; if (ui.refreshDay) ui.refreshDay(); break;
      case 'day-new': {
        const t = newTask(ui.dayKey); S.tasks.push(t); ui.dayOpen = t.id; sound('tap');
        if (ui.refreshDay) ui.refreshDay();
        setTimeout(() => { const ta = $('#sheet [data-f="title"]'); if (ta) ta.focus(); }, 60); break;
      }
      case 'day-toggle': {
        const t = findTask(id); if (!t) break;
        t.done = !t.done; t.doneAt = t.done ? Date.now() : null; touch(t); save();
        if (t.done) { const [x, y] = pt(e, el); FX.burst(x, y, { n: 18 }); sound('tick'); }
        renderAll(); if (ui.refreshDay) ui.refreshDay(); break;
      }
      case 'day-subj': { const t = findTask(id); if (t) { t.subject = t.subject === el.dataset.v ? null : el.dataset.v; touch(t); save(); sound('tap'); renderAll(); if (ui.refreshDay) ui.refreshDay(); } break; }
      case 'day-del': S.tasks = S.tasks.filter(t => t.id !== id); ui.dayOpen = null; save(); sound('tap'); renderAll(); if (ui.refreshDay) ui.refreshDay(); break;
      case 'day-up': moveTask(id, -1); break;
      case 'day-down': moveTask(id, 1); break;
      case 'toggle-sound': S.settings.sound = !S.settings.sound; save(); if (S.settings.sound) sound('tick'); renderSettings(); break;
      case 'fx': S.settings.fx = +el.dataset.v; save(); applyFxClass(); BG.refresh(); renderSettings(); if (S.settings.fx) FX.burst(window.innerWidth / 2, window.innerHeight / 2, { n: 24 }); break;
      case 'open-theme': openTheme(); break;
      case 'theme': { const [x, y] = pt(e, el); setTheme(el.dataset.v, x, y); break; }
      case 'open-import': openImport(); break;
      case 'open-backup': openBackup(); break;
      case 'snap-restore': {
        const s = loadSnaps().find(x => x.id === id); if (!s) break;
        if (!confirm(fmtAt(s.at) + ' の状態（予定 ' + s.n + ' 件）に戻します。いまの状態は復元ポイントに残します。よろしいですか？')) break;
        try { const st = Z.migrate(JSON.parse(s.json)).state; closeSheet(); applyState(st, 'replace'); } catch (err) { toast('復元できませんでした'); }
        break;
      }
      case 'wipe':
        if (confirm('すべての予定と記録を消去します。よろしいですか？\n（消去前の状態は「復元ポイント」に残ります）')) {
          addSnap('消去前'); const keep = loadSnaps();
          S = blank(); S.started = todayKey(); S.anchor = Z.weekStart(S.started); save();
          try { localStorage.setItem(SNAPKEY, JSON.stringify(keep)); } catch (e) { /* noop */ }
          ui.board = blockStart(todayKey()); applyTheme(); applyFxClass(); renderAll(); toast('消去しました');
        } break;
    }
  });
  function closeSheetThen(fn) { if (document.body.classList.contains('sheet-open')) { closeSheet(); setTimeout(fn, 380); } else fn(); }
  document.addEventListener('input', e => { const el = e.target; if (el.dataset && el.dataset.f) applyField(el, false); });
  document.addEventListener('change', e => {
    const el = e.target; if (!el.dataset) return;
    if (el.dataset.f) applyField(el, true);
    else if (el.dataset.f2 === 'anchor' && el.value) {
      S.anchor = Z.weekStart(el.value); ui.board = blockStart(todayKey()); ui.scrollToday = true; save(); renderAll();
      toast('シートの開始日を ' + dotted(S.anchor) + ' にしました');
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSheet();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('dcell')) { e.preventDefault(); openDay(e.target.dataset.date); }
  });
  window.addEventListener('pagehide', () => { clearTimeout(saveT); save(); });

  /* ================= 起動 ================= */
  function boot() {
    applyFxClass(); renderAll(); autoSnap();
    let cur = todayKey();
    const tick = () => {
      const k = todayKey();
      if (k !== cur) { cur = k; applyTheme(); BG.refresh(); ui.board = blockStart(k); ui.scrollToday = true; renderAll(); autoSnap(); }
    };
    setInterval(tick, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); else { clearTimeout(saveT); save(); } });
    if (S.settings.theme === 'auto' && S.settings.themeSeen !== todayKey()) {
      S.settings.themeSeen = todayKey(); saveSoon();
      setTimeout(() => toast('今日のテーマ　—　「' + THEME.name + '」'), 1400);
    }
    if (S.tasks.length >= 5 && Date.now() - (S.lastBackup || 0) > 7 * 86400000) setTimeout(() => toast('バックアップから7日以上たっています（設定 → 書き出し）'), 2500);
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => { });
  }
  boot();
  window.__zenith = { S: () => S, ui, THEMES, autoTheme, setTheme, renderAll, placePieces, openAdd, openDay, finale, toggleTask, applyState, detect };
})();
