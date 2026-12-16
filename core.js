/* Zenith core — 日付・六曜・「航路」テキスト解析/書き出し・データ移行・統合・集計。ブラウザ / Node 両対応（テスト用） */
(function (root) {
  'use strict';

  const SCHEMA = 2;
  const pad = n => String(n).padStart(2, '0');
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  const SUBJECTS = ['国語', '数学', '英語', '理科', '社会', 'その他'];
  const ALIAS = {
    古文: '国語', 漢文: '国語', 現代文: '国語', 漢字: '国語',
    地理: '社会', 歴史: '社会', 公民: '社会',
    物理: '理科', 化学: '理科', 生物: '理科', 地学: '理科',
    英単語: '英語', 英文法: '英語',
    音楽: 'その他', 美術: 'その他', 技術: 'その他', 家庭: 'その他', 体育: 'その他', 保健体育: 'その他'
  };

  /* ---------- 日付 ---------- */
  function key(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
  function addDays(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return key(d); }
  function dayNum(k) { const [y, m, d] = k.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); }
  function diffDays(a, b) { return dayNum(b) - dayNum(a); }
  function weekday(k) { return parseKey(k).getDay(); }
  function weekStart(k) { return addDays(k, -((weekday(k) + 6) % 7)); } // 月曜始まり
  function validYMD(y, m, d) {
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }
  /** 3週間シートの開始日（anchor から21日単位） */
  function blockStart(anchor, k) { return addDays(anchor, 21 * Math.floor(diffDays(anchor, k) / 21)); }

  /* ---------- 六曜（旧暦計算：新月 + 中気） ---------- */
  const ROKUYO = ['大安', '赤口', '先勝', '友引', '先負', '仏滅'];
  const RAD = Math.PI / 180;
  function newMoonJDE(k) {
    const T = k / 1236.85, T2 = T * T, T3 = T2 * T, T4 = T3 * T;
    let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
    const E = 1 - 0.002516 * T - 0.0000074 * T2;
    const M = (2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3) * RAD;
    const Mp = (201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4) * RAD;
    const F = (160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4) * RAD;
    const Om = (124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3) * RAD;
    const s = Math.sin;
    jde += -0.4072 * s(Mp) + 0.17241 * E * s(M) + 0.01608 * s(2 * Mp) + 0.01039 * s(2 * F)
      + 0.00739 * E * s(Mp - M) - 0.00514 * E * s(Mp + M) + 0.00208 * E * E * s(2 * M)
      - 0.00111 * s(Mp - 2 * F) - 0.00057 * s(Mp + 2 * F) + 0.00056 * E * s(2 * Mp + M)
      - 0.00042 * s(3 * Mp) + 0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F)
      - 0.00024 * E * s(2 * Mp - M) - 0.00017 * s(Om) - 0.00007 * s(Mp + 2 * M)
      + 0.00004 * s(2 * Mp - 2 * F) + 0.00004 * s(3 * M) + 0.00003 * s(Mp + M - 2 * F)
      + 0.00003 * s(2 * Mp + 2 * F) - 0.00003 * s(Mp + M + 2 * F) + 0.00003 * s(Mp - M + 2 * F)
      - 0.00002 * s(Mp - M - 2 * F) - 0.00002 * s(3 * Mp + M) + 0.00002 * s(4 * Mp);
    return jde;
  }
  /** 新月の「日本時間での日付」（1970-01-01からの日数） */
  function newMoonDayJST(k) { return Math.floor(newMoonJDE(k) - 69 / 86400 - 2440587.5 + 9 / 24); }
  function sunLong(jd) {
    const T = (jd - 2451545) / 36525;
    const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
    const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * RAD;
    const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
    const l = L0 + C - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * T) * RAD);
    return ((l % 360) + 360) % 360;
  }
  const sunAtJSTMidnight = dn => sunLong(dn + 2440587.5 - 9 / 24);
  function lunar(k) {
    const dn = dayNum(k), [y, m] = k.split('-').map(Number);
    const approx = Math.floor(((y + (m - 1) / 12) - 2000) * 12.3685);
    const st = [];
    for (let kk = approx - 3; kk <= approx + 3; kk++) st.push(newMoonDayJST(kk));
    let i = 1;
    while (i < st.length - 2 && st[i + 1] <= dn) i++;
    function monthNo(j) {
      const a = sunAtJSTMidnight(st[j]), b = sunAtJSTMidnight(st[j + 1]);
      if (Math.floor(a / 30) !== Math.floor(b / 30)) {
        const mm = Math.floor(b / 30) * 30;
        return { n: ((mm / 30 + 1) % 12) + 1, leap: false };
      }
      const p = monthNo(j - 1);
      return { n: p.n, leap: true };
    }
    const mo = monthNo(i);
    return { month: mo.n, leap: mo.leap, day: dn - st[i] + 1 };
  }
  const _rk = {};
  function rokuyo(k) {
    if (_rk[k]) return _rk[k];
    const l = lunar(k);
    return (_rk[k] = ROKUYO[(l.month + l.day) % 6]);
  }

  /* ---------- ページ表記 ---------- */
  function fmtPages(t) {
    const a = String(t.pf == null ? '' : t.pf).trim(), b = String(t.pt == null ? '' : t.pt).trim();
    if (a && b) return 'p.' + a + '〜' + b;
    if (a) return 'p.' + a;
    if (b) return '〜p.' + b;
    return '';
  }

  /* ---------- くり返し展開 ---------- */
  function expandDates(start, mode, until) {
    if (mode === 'once' || !until || until < start) return [start];
    const out = [];
    const w0 = weekday(start);
    for (let i = 0; i <= 120; i++) {
      const k = addDays(start, i);
      if (k > until) break;
      const w = weekday(k);
      if (mode === 'daily' || (mode === 'weekdays' && w >= 1 && w <= 5) || (mode === 'weekly' && w === w0)) out.push(k);
    }
    return out.length ? out : [start];
  }

  /* ---------- 「航路」テキストの解析 ---------- */
  const SUBJ_TOKENS = SUBJECTS.concat(Object.keys(ALIAS)).sort((a, b) => b.length - a.length);
  const SUBJ_ALT = SUBJ_TOKENS.join('|');
  const SUBJ_BRACKET = new RegExp('^[【\\[［]\\s*(' + SUBJ_ALT + ')\\s*[】\\]］]\\s*');
  const SUBJ_SEP = new RegExp('^(' + SUBJ_ALT + ')\\s*[:：、,，\\t／/|｜ ]\\s*');
  const WDPART = '(?:\\s*[\\(（][日月火水木金土][\\)）]|\\s*[日月火水木金土]曜日?)?';
  const SEPTAIL = '[\\s:：,，、\\-–—\\t]*';
  const RE_FULL = new RegExp('^(\\d{4})[\\/\\-.年]\\s*(\\d{1,2})\\s*[\\/\\-.月]\\s*(\\d{1,2})\\s*日?' + WDPART + SEPTAIL);
  const RE_MD = new RegExp('^(\\d{1,2})\\s*[\\/月]\\s*(\\d{1,2})\\s*日?' + WDPART + SEPTAIL);
  const RE_REL = new RegExp('^(今日|明日|明後日|あさって)' + WDPART + SEPTAIL);
  const RE_PG1 = /(^|[\s(（])(?:[pPｐＰ]\.?|ページ[:：]?)\s*(\d{1,4})(?:\s*[〜~～\-–ー]\s*(\d{1,4}))?(?!\d)/;
  const RE_PG2 = /(\d{1,4})\s*[〜~～\-–ー]\s*(\d{1,4})\s*(?:ページ|頁)/;
  const RE_PG3 = /(\d{1,4})\s*(?:ページ|頁)/;

  function matchDate(line, today) {
    let m = RE_FULL.exec(line);
    if (m) {
      const y = +m[1], mo = +m[2], d = +m[3];
      if (!validYMD(y, mo, d)) return null;
      return { date: y + '-' + pad(mo) + '-' + pad(d), rest: line.slice(m[0].length).trim() };
    }
    m = RE_MD.exec(line);
    if (m) {
      const mo = +m[1], d = +m[2];
      let y = parseKey(today).getFullYear();
      if (!validYMD(y, mo, d)) return null;
      let k = y + '-' + pad(mo) + '-' + pad(d);
      if (diffDays(k, today) > 180) { y += 1; if (!validYMD(y, mo, d)) return null; k = y + '-' + pad(mo) + '-' + pad(d); }
      return { date: k, rest: line.slice(m[0].length).trim() };
    }
    m = RE_REL.exec(line);
    if (m) {
      const off = { 今日: 0, 明日: 1, 明後日: 2, あさって: 2 }[m[1]];
      return { date: addDays(today, off), rest: line.slice(m[0].length).trim() };
    }
    return null;
  }

  function parseItem(body) {
    let title = body.trim();
    let subject = null;
    const m = SUBJ_BRACKET.exec(title) || SUBJ_SEP.exec(title);
    if (m) {
      const tok = m[1];
      title = title.slice(m[0].length);
      if (SUBJECTS.includes(tok)) subject = tok;
      else { subject = ALIAS[tok]; title = tok + ' ' + title; }
    } else if (SUBJECTS.includes(title)) { subject = title; title = ''; }
    else if (ALIAS[title]) { subject = ALIAS[title]; }
    let pf = '', pt = '', mm;
    if ((mm = RE_PG1.exec(title))) { pf = mm[2]; pt = mm[3] || ''; title = title.replace(RE_PG1, ' '); }
    else if ((mm = RE_PG2.exec(title))) { pf = mm[1]; pt = mm[2]; title = title.replace(RE_PG2, ' '); }
    else if ((mm = RE_PG3.exec(title))) { pf = mm[1]; title = title.replace(RE_PG3, ' '); }
    title = title.replace(/[\(（]\s*[\)）]/g, ' ');
    let minutes = null;
    title = title.replace(/[\(（]?\s*(\d{1,3})\s*分(?:間)?(?!の)\s*[\)）]?/, (_, a) => { minutes = +a; return ' '; });
    if (minutes === null) {
      title = title.replace(/[\(（]?\s*(\d(?:\.\d)?)\s*時間\s*[\)）]?/, (_, a) => { minutes = Math.round(parseFloat(a) * 60); return ' '; });
    }
    title = title.replace(/\s+/g, ' ').replace(/^[\s:：,，、\-–—・]+|[\s,，、]+$/g, '').trim();
    return { title, subject, minutes, pf, pt };
  }

  function parseRoute(text, today) {
    const items = [];
    let cur = null, ignored = 0, last = null;
    for (const raw of String(text || '').split(/\r?\n/)) {
      let line = raw.replace(/　/g, ' ').trim();
      if (!line) continue;
      if (/^※/.test(line)) { // 直前の予定の詳細メモ
        if (last) last.memo = (last.memo ? last.memo + '\n' : '') + line.replace(/^※\s*/, '').trim();
        continue;
      }
      const done = /^[\s\-・•*●○▶▷■□☐]*(\[[xX]\]|☑|✓|✔)/.test(line);
      const hashed = /^#/.test(line);
      line = line.replace(/^[\s\-・•*●○▶▷■□☐☑✓✔>＞#]+/, '').replace(/^\[[ xX]?\]\s*/, '').trim();
      if (/^[【\[［](\d|今日|明日|明後日|あさって)/.test(line)) line = line.replace(/^[【\[［]/, '').replace(/[】\]］]/, ' ').trim();
      const m = matchDate(line, today);
      if (hashed && !m) continue; // コメント行
      let body = line;
      if (m) { cur = m.date; body = m.rest; }
      if (!body) continue;
      if (!cur) { ignored++; continue; }
      const it = parseItem(body);
      if (it.title || it.subject || it.pf) {
        last = { date: cur, title: it.title, subject: it.subject, minutes: it.minutes, pf: it.pf, pt: it.pt, done, memo: '' };
        items.push(last);
      } else ignored++;
    }
    return { items, ignored };
  }

  /** 読み込み形式と同じ「航路テキスト」で書き出す（書き出し→読み込みで往復できる） */
  function exportText(tasks) {
    const by = {};
    for (const t of tasks) (by[t.date] || (by[t.date] = [])).push(t);
    const dates = Object.keys(by).sort();
    const lines = ['# 航路 — Zenith 書き出し（このテキストはそのまま読み込めます）'];
    for (const k of dates) {
      lines.push('', k + '（' + WD[weekday(k)] + '）');
      for (const t of by[k]) {
        let s = (t.done ? '[x] ' : '[ ] ') + (t.subject ? t.subject + '：' : '');
        s += String(t.title || '').replace(/\s*\n\s*/g, ' ／ ');
        const pg = fmtPages(t); if (pg) s += ' ' + pg;
        if (t.minutes) s += ' ' + t.minutes + '分';
        lines.push(s.replace(/：\s+/, '：').trimEnd());
        if (t.memo) for (const ml of String(t.memo).split('\n')) lines.push('※ ' + ml);
      }
    }
    return lines.join('\n') + '\n';
  }

  /* ---------- データ移行・バックアップ形式 ---------- */
  let _idc = 0;
  function makeId() { return 't' + Date.now().toString(36) + (_idc++).toString(36) + Math.random().toString(36).slice(2, 6); }
  /** どの版のデータ（旧localStorage / 旧書き出し / 新書き出し）も最新の形に直す。未知のフィールドは保持する */
  function migrate(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('データの形式が正しくありません');
    let d = raw, from = 1;
    if (raw.format === 'zenith-backup' && raw.data) { d = raw.data; from = raw.schema || SCHEMA; }
    else if (typeof raw.schema === 'number') from = raw.schema;
    if (!Array.isArray(d.tasks)) throw new Error('予定データが見つかりません');
    const out = Object.assign({}, d);
    out.tasks = d.tasks
      .filter(t => t && typeof t === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(t.date || ''))
      .map(t => {
        const o = Object.assign({ id: makeId(), title: '', subject: null, minutes: null, pf: '', pt: '', memo: '', done: false, doneAt: null, created: 0, updated: 0 }, t);
        o.title = String(o.title == null ? '' : o.title);
        o.done = !!o.done;
        return o;
      });
    out.goals = Object.assign({}, d.goals || {});
    out.settings = Object.assign({}, d.settings || {});
    out.started = d.started || null;
    out.anchor = d.anchor || (out.started ? weekStart(out.started) : null);
    out.lastBackup = d.lastBackup || 0;
    out.schema = SCHEMA;
    return { state: out, from, newer: from > SCHEMA };
  }
  function pack(state, appVersion) {
    return { format: 'zenith-backup', schema: SCHEMA, app: 'zenith', appVersion: appVersion || '', exportedAt: new Date().toISOString(), data: Object.assign({}, state, { schema: SCHEMA }) };
  }
  /** 統合：同じIDは更新日時の新しい方を採用。追加分は末尾に並ぶ */
  function mergeStates(a, b) {
    const m = new Map(a.tasks.map(t => [t.id, t]));
    let added = 0, updated = 0;
    for (const t of b.tasks) {
      const o = m.get(t.id);
      if (!o) { m.set(t.id, t); added++; }
      else if ((t.updated || 0) > (o.updated || 0)) { m.set(t.id, Object.assign({}, o, t)); updated++; }
    }
    return { tasks: Array.from(m.values()), goals: Object.assign({}, b.goals, a.goals), added, updated };
  }

  /* ---------- 集計 ---------- */
  function dayMap(tasks) {
    const m = {};
    for (const t of tasks) {
      const d = m[t.date] || (m[t.date] = { total: 0, done: 0 });
      d.total++; if (t.done) d.done++;
    }
    return m;
  }
  function calcStreak(tasks, today) {
    const m = dayMap(tasks);
    const dates = Object.keys(m).sort();
    if (!dates.length) return 0;
    const first = dates[0];
    let s = 0, k = today;
    while (k >= first) {
      const d = m[k];
      if (d) {
        if (d.done === d.total) s++;
        else if (k !== today) break;
      }
      k = addDays(k, -1);
    }
    return s;
  }
  const RANKS = [
    [0, '見習い水夫'], [10, '航海士'], [30, '一等航海士'], [70, '副船長'],
    [130, '船長'], [220, '提督'], [350, '星読み'], [500, '天頂の航海者']
  ];
  function rankInfo(total) {
    let idx = 0;
    for (let i = 0; i < RANKS.length; i++) if (total >= RANKS[i][0]) idx = i;
    const cur = RANKS[idx], next = RANKS[idx + 1] || null;
    return {
      idx, name: cur[1], next: next ? next[1] : null,
      need: next ? next[0] - total : 0,
      progress: next ? (total - cur[0]) / (next[0] - cur[0]) : 1
    };
  }

  const api = {
    SCHEMA, pad, WD, SUBJECTS, key, parseKey, addDays, diffDays, dayNum, weekday, weekStart, blockStart,
    rokuyo, lunar, fmtPages, expandDates, parseRoute, parseItem, exportText,
    makeId, migrate, pack, mergeStates, dayMap, calcStreak, RANKS, rankInfo
  };
  root.ZCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
