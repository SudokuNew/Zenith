const assert = require('assert');
const Z = require('../core.js');
const T = '2026-12-14';

// 日付
assert.strictEqual(Z.addDays('2026-12-31', 1), '2027-01-01');
assert.strictEqual(Z.diffDays('2026-12-14', '2026-12-25'), 11);
assert.strictEqual(Z.weekStart('2026-12-16'), '2026-12-14');
assert.strictEqual(Z.weekStart('2026-12-20'), '2026-12-14');
assert.strictEqual(Z.blockStart('2026-12-14', '2027-01-03'), '2026-12-14');
assert.strictEqual(Z.blockStart('2026-12-14', '2027-01-04'), '2027-01-04');
assert.strictEqual(Z.blockStart('2026-12-14', '2026-12-10'), '2026-11-23');

// 六曜：航路シートPDF（2026.12.14〜2027.01.03）に印刷されている21日分と一致すること
const PDF = ['仏滅','大安','赤口','先勝','友引','先負','仏滅','大安','赤口','先勝','友引','先負','仏滅','大安','赤口','先勝','友引','先負','仏滅','大安','赤口'];
PDF.forEach((r, i) => assert.strictEqual(Z.rokuyo(Z.addDays('2026-12-14', i)), r, 'rokuyo ' + Z.addDays('2026-12-14', i)));
// 旧暦の既知日：2026-02-17 は旧暦元日(先勝)、2025-01-29 は旧暦元日(先勝)
assert.strictEqual(Z.rokuyo('2026-02-17'), '先勝');
assert.strictEqual(Z.rokuyo('2025-01-29'), '先勝');
assert.deepStrictEqual(Z.lunar('2025-07-24'), { month: 6, leap: false, day: 30 }); // 旧暦6月30日
assert.deepStrictEqual(Z.lunar('2025-07-25'), { month: 6, leap: true, day: 1 });   // 閏6月1日（2025年は閏6月）

// くり返し
assert.deepStrictEqual(Z.expandDates('2026-12-15', 'once', null), ['2026-12-15']);
assert.strictEqual(Z.expandDates('2026-12-15', 'daily', '2026-12-21').length, 7);
assert.strictEqual(Z.expandDates('2026-12-14', 'weekdays', '2026-12-20').length, 5);
assert.deepStrictEqual(Z.expandDates('2026-12-14', 'weekly', '2026-12-30'), ['2026-12-14', '2026-12-21', '2026-12-28']);

// 航路テキスト解析（ページ・分・教科）
let r = Z.parseRoute('12/15（火）\n数学　ワーク p.20〜25　30分\n- 英語：単語 50個\n\n12/16\n理科 計算問題 (20分)\n【社会】歴史 第3章', T);
assert.strictEqual(r.items.length, 4);
assert.deepStrictEqual(r.items[0], { date: '2026-12-15', title: 'ワーク', subject: '数学', minutes: 30, pf: '20', pt: '25', done: false, memo: '' });
assert.strictEqual(r.items[1].title, '単語 50個');
assert.strictEqual(r.items[2].minutes, 20);
assert.strictEqual(r.items[3].subject, '社会');
assert.strictEqual(r.items[3].title, '歴史 第3章');

// ページの各種書き方
const pg = s => { const i = Z.parseItem(s); return [i.title, i.pf, i.pt]; };
assert.deepStrictEqual(pg('ワーク P.5'), ['ワーク', '5', '']);
assert.deepStrictEqual(pg('教科書 20〜25ページ'), ['教科書', '20', '25']);
assert.deepStrictEqual(pg('数学 p20-25'), ['', '20', '25']);
assert.deepStrictEqual(pg('step 3 の復習'), ['step 3 の復習', '', '']);

// 1行形式・年またぎ・相対日付・CSV・教科だけ
r = Z.parseRoute('1/5 国語 漢字 テスト対策\n2027-01-06\t数学\tワーク\n明日 英語 長文 1時間\n2026-12-17,理科,実験まとめ\n12/18 社会', T);
assert.strictEqual(r.items[0].date, '2027-01-05');
assert.strictEqual(r.items[1].date, '2027-01-06');
assert.strictEqual(r.items[1].title, 'ワーク');
assert.strictEqual(r.items[2].date, '2026-12-15');
assert.strictEqual(r.items[2].minutes, 60);
assert.strictEqual(r.items[3].title, '実験まとめ');
assert.deepStrictEqual([r.items[4].subject, r.items[4].title], ['社会', '']);

// 分数の誤検出なし・日付なし行は無視・コメント行は無視
r = Z.parseRoute('# コメント\n先頭の行\n12/20 数学 3分の1の計算', T);
assert.strictEqual(r.ignored, 1);
assert.strictEqual(r.items[0].minutes, null);
assert.ok(r.items[0].title.includes('3分の1'));

// 往復：書き出した航路テキストをそのまま読み込める
const tasks = [
  { id: 'a', date: '2026-12-15', title: '二次方程式 ワーク', subject: '数学', minutes: 30, pf: '20', pt: '25', done: true, memo: '解の公式を使う\n途中式を書く' },
  { id: 'b', date: '2026-12-15', title: '単語50個', subject: '英語', minutes: null, pf: '', pt: '', done: false, memo: '' },
  { id: 'c', date: '2026-12-16', title: '', subject: 'その他', minutes: null, pf: '3', pt: '', done: false, memo: '' },
  { id: 'd', date: '2027-01-02', title: '自由学習', subject: null, minutes: 45, pf: '', pt: '', done: false, memo: '' }
];
const txt = Z.exportText(tasks);
const back = Z.parseRoute(txt, '2026-12-14');
assert.strictEqual(back.ignored, 0);
assert.strictEqual(back.items.length, 4);
tasks.forEach((t, i) => {
  const b = back.items[i];
  ['date', 'title', 'subject', 'minutes', 'pf', 'pt', 'done'].forEach(f => assert.deepStrictEqual(b[f], t[f] === '' && f !== 'title' ? '' : t[f], f + ' #' + i));
});
assert.strictEqual(back.items[0].memo, '解の公式を使う\n途中式を書く');

// データ移行：旧版（v1）の localStorage / 旧書き出し / 新書き出し を読める
const v1 = { tasks: [{ id: 'x', date: '2026-12-15', title: 'old', subject: '数学', minutes: 20, done: true }], settings: { sound: false }, started: '2026-12-15' };
let m = Z.migrate(v1);
assert.strictEqual(m.state.schema, 2);
assert.strictEqual(m.from, 1);
assert.strictEqual(m.state.tasks[0].pf, '');
assert.strictEqual(m.state.anchor, '2026-12-14');
assert.strictEqual(m.state.settings.sound, false);
const v1b = { app: 'zenith', version: '1.0.0', exported: 'x', tasks: v1.tasks, settings: {}, started: '2026-12-15' };
assert.strictEqual(Z.migrate(v1b).state.tasks.length, 1);
// 新書き出し → 取り込み で完全一致（未知のフィールドも保持）
const st = Object.assign({}, m.state, { futureField: { a: 1 } });
st.tasks[0].extraTaskField = 'keep';
const packed = JSON.parse(JSON.stringify(Z.pack(st, '1.1.0')));
assert.strictEqual(packed.format, 'zenith-backup');
const again = Z.migrate(packed);
assert.deepStrictEqual(again.state.futureField, { a: 1 });
assert.strictEqual(again.state.tasks[0].extraTaskField, 'keep');
assert.deepStrictEqual(Z.migrate(JSON.parse(JSON.stringify(Z.pack(again.state, '1.1.0')))).state, again.state); // 何度往復しても同じ
// 将来の版は警告フラグ
assert.strictEqual(Z.migrate({ format: 'zenith-backup', schema: 9, data: { tasks: [] } }).newer, true);
assert.throws(() => Z.migrate({ nope: 1 }));
assert.throws(() => Z.migrate(null));

// 統合
const A = { tasks: [{ id: '1', title: 'a', updated: 5 }, { id: '2', title: 'b', updated: 1 }], goals: { g: 'A' } };
const B = { tasks: [{ id: '2', title: 'b2', updated: 9 }, { id: '3', title: 'c', updated: 1 }], goals: { g: 'B', h: 'H' } };
const mg = Z.mergeStates(A, B);
assert.deepStrictEqual(mg.tasks.map(t => t.title), ['a', 'b2', 'c']);
assert.strictEqual(mg.added, 1); assert.strictEqual(mg.updated, 1);
assert.deepStrictEqual(mg.goals, { g: 'A', h: 'H' });

// 連続日数
const mk = (date, done) => ({ id: date + done, date, title: 'x', done });
assert.strictEqual(Z.calcStreak([mk('2026-12-12', true), mk('2026-12-13', true), mk('2026-12-14', false)], T), 2);
assert.strictEqual(Z.calcStreak([mk('2026-12-12', true), mk('2026-12-13', false), mk('2026-12-14', true)], T), 1);
assert.strictEqual(Z.calcStreak([], T), 0);

// 称号・ページ表記
assert.strictEqual(Z.rankInfo(0).name, '見習い水夫');
assert.strictEqual(Z.rankInfo(10).name, '航海士');
assert.strictEqual(Z.rankInfo(9999).next, null);
assert.strictEqual(Z.fmtPages({ pf: '20', pt: '25' }), 'p.20〜25');
assert.strictEqual(Z.fmtPages({ pf: '20', pt: '' }), 'p.20');
assert.strictEqual(Z.fmtPages({}), '');
console.log('core tests passed');
