// 白川Farm「繁殖」— 検診リスト・妊娠鑑定／繁殖検診の所見・発情／処置・ET の一覧。
//
// 所見の入れ方は、前の検診アプリ（webapp_kenshin）をそのまま移したもの。送り先だけが GAS から箱（input_repro）に変わった。
//   * 打った瞬間に**スマホの中に**書く（localStorage）。送るのはそのあと。牛舎は電波が切れる。送れなくても入力は消えない
//   * 押しても画面が飛ばない。押した欄のボタンの色だけ塗り替え、出し入れが要るとき（watch している欄が動いたとき）だけ組み直す
//   * ハンドラは入れ物に onclick で1本だけ（addEventListener だと描き直すたびに増え、1回が2回になる）
//   * 卵巣は左右それぞれ1語（Cl / F / Cl+F …）。現場のメモ「LCl RF」の形のまま押せる
// 箱の決まり: 書けるのは牧場の人だけ・直せるのは自分が入れた行だけ・消せない（取り消しは deleted の印）。
// 1件は「牛×日×種類」で1つ。id はスマホが作るので、送り直しても二重にならない。
// PC が毎朝 import_box.py で farm.db に入れる（所見は repro_exam、発情・処置は repro_event）。
// app.js より先に読み込まれる。window.Farm（app.js の道具）は画面を出すときに初めて触る。

(function () {
  'use strict';

  var F = null;                       // app.js の道具（show で受け取る）
  // 白川の牧場の番号（TAF の生産者コード）。佐藤さんのアカウントは藤本・佐藤の牧場（繁殖フィールド）にも入るので、
  // 送り先と読む入力をここで白川に固定する（2026-12-05。前は「入っている牧場の1つめ」だった）
  var HOME_FARM = '00040039';
  var STORE = 'farm.inputs.v1';       // まだ送れていない／送った入力の控え

  // ---------- 入れるもの（検診アプリと同じ。項目の名前は farm.db の repro_exam の列と同じ） ----------
  // 卵巣は片側に黄体・卵胞が2個以上あることがある（2026-11-11 本人）。1個ずつ足して、それぞれ mm を入れる。
  // 箱には「CL15・F12・F10」の1つの文字で入れる（本人のメモ「LCl RF」と同じ並び。farm.db の列は ov_left / ov_right のまま）
  var OVT = ['CL', 'F', 'F嚢腫', 'CL嚢腫', '静止'];
  // よく使う大きさ（2026-11-11 本人）: F は 5〜15mm、CL は 18〜28mm をボタンで。ほかは 5〜30 の残りを選ぶ。
  // 嚢腫（F嚢腫・CL嚢腫）は大きさを書かない
  function mmMain(t) {
    var lo = t === 'CL' ? 18 : 5, hi = t === 'CL' ? 28 : 15, a = [];
    for (var n = lo; n <= hi; n++) a.push(n);
    return a;
  }
  function mmRest(t) {
    var main = mmMain(t), a = [];
    for (var n = 5; n <= 30; n++) if (main.indexOf(n) < 0) a.push(n);
    return a;
  }
  function noSize(t) { return /嚢腫/.test(t); }
  function parseOv(v) {
    return String(v || '').split('・').filter(Boolean).map(function (x) {
      var m = /^(CL嚢腫|F嚢腫|CL|F|静止)(\d+)?$/.exec(x);
      return m ? { t: m[1], mm: m[2] ? Number(m[2]) : null } : { t: x, mm: null };   // 前の書き方（Cl+F など）はそのまま残す
    });
  }
  function fmtOv(a) { return a.map(function (x) { return x.t + (x.mm || ''); }).join('・') || undefined; }
  function inList(v, x) { return [].concat(v || []).indexOf(x) >= 0; }
  // 処置（2026-11-11 本人。妊鑑・検診で同じ）。SS は「当日」か「何日後に始めるか」を1つだけ選ぶ（3dS = 3日後 SS）
  var SSG = ['SS', '1dS', '2dS', '3dS', '4dS', '5dS'];
  var TREAT_F = { k: 'treatment', label: '処置', multi: true, big: true, group: SSG,
                  opts: SSG.concat(['シダー', '短縮SS', '蓄膿PG×2', 'LH', 'E2', '様子見', '薬注', '発情', '出血', '除外']) };   // LH・E2 は 2026-11-15 本人
  var DRUG_F = { k: 'drug', label: '　薬の名前', text: true, watch: 'treatment',
                 when: function (r) { return inList(r.treatment, '薬注'); } };

  // BCS・ルーメンフィルは毎回押せる位置に出す（2026-11-10 本人「BCS、ルーメンフィルスコアもみたい」→ 前回の値も上に出す）
  var BCS_F = { k: 'bcs', label: 'BCS', num: true, opts: ['2.50', '2.75', '3.00', '3.25', '3.50', '3.75', '4.00', '4.25'] };
  var RF_F = { k: 'rumen_fill', label: 'ルーメンフィルスコア', opts: ['1', '2', '3', '4', '5'], num: true };
  var PREG = [
    { k: 'preg_check', label: '妊娠鑑定', big: true, opts: ['＋', '−', '再妊鑑', '流産・胚死滅'] },
    { k: 'twin', label: '双子', opts: ['単胎', '双胎(同側)', '双胎(両側)'],
      watch: 'preg_check', when: function (r) { return r.preg_check === '＋'; } },
    { k: 'sire_embryo', label: '種雄牛・受精卵（ちがうときだけ）', text: true, placeholder: 'last_semen' },
    // 妊鑑がマイナスなら、その場で卵巣を診て処置を決める（2026-11-11 本人）
    { k: 'ov_right', label: '卵巣 右', ov: true, big: true, watch: 'preg_check', when: function (r) { return r.preg_check === '−'; } },
    { k: 'ov_left', label: '卵巣 左', ov: true, big: true, watch: 'preg_check', when: function (r) { return r.preg_check === '−'; } },
    TREAT_F, DRUG_F,
    BCS_F, RF_F,
    { k: 'note', label: 'メモ', text: true, long: true }
  ];
  var EXAM = [
    { k: 'ov_right', label: '卵巣 右', ov: true, big: true },
    { k: 'ov_left', label: '卵巣 左', ov: true, big: true },
    { k: 'uterus', label: '子宮所見', big: true, opts: ['正常', '貯留少', '貯留多い', '蓄膿'] },
    { k: 'm_score', label: 'Mスコア（粘液）', opts: ['0', '1', '2', '3'], num: true },
    TREAT_F, DRUG_F,
    BCS_F, RF_F,
    { k: 'note', label: 'メモ', text: true, long: true }
  ];
  // 毎回は入れないもの。全部並べると1頭の巻き取りが長くなって、40頭が終わらないため
  var MORE = [
    { k: 'locomotion', label: '跛行スコア', opts: ['1', '2', '3', '4', '5'], num: true },
    { k: 'bhb', label: 'BHB', number: true, step: '0.1' },
    { k: 'temp_c', label: '直腸温', number: true, step: '0.1' }
  ];
  // 発情・処置（検診の日以外のこと）
  var EVENT = {
    '発情': [{ k: 'detail', label: '見たこと', multi: true, big: true,
               opts: ['スタンディング', 'マウンティング', '粘液', '活動量（レリー）', '出血', 'その他'] },
             { k: 'note', label: 'メモ', text: true, long: true }],
    '処置': [{ k: 'detail', label: '処置', multi: true, big: true,
               opts: ['PG', 'シダー挿入', 'シダー抜去', 'E2', 'LH', 'GnRH', 'hCG', '洗浄', '薬注', 'その他'] },
             { k: 'drug', label: '薬の名前', text: true },
             { k: 'note', label: 'メモ', text: true, long: true }]
  };
  var MODES = { '妊鑑': ['妊娠鑑定', PREG], '検診': ['繁殖検診', EXAM] };

  // ---------- 持ちもの ----------
  var S = {
    sub: 'list', list: [], listDate: '', server: [], farm: '', tab: '妊鑑',
    open: null, mode: '', more: false, ev: null, err: '', edit: false,
    pcDate: '', fix: null, todo: false, ovOpen: {}, doneOpen: false, flashMsg: '', etN: 30, hist: 'day', prev: {}, prevAll: {}, since: '', old: {}, oldDates: {}, note: ''
  };
  // 繁殖のページを開いているあいだ body に印を付ける（文字の大きさなど、繁殖だけに効かせる見た目のため。2026-11-19）
  function markPage() { document.body.classList.toggle('repro-page', /^#\/repro/.test(location.hash)); }
  window.addEventListener('hashchange', markPage);
  function isOwner() { return !!(F && F.role && F.role() === 'owner'); }
  function nameOf(mail) { return String(mail || '').split('@')[0]; }
  function fieldsOf() { return S.ev ? EVENT[S.ev.kind] : MODES[S.mode][1].concat(S.more ? MORE : []); }
  // いま出している欄から先に探す（発情と処置は同じ名前 detail で中身がちがう。全部から探すと発情のほうを掴んだ）
  function fieldByKey(k) {
    var all = fieldsOf().concat(PREG, EXAM, MORE);
    for (var i = 0; i < all.length; i++) if (all[i].k === k) return all[i];
    return null;
  }

  // 日付は「このスマホの時計の日」。toISOString() は世界標準時なので、朝9時より前だと前の日になる（実際に踏んだ）
  function localDate(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function workDate() {
    try { return sessionStorage.getItem('repro.date') || localDate(); } catch (e) { return localDate(); }
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  // ---------- 控え（スマホの中） ----------
  function store(v) {
    try {
      if (v === undefined) return JSON.parse(localStorage.getItem(STORE) || '{}');
      localStorage.setItem(STORE, JSON.stringify(v));
    } catch (e) { return {}; }
  }
  function unsent() {
    var s = store();
    return Object.keys(s).map(function (k) { return s[k]; }).filter(function (r) { return !r.sent; });
  }
  // 牛×日×種類 の1件を探す。自分が入れた行（控え・箱）なら同じ id を使う。
  // ほかの人が入れていたら、新しい行は作らずその行を開く（2026-11-14 本人「同じ牛を二重に入れない」）:
  //   管理者（owner）はその行を直せる。ほかの人は見るだけ（ro）。own＝リストの直しは人ごとに自分の行（前のまま）
  function recFor(cow, date, kind, own) {
    var s = store(), me = F.me();
    var mine = Object.keys(s).map(function (k) { return s[k]; })
      .filter(function (r) { return r.cow_id === cow && r.date === date && r.kind === kind && !r.deleted; })[0];
    if (mine) return mine;
    var srv = S.server.filter(function (r) {
      return r.cow_id === cow && r.date === date && r.kind === kind && !r.deleted && r.entered_name === me;
    })[0];
    if (srv) return { id: srv.id, cow_id: cow, date: date, kind: kind, data: srv.data || {}, sent: true };
    var o = own ? [] : others(cow, date, kind);
    if (o.length) {
      var x = o[o.length - 1];
      return { id: x.id, cow_id: cow, date: date, kind: kind, data: JSON.parse(JSON.stringify(x.data || {})), sent: true,
               by: x.entered_name || '', ro: !isOwner() };
    }
    return { id: uuid(), cow_id: cow, date: date, kind: kind, data: {}, sent: true, fresh: true };
  }
  function others(cow, date, kind) {
    var me = F.me();
    return S.server.filter(function (r) {
      return r.cow_id === cow && r.date === date && r.kind === kind && !r.deleted && r.entered_name !== me;
    });
  }
  function keep(r) {
    if (r.ro) return;                                     // 見るだけの行は控えに入れない
    var s = store();
    r.sent = false;
    r.at = Date.now();
    delete r.fresh;
    // ほかの人の行を管理者が直した・取り消したときは、だれが直したかを中に残す（入れた人の名前は箱が変えない）
    if (r.by && r.by !== F.me()) { r.data = r.data || {}; r.data.fixed_by = F.me(); }
    s[r.id] = r;
    // 送り終わって14日たった控えは消す（スマホの置き場を食いつぶさない）
    var old = Date.now() - 14 * 86400000;
    Object.keys(s).forEach(function (k) { if (s[k].sent && s[k].at < old) delete s[k]; });
    store(s);
    later();
  }

  // ---------- 送る ----------
  var timer = null, sending = false;
  function later() { clearTimeout(timer); timer = setTimeout(send, 1200); }
  function send() {
    var rows = unsent();
    if (!rows.length || sending) { bar(); return Promise.resolve(); }
    sending = true;
    return farmId().then(function (farm) {
      return push(rows, farm).catch(function (err) {
        // 箱に断られた（403）とき: 1件ずつ送り直し、ほかの人の行を直そうとして断られた分だけ外す。
        // （管理者がほかの人の行を直す決まりは 2026-11-14 に足した。箱の表.sql を流す前の箱では断られる）
        if (err.status !== 403) throw err;
        var bad = null;
        return rows.reduce(function (p, r) {
          return p.then(function () {
            return rows.length > 1 ? push([r], farm) : Promise.reject(err);
          }).catch(function (e) {
            if (e.status !== 403) throw e;
            if (!refused(r)) bad = e;
          });
        }, Promise.resolve()).then(function () { if (bad) throw bad; });
      }).then(function () {
        S.err = '';
        var el = document.getElementById('rrecent');        // 「送信待ち」の字を消す
        if (el) el.innerHTML = recentEvents();
        if (window.RecordPage) window.RecordPage.sent();
        if (window.FeedPage) window.FeedPage.sent();
      });
    }).catch(function (err) {
      S.err = err.status === 404 ? '箱にまだ入力の表がありません（佐藤さんが箱の表を流すと送れます）'
        : (err.status === 401 || err.status === 403 ? '送れませんでした（' + err.message + '）' : '電波が戻ったら送ります');
    }).then(function () { sending = false; bar(); });
  }
  // 表ごとにまとめて送る（繁殖は input_repro、記録は input_record。記録は牛の代わりに target を持つことがある）
  function push(rows, farm) {
    var stamp = {}, by = {};
    rows.forEach(function (r) {
      stamp[r.id] = r.at;
      var t = r.table || 'input_repro', row = { id: r.id, farm_id: farm, cow_id: r.cow_id || null, date: r.date, kind: r.kind,
                                               data: r.data || {}, deleted: !!r.deleted };
      if (t === 'input_record') row.target = r.target || null;
      (by[t] = by[t] || []).push(row);
    });
    return Promise.all(Object.keys(by).map(function (t) { return F.upsert(t, by[t]); })).then(function () {
      var s = store();
      Object.keys(stamp).forEach(function (id) { if (s[id] && s[id].at === stamp[id]) s[id].sent = true; });
      store(s);
    });
  }
  // ほかの人の行の直しが箱に断られた: 控えから外す（箱にある元の入力がそのまま出る）。自分の行なら外さない
  function refused(r) {
    if (!r.by || r.by === F.me()) return false;
    var s = store();
    delete s[r.id];
    store(s);
    S.note = 'ほかの人の入力は直せませんでした（箱の決まりが古いままです。佐藤さんが箱の表を流すと直せます）';
    return true;
  }
  window.addEventListener('online', function () { if (F) send(); });

  function farmId() {
    if (S.farm) return Promise.resolve(S.farm);
    // 餌屋さん（role='feed'）は my_farms に入らないので、餌屋さんも含む my_feed_farms から引く（2026-11-09）。
    // まだ関数が無い古い箱なら my_farms
    return F.get('rpc/my_feed_farms').catch(function (e) {
      if (e.status === 404) return F.get('rpc/my_farms');
      throw e;
    }).then(function (r) {
      var v = Array.isArray(r) ? r[0] : r;
      var ids = (Array.isArray(r) ? r : [r]).map(function (x) { return (x && typeof x === 'object') ? (x.my_feed_farms || x.my_farms || Object.keys(x).map(function (k) { return x[k]; })[0]) : x; });
      S.farm = ids.indexOf(HOME_FARM) >= 0 ? HOME_FARM : ((v && typeof v === 'object') ? (v.my_feed_farms || v.my_farms || Object.keys(v).map(function (k) { return v[k]; })[0]) : v);
      if (!S.farm) throw new Error('牧場に入っていません');
      return S.farm;
    });
  }

  function bar() {
    var b = document.getElementById('rbar');
    if (!b) return;
    var n = unsent().length;
    b.className = 'rbar' + (n ? ' wait' : '');
    // 繁殖では、送れているときは何も出さない（大事なのは送れていないときだけ。2026-11-19）。記録・餌は今までどおり
    var quiet = !n && !S.note && !S.stale && F && F.tabOf && F.tabOf() === 'repro';
    b.className = 'rbar' + (n || S.note ? ' wait' : '') + (quiet ? ' quiet' : '');
    b.textContent = quiet ? '' : (n ? 'まだ送れていない入力 ' + n + ' 件。' + (S.err || '送っています…') : '入力はぜんぶ送れています') +
      (S.stale ? '（電波が悪く、前に読んだリストを出しています）' : '') + (S.note ? '　' + S.note : '');
    var o = document.getElementById('roksend');
    if (o) { o.className = 'oksend' + (n ? ' wait' : ''); o.textContent = n ? '送信待ち ' + n : '✓ 送信済み'; }
  }

  // ---------- 画面の入口 ----------
  function show(hash) {
    F = window.Farm;
    poll();
    markPage();
    var m = hash.match(/^#\/repro\/cow\/(\d{10})/);
    // 一覧からタップした牛は、タップしたタブ（妊鑑／検診）の入力をすぐ出す（前の牛の種類を引きずらない。2026-11-11 本人）
    if (m) { if (S.open !== m[1]) { S.mode = ''; S.more = false; S.ovOpen = {}; } S.open = m[1]; S.ev = null; return loadAll().then(renderCow); }
    if (/^#\/repro\/report/.test(hash)) { S.ev = null; return loadAll().then(renderReport); }
    if (/^#\/repro\/event/.test(hash)) { S.ev = S.ev || { kind: '処置', cow: null }; return loadAll().then(renderEvent); }
    S.ev = null;
    if (/^#\/repro\/et/.test(hash)) return renderEt();
    return loadAll().then(renderList);
  }

  // 読んだリストと入力は端末にも控える（電波が切れた牛舎で開き直しても、前に読んだリストが出る。2026-11-14）
  var CACHE = 'farm.repro.cache.v1';
  function cache(v) {
    try {
      if (v === undefined) return JSON.parse(localStorage.getItem(CACHE) || 'null');
      localStorage.setItem(CACHE, JSON.stringify(v));
    } catch (e) { return null; }
  }
  function loadAll() {
    var c;
    var a = F.get('exam_list?select=*&order=list_date.desc,mgmt_no.asc').then(function (r) {
      S.pcDate = r.length ? r[0].list_date : '';
      S.list = r.filter(function (x) { return x.list_date === S.pcDate; });
      S.gotList = true;
    }).catch(function () {
      if (S.gotList) return;
      c = c === undefined ? cache() : c;
      if (c) { S.pcDate = c.pcDate || ''; S.list = c.list || []; }
    });
    S.since = localDate(new Date(Date.now() - 30 * 86400000));
    var b = fetchInputs().catch(function (err) {
      S.err = err.status === 404 ? '箱にまだ入力の表がありません（佐藤さんが箱の表を流すと送れます）' : '';
      if (S.gotServer) return;
      c = c === undefined ? cache() : c;
      if (c) { S.server = c.server || []; S.stale = true; }
    });
    send();
    return Promise.all([a, b]).then(function () {
      settle();
      if (S.gotList && S.gotServer && !S.stale) cache({ pcDate: S.pcDate, list: S.list, server: S.server, at: Date.now() });
      return ensureDate(workDate());
    });
  }
  // 箱の入力（直近30日）。30日より前の日を見るときは ensureDate がその日だけ読み足す（S.old）
  function fetchInputs() {
    return F.get('input_repro?select=*&farm_id=eq.' + HOME_FARM + '&date=gte.' + S.since + '&order=updated_at.asc').then(function (r) {
      r = r || [];
      var ids = {};
      r.forEach(function (x) { ids[x.id] = 1; });
      S.server = Object.keys(S.old).map(function (k) { return S.old[k]; }).filter(function (x) { return !ids[x.id]; }).concat(r);
      S.gotServer = true;
      S.stale = false;
    });
  }
  function ensureDate(date) {
    if (!date || date >= S.since || S.oldDates[date]) return Promise.resolve();
    return F.get('input_repro?select=*&farm_id=eq.' + HOME_FARM + '&date=eq.' + date + '&order=updated_at.asc').then(function (r) {
      S.oldDates[date] = 1;
      (r || []).forEach(function (x) { S.old[x.id] = x; });
      var ids = {};
      S.server.forEach(function (x) { ids[x.id] = 1; });
      S.server = (r || []).filter(function (x) { return !ids[x.id]; }).concat(S.server);
    }).catch(function () { /* 読めなければ、その日は空で出る */ });
  }

  // ---------- リストの確定（2026-11-14 本人「リストは確定してから現場で使う」） ----------
  // 確定＝そのときのリスト（PC の案＋アプリでの直し）を、牛ごとの「リスト」の行に写しておくこと（data.cid＝確定の番号・data.snap＝牛の数字）。
  // 確定したあとは、PC がリストを作り直しても画面のリストは変わらない（「入れ替える」を押したときだけ替わる）。
  // いちばん新しい cid の確定が、いまのリスト。箱の表は変えていない（kind「リスト」のまま）
  function listRows() {
    var s = store();
    var mine = Object.keys(s).map(function (k) { return s[k]; }).filter(function (r) { return r.kind === 'リスト'; });
    var ids = mine.map(function (r) { return r.id; });
    return mine.concat(S.server.filter(function (r) { return r.kind === 'リスト' && ids.indexOf(r.id) < 0; }));
  }
  // 2026-11-23 本人「繁殖や妊鑑にずっと牛が残っているのが嫌。基本はまっさらで、リスト作成→日付→候補→選ぶ→完成→入れるたびに減る」。
  // → リストは**その日（いちばん上の「入力の日」）のもの**。その日に確定したリストが無ければ、まっさら（「リストを作る」だけ）。
  // 前の日のリストは下の「過去のリスト」から開く（日付が替わるだけ）
  function bestOf(date) {
    var best = null;
    listRows().forEach(function (r) {
      var d = r.data || {};
      if (r.deleted || !d.cid || r.date !== date) return;
      if (!best || d.cid > best.cid) best = { cid: d.cid, date: r.date, by: d.cby || '', since: d.since || r.date };
    });
    return best;
  }
  function settle() {
    var wd = workDate();
    S.fix = bestOf(wd);
    S.listDate = wd;
  }
  // 過去のリスト（読んである分＝直近30日）: 日ごとに、その日のいちばん新しい確定。頭数と、その日に入れた頭数
  function pastLists() {
    var dates = {}, wd = workDate();
    listRows().forEach(function (r) { if (!r.deleted && (r.data || {}).cid) dates[r.date] = 1; });
    return Object.keys(dates).filter(function (d) { return d !== wd; }).sort().reverse().map(function (d) {
      var b = bestOf(d), cows = {}, done = {};
      listRows().forEach(function (r) { var x = r.data || {}; if (!r.deleted && r.date === d && x.cid === b.cid && !x.removed) cows[r.cow_id] = 1; });
      var s = store(), ids = {};
      Object.keys(s).map(function (k) { return s[k]; }).concat(S.server).forEach(function (r) {
        if (ids[r.id] || r.deleted || r.date !== d || !cows[r.cow_id] || (r.kind !== '妊娠鑑定' && r.kind !== '繁殖検診')) return;
        ids[r.id] = 1; done[r.cow_id] = 1;
      });
      return { date: d, n: Object.keys(cows).length, done: Object.keys(done).length, by: b.by };
    });
  }
  function pastHtml() {
    var ps = pastLists();
    if (!ps.length) return '';
    return '<details class="rdone rpast"><summary>過去のリスト（' + ps.length + ' 回・直近30日）・押すと開く</summary><ul class="list">' + ps.map(function (p) {
      return '<li><button type="button" class="link" data-goto="' + p.date + '"><b>' + F.esc(F.day(p.date)) + '</b></button> ' +
        '<span class="small muted">' + p.n + ' 頭・入力 ' + p.done + ' 頭' + (p.by ? '・' + F.esc(nameOf(p.by)) : '') + '</span></li>';
    }).join('') + '</ul></details>';
  }
  // rows = [{ c: 牛の行, removed, added, isNew }]（並び順）。1回の書き込みで控えに入れて送る
  function fixList(rows, since, date) {
    var cid = Date.now(), me = F.me(), s = store();
    rows.forEach(function (x, i) {
      var c = x.c, rec = recFor(c.cow_id, date, 'リスト', true), snap = Object.assign({}, c);
      ['pos', 'removed', 'added', 'isNew', 'excl', 'list_date', 'farm_id'].forEach(function (k) { delete snap[k]; });
      rec.data = { cid: cid, cby: me, since: since, pos: i * 1000, removed: !!x.removed, added: !!x.added,
                   tab: isPreg(c) ? '妊鑑' : '検診', snap: snap };
      if (x.isNew) rec.data.isNew = true;
      rec.sent = false; rec.at = cid; delete rec.fresh;
      s[rec.id] = rec;
    });
    store(s);
    settle();
    clearTimeout(timer);
    send();
  }
  // リストを削除（2026-12-06 本人「繁殖リストを削除、のボタンが欲しい」）。
  // その日（入力の日）の「リスト」の行を全部（確定・直し・前の確定も）取り消しにする → その日は「リストを作る」だけのまっさらに戻る。
  // 入れた検診・妊鑑の結果と繁殖除外は消さない。箱には「取り消し」として残る（消さない）。ほかの人の確定は管理者だけ
  function deleteList() {
    var d = workDate(), me = F.me(), s = store(), seen = {}, rows = [];
    Object.keys(s).map(function (k) { return s[k]; }).concat(S.server).forEach(function (r) {
      if (seen[r.id] || r.kind !== 'リスト' || r.date !== d) return;
      seen[r.id] = 1;
      if (!r.deleted) rows.push(r);
    });
    if (!rows.length) return false;
    var foreign = rows.filter(function (r) { return r.entered_name && r.entered_name !== me && !s[r.id]; });
    if (foreign.length && !isOwner()) {
      alert('このリストは ' + nameOf(foreign[0].entered_name) + ' さんが確定しました。削除できるのは、確定した本人と管理者です。');
      return false;
    }
    var n = listNow().filter(function (c) { return !c.removed; }).length;
    if (!confirm(F.md(d) + ' の検診リスト（' + n + ' 頭）を削除しますか？\n入れた検診・妊鑑の結果は消えません。\n削除したら「リストを作る」から作り直せます。')) return false;
    rows.forEach(function (x) {
      var r = s[x.id] || { id: x.id, cow_id: x.cow_id, date: x.date, kind: x.kind, data: JSON.parse(JSON.stringify(x.data || {})) };
      if (!s[x.id] && x.entered_name && x.entered_name !== me) r.by = x.entered_name;
      r.deleted = true;
      keep(r);
      s = store();
    });
    S.server.forEach(function (x) { if (seen[x.id] && x.kind === 'リスト' && x.date === d) x.deleted = true; });
    S.pick = false; S.edit = false;
    settle();
    clearTimeout(timer);
    send();
    return true;
  }
  function fixNow() {
    var rows = listNow().sort(function (a, b) { return a.pos - b.pos; });
    if (!rows.length) return;
    fixList(rows.map(function (c) { return { c: c, removed: c.removed, added: c.added }; }), S.listDate, S.listDate);
  }
  // PC が作り直した案（S.list）に入れ替える。carry＝足した牛・外した牛・並び・入力済みの印を引き継ぐ（同じ検診の作り直し）。
  // carry なし＝次の検診のリストとして新しく確定する
  function swapList(carry) {
    var pc = {}, rows = [], seen = {};
    S.list.forEach(function (c) { pc[c.cow_id] = c; });
    if (carry) {
      listNow().sort(function (a, b) { return a.pos - b.pos; }).forEach(function (c) {
        if (pc[c.cow_id]) rows.push({ c: pc[c.cow_id], removed: c.removed });
        else if (c.added || inputsOf(c.cow_id).length) rows.push({ c: c, removed: c.removed, added: c.added });
        else return;
        seen[c.cow_id] = 1;
      });
    }
    S.list.forEach(function (c) { if (!seen[c.cow_id]) rows.push({ c: c, isNew: !!carry }); });
    fixList(rows, carry && S.fix ? S.fix.since : S.pcDate, S.pcDate);
  }
  // 確定したあとに PC が作った新しい案があるか（足される牛・消える牛の数）
  function draft() {
    if (!S.fix || !S.list.length) return null;
    var cur = {}, pc = {};
    listNow().forEach(function (c) { cur[c.cow_id] = c; });
    S.list.forEach(function (c) { pc[c.cow_id] = 1; });
    var plus = S.list.filter(function (c) { return !cur[c.cow_id]; }).length;
    var minus = Object.keys(cur).filter(function (id) { return !pc[id] && !cur[id].added && !inputsOf(id).length; }).length;
    if (S.pcDate < S.fix.date || (S.pcDate === S.fix.date && !plus && !minus)) return null;
    return { date: S.pcDate, n: S.list.length, plus: plus, minus: minus };
  }

  // ---------- ほかの人の入力をすぐ出す（2026-11-14 本人「入力は皆の画面にすぐ出る」） ----------
  // 一覧・レポートを開いているあいだ、25秒ごとと画面に戻ったときに箱を読み直す。変わったときだけ描き直す
  var pollT = null;
  function sig() { return S.server.length + ':' + (S.server.length ? S.server[S.server.length - 1].updated_at : ''); }
  function tick() {
    if (document.hidden || !F || F.tabOf() !== 'repro') return;
    var h = location.hash, onList = /^#\/repro\/?$/.test(h), onRep = /^#\/repro\/report/.test(h);
    if (!onList && !onRep) return;
    var before = sig();
    fetchInputs().then(function () {
      settle();
      if (sig() === before || location.hash !== h || S.edit) return;
      var a = document.activeElement;
      if (a && a.id === 'rq' && a.value) return;          // 4桁で探している最中は描き直さない
      if (onList) renderList(); else renderReport();
    }).catch(function () { /* 電波が無ければ次の回に */ });
  }
  function poll() {
    if (pollT) return;
    pollT = setInterval(tick, 25000);
    document.addEventListener('visibilitychange', tick);
  }

  function head(active) {
    var subs = [['list', '検診リスト', '#/repro'], ['event', '発情・処置', '#/repro/event'], ['et', 'ET', '#/repro/et']];
    return '<div class="seg">' + subs.map(function (s) {
      return '<a class="segbtn' + (s[0] === active ? ' on' : '') + '" href="' + s[2] + '">' + s[1] + '</a>';
    }).join('') + '</div><div id="rbar" class="rbar"></div>';
  }

  // 入力の日（2026-11-14 本人「日付が一番上に来てほしい」: 一覧・1頭・発情処置のどれも、いちばん上に出す）
  function datePicker(v, label) {
    return '<div class="pickers rdate"><label class="small muted" for="rdate">' + (label || '入力の日') + '</label>' +
      '<input id="rdate" type="date" value="' + (v || workDate()) + '"></div>';
  }
  function setWorkDate(v) {
    try { sessionStorage.setItem('repro.date', v || localDate()); } catch (e) { /* なくてもよい */ }
  }

  // 入力の履歴（2026-11-14 本人「入力履歴が取り消しできるように」）。この日に入れた妊鑑・検診・発情・処置。
  // 自分が入れた分だけ「取り消す」を出す（ほかの人の分は直せない。箱には「取り消し」として残る）
  var KIND_SHORT = { '妊娠鑑定': '妊鑑', '繁殖検診': '検診', '発情': '発情', '処置': '処置' };
  // date を渡すとその日だけ、渡さないと読んである分ぜんぶ（直近30日）。gone＝取り消した入力のほう。
  // 取り消せるのは入れた本人と管理者（owner）。2026-11-14 本人「過去の分も、誤りがあれば消せる。消した記録は取り消しとして残す」
  function historyRows(date, gone) {
    var s = store(), me = F.me(), boss = isOwner();
    var mine = Object.keys(s).map(function (k) { return s[k]; }).filter(function (r) { return KIND_SHORT[r.kind]; });
    var ids = mine.map(function (r) { return r.id; });
    return mine.concat(S.server.filter(function (r) { return KIND_SHORT[r.kind] && ids.indexOf(r.id) < 0; }))
      .filter(function (r) { return !!r.deleted === !!gone && (!date || r.date === date) && r.data && Object.keys(r.data).length; })
      .map(function (r) {
        r._who = r.by || r.entered_name || '';
        r._can = boss || (ids.indexOf(r.id) >= 0 && !r.by) || r.entered_name === me;
        return r;
      })
      .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || stamp(b) - stamp(a); });
  }
  function stamp(r) { return r.at || (r.updated_at ? Date.parse(r.updated_at) : 0) || 0; }
  function historyLine(r, all, gone) {
    var led = F.byId()[r.cow_id] || {}, d = r.data || {}, me = F.me();
    var what = (r.kind === '発情' || r.kind === '処置')
      ? [].concat(d.detail || []).join('・') + (d.drug ? '（' + d.drug + '）' : '') + (d.note ? ' ' + d.note : '')
      : sumAll(d);
    var t = stamp(r) ? new Date(stamp(r)) : null;
    var hm = t ? t.getHours() + ':' + ('0' + t.getMinutes()).slice(-2) : '';
    return '<li' + (gone ? ' class="gone"' : '') + '><span class="d">' + (all ? F.md(r.date) + ' ' : '') + hm + '</span>　' +
      '<a href="#/repro/cow/' + r.cow_id + '"><b>' + F.no(r.cow_id, led.mgmt_no) + '</b></a> ' +
      '<span class="chip">' + KIND_SHORT[r.kind] + '</span> <span class="what">' + F.esc(what) + '</span>' +
      (r.sent === false ? ' <span class="small warn">送信待ち</span>' : '') +
      (r._who && r._who !== me ? ' <span class="small muted">（' + F.esc(nameOf(r._who)) + '）</span>' : '') +
      (r._can ? ' <button type="button" class="link' + (gone ? '' : ' danger') + '" data-' + (gone ? 'redo' : 'undo') + '-id="' + r.id + '">' +
                (gone ? '戻す' : '取り消す') + '</button>' : '') + '</li>';
  }
  function historyHtml(date) {
    var all = S.hist === 'all', rows = historyRows(all ? null : date), gone = historyRows(all ? null : date, true);
    var seg = '<div class="seg rhseg"><button type="button" data-hist="day"' + (all ? '' : ' class="on"') + '>' + F.md(date) + ' の分</button>' +
      '<button type="button" data-hist="all"' + (all ? ' class="on"' : '') + '>30日ぶん</button></div>';
    return F.box('入力の履歴（' + (all ? '直近30日' : F.day(date)) + '・' + rows.length + '件）', seg +
      (rows.length ? '<ul class="list rhist">' + rows.slice(0, 300).map(function (r) { return historyLine(r, all); }).join('') + '</ul>'
                   : F.none(all ? '入力はまだありません。' : 'この日の入力はまだありません。もっと前の日は、いちばん上の「入力の日」を変えると出ます。')) +
      (gone.length ? '<details class="rgone"><summary>取り消した入力（' + gone.length + '件）</summary><ul class="list rhist">' +
        gone.slice(0, 100).map(function (r) { return historyLine(r, all, true); }).join('') + '</ul></details>' : '') +
      '<p class="small muted">取り消せるのは、入れた本人と管理者です。取り消した入力は箱に「取り消し」として残り、PC の記録からは次の取り込みで外れます。</p>');
  }
  // 箱から来た行でも、控えに「取り消し」として入れて送る（ほかの人の行は管理者だけ。箱が確かめる）。back＝取り消しを戻す
  function undoById(id, back) {
    var s = store(), r = s[id];
    if (!r) {
      var srv = S.server.filter(function (x) { return x.id === id; })[0];
      if (!srv) return false;
      r = { id: srv.id, cow_id: srv.cow_id, date: srv.date, kind: srv.kind, data: JSON.parse(JSON.stringify(srv.data || {})) };
      if (srv.entered_name !== F.me()) r.by = srv.entered_name || '';
    }
    var no = String((F.byId()[r.cow_id] || {}).mgmt_no || r.cow_id.slice(-5, -1));
    if (!confirm(no + ' の' + r.kind + '（' + F.md(r.date) + '）の入力を' + (back ? '戻しますか？' : '取り消しますか？\n（箱には「取り消し」として残ります）'))) return false;
    r.deleted = !back;
    keep(r);
    S.server.forEach(function (x) { if (x.id === id) x.deleted = !back; });
    return true;
  }

  // ---------- 検診リスト ----------
  function isPreg(c) { return String(c.reason || '').indexOf('妊鑑') >= 0; }
  function inTab(c, tab) { return byTab(tab).some(function (x) { return x.cow_id === c.cow_id; }); }
  function inputsOf(cow) {
    // 入力済みの印は、確定したリストなら確定の日（作り直しで引き継いだときは最初の確定の日）から後の入力
    var s = store(), d = S.fix ? S.fix.since : (S.listDate || workDate());
    var mine = Object.keys(s).map(function (k) { return s[k]; })
      .filter(function (r) { return r.cow_id === cow && r.date >= d && !r.deleted && (r.kind === '妊娠鑑定' || r.kind === '繁殖検診'); });
    var ids = mine.map(function (r) { return r.id; });
    return mine.concat(S.server.filter(function (r) {
      return r.cow_id === cow && r.date >= d && !r.deleted && ids.indexOf(r.id) < 0 && (r.kind === '妊娠鑑定' || r.kind === '繁殖検診');
    }));
  }
  // 入力済みかどうか（2026-11-19 本人「入力したのにリストにあるのは邪魔」→ 消さずに下へたたむ）。
  // 妊鑑の牛は妊鑑の結果（か卵巣・子宮）、検診の牛は卵巣・子宮・処置のどれか（か妊鑑の結果）が入っていれば「済み」。
  // BCS・RF・メモだけなど、それ以外は「途中」として上に残す（押し忘れを見落とさない）
  function mainOf(d, preg) {
    d = d || {};
    var tr = [].concat(d.treatment || []).filter(function (t) { return t && t !== 'なし'; }).length;
    return !!(d.preg_check || d.ov_right || d.ov_left || d.uterus || (!preg && tr));
  }
  function stateOf(c) {
    var rows = inputsOf(c.cow_id);
    if (!rows.length) return '';
    return rows.some(function (r) { return mainOf(r.data, isPreg(c)); }) ? 'done' : 'part';
  }
  function summary(r) {
    r = r || {};
    var bits = [];
    if (r.preg_check) bits.push('妊鑑' + r.preg_check);
    // いまの書き方（CL15・F12）は大きさが入っているので、そのまま出す。前の書き方（Cl+F と別の欄の大きさ）も読めるように残す
    var side = function (s, ov, cl, fol) {
      if (!ov) return '';
      return /^(CL|F|静止)/.test(ov) ? s + ov : s + ov + (cl ? '(' + cl + ')' : '') + (fol ? '(' + fol + 'mm)' : '');
    };
    var ov = [side('L', r.ov_left, r.cl_left, r.fol_left), side('R', r.ov_right, r.cl_right, r.fol_right)].filter(Boolean).join(' ');
    if (ov) bits.push(ov);
    if (r.uterus && r.uterus !== '正常') bits.push(r.uterus);
    if (r.treatment && [].concat(r.treatment).length) bits.push([].concat(r.treatment).join('・'));
    if (r.plan) bits.push(r.plan + (r.plan_days ? '(' + r.plan_days + '日後)' : ''));
    return bits.join(' / ') || '入力あり';
  }
  // 要約に BCS・RF も添える（一覧の ✓・履歴・下の OK バー）
  function sumAll(r) {
    r = r || {};
    var s = summary(r), x = [r.bcs != null ? 'BCS' + Number(r.bcs).toFixed(2) : '', r.rumen_fill != null ? 'RF' + r.rumen_fill : ''].filter(Boolean).join('・');
    return x ? (s === '入力あり' ? x : s + ' / ' + x) : s;
  }
  // ---------- リストを直す（2026-11-10 本人「PC で作り、アプリで直す」） ----------
  // 1頭×リストの日 で input_repro の kind「リスト」1行。data = { added, removed, tab, pos }。
  // 3人が直すので、牛ごとに**いちばん新しく直した行**が勝つ（直せるのは自分の行だけ＝箱の決まり。ほかの人の直しは自分の新しい行で上書きされる）。
  // リストの日が変わる（PC で作り直す）と、直しは前のリストに残ったままになる。PC の import_box はこの種類を所見として読まない。
  function editRows() {
    var s = store(), d = S.listDate;
    var mine = Object.keys(s).map(function (k) { return s[k]; }).filter(function (r) { return r.kind === 'リスト' && r.date === d; });
    var ids = mine.map(function (r) { return r.id; });
    return mine.concat(S.server.filter(function (r) { return r.kind === 'リスト' && r.date === d && ids.indexOf(r.id) < 0; }));
  }
  function edits() {
    var by = {};
    editRows().forEach(function (r) {
      if (r.deleted) return;
      // 確定したあとは、その確定の行だけを見る（前の確定のときの直しが、あとから届いても混ぜない）
      if (S.fix && (r.data || {}).cid !== S.fix.cid) return;
      var t = r.at || Date.parse(r.updated_at) || 0;
      if (!by[r.cow_id] || by[r.cow_id].t < t) by[r.cow_id] = { t: t, d: r.data || {} };
    });
    return by;
  }
  // PC が作ったリスト ＋ アプリでの直し。pos は並び（PC の並びを 1000 おきに置き、動かした牛だけ間に入れる）
  function listRaw() {
    var ed = edits(), out = [], seen = {};
    if (S.fix) {
      // 確定したリスト: 牛の数字は確定のときの写し（snap）。PC の案（S.list）は見ない
      Object.keys(ed).forEach(function (id) {
        var d = ed[id].d, led = F.byId()[id] || {};
        out.push(Object.assign({ mgmt_no: led.mgmt_no, reason: d.tab === '妊鑑' ? '手で追加・妊鑑' : '手で追加' }, d.snap || {},
                               { cow_id: id, added: !!d.added, removed: !!d.removed, isNew: !!d.isNew,
                                 pos: d.pos != null ? d.pos : 1e9 + ed[id].t / 1e6 }));
      });
      return out;
    }
    S.list.forEach(function (c, i) {
      seen[c.cow_id] = 1;
      var e = ed[c.cow_id], row = Object.assign({}, c, { pos: i * 1000 });
      if (e) { row.removed = !!e.d.removed; if (e.d.pos != null) row.pos = e.d.pos; }
      out.push(row);
    });
    Object.keys(ed).forEach(function (id) {
      var e = ed[id];
      if (seen[id] || !e.d.added) return;
      var led = F.byId()[id] || {};
      out.push({ cow_id: id, mgmt_no: led.mgmt_no, reason: e.d.tab === '妊鑑' ? '手で追加・妊鑑' : '手で追加', added: true,
                 removed: !!e.d.removed, pos: e.d.pos != null ? e.d.pos : 1e9 + e.t / 1e6 });
    });
    return out;
  }
  function listNow() {
    var ex = exclMap();
    return listRaw().map(function (c) { if (ex[c.cow_id]) c.excl = true; return c; });
  }
  // ---------- 繁殖除外（2026-11-14 本人「4桁で探せば出るが、繁殖では出てこないように」） ----------
  // 繁殖除外＝その牛のいちばん新しい日の所見（妊鑑・検診）の処置に「除外」があること（PC の make_exam_list と同じ見方。
  // PC は次の分娩まで検診リストに載せない）。新しい表・種類は作らない。「繁殖除外にする」は、その日の繁殖検診に処置「除外」を入れるのと同じ。
  // 除外の牛は検診リスト・残り頭数・レポートの未入力に出さない。4桁で探せば開ける。一覧の下に「繁殖除外」の牛を並べ、やめられる
  function exclMap() {
    var s = store(), last = {}, ids = {}, out = {};
    var mine = Object.keys(s).map(function (k) { return s[k]; });
    mine.forEach(function (r) { ids[r.id] = 1; });
    mine.concat(S.server.filter(function (r) { return !ids[r.id]; })).forEach(function (r) {
      if (r.deleted || (r.kind !== '妊娠鑑定' && r.kind !== '繁殖検診')) return;
      var L = last[r.cow_id];
      if (!L || r.date > L.date) L = last[r.cow_id] = { date: r.date, rows: [] };
      if (r.date === L.date) L.rows.push(r);
    });
    Object.keys(last).forEach(function (id) {
      var hit = last[id].rows.filter(function (r) { return inList((r.data || {}).treatment, '除外'); })[0];
      if (hit) out[id] = hit;
    });
    return out;
  }
  // ---------- 妊鑑＋はリストから外す（2026-11-23 本人「妊鑑＋になったらリストから外してほしい」） ----------
  // その牛のいちばん新しい日の所見（妊鑑・検診）に 妊鑑＋ があれば「妊娠」（次の手が「再妊鑑」なら残す）。候補にも確定したリストにも出さない
  // （確定したリストでは消さずに、下の「妊鑑＋で外した牛」にたたむ＝押し間違いを開いて直せる。レポートの数はそのまま）
  function pregMap() {
    var s = store(), last = {}, ids = {}, out = {};
    var mine = Object.keys(s).map(function (k) { return s[k]; });
    mine.forEach(function (r) { ids[r.id] = 1; });
    mine.concat(S.server.filter(function (r) { return !ids[r.id]; })).forEach(function (r) {
      if (r.deleted || (r.kind !== '妊娠鑑定' && r.kind !== '繁殖検診')) return;
      var L = last[r.cow_id];
      if (!L || r.date > L.date) L = last[r.cow_id] = { date: r.date, rows: [] };
      if (r.date === L.date) L.rows.push(r);
    });
    Object.keys(last).forEach(function (id) {
      var hit = last[id].rows.filter(function (r) { var d = r.data || {}; return d.preg_check === '＋' && d.plan !== '再妊鑑'; })[0];
      if (hit) out[id] = hit;
    });
    return out;
  }
  // 繁殖検診は分娩後 EXAM_MIN_DIM 日から（2026-11-23 本人）。理由が「未授精」だけで、今日の DIM がまだ届かない牛は候補に出さない
  // （処置後・ET予定などほかの理由がある牛は出す。PC の make_exam_list も同じ決まりで外す）
  var EXAM_MIN_DIM = 40;
  // 今日の DIM（PC の DIM ＋ 候補を作った日からの日数）
  function dimToday(c) {
    if (c.dim == null) return null;
    var gap = S.pcDate ? Math.max(0, Math.round((Date.parse(localDate()) - Date.parse(S.pcDate)) / 864e5)) : 0;
    return c.dim + gap;
  }
  function tooEarly(c) {
    if (c.dim == null || isPreg(c)) return false;
    var rest = String(c.reason || '').split('・').filter(function (x) { return x && x !== '未授精'; });
    if (rest.length) return false;
    return dimToday(c) < EXAM_MIN_DIM;
  }
  // ---------- 目で拾う印（2026-11-23 本人） ----------
  // 「ET予定はオレンジ文字、日乳量が45kg 以上ならオレンジ、50kg 以上なら赤。未授精で60日を超えたらオレンジで注意の印」
  var MILK_WARN = 45, MILK_HIGH = 50, OPEN_WARN_DIM = 60;
  function reasonHtml(c) { return F.esc(c.reason || '').replace('ET予定', '<span class="c-orange">ET予定</span>'); }
  function milkHtml(v) {
    if (v == null || v === '') return '';
    var n = Number(v), cls = n >= MILK_HIGH ? 'c-red' : n >= MILK_WARN ? 'c-orange' : '';
    return cls ? '<span class="' + cls + '">' + F.esc(F.n(n, 1)) + 'kg</span>' : F.esc(F.n(n, 1)) + 'kg';
  }
  function openLong(c) {
    var d = dimToday(c);
    return /未授精/.test(c.reason || '') && d != null && d > OPEN_WARN_DIM ? d : 0;
  }
  function alertChip(c) {
    var d = openLong(c);
    return d ? ' <span class="chip c-alert">⚠ 未授精 ' + d + '日</span>' : '';
  }
  // 産次・DIM・AI後・精液・乳量 の1行（乳量だけ色が付くので、ひとつずつ esc してからつなぐ）
  function factsHtml(c, milk) {
    var a = [c.parity != null ? c.parity + '産' : '', c.dim != null ? 'DIM ' + dimToday(c) : '',
             c.days_after_ai != null ? 'AI後' + c.days_after_ai + '日' : '', c.last_semen || ''].filter(Boolean).map(F.esc);
    var m = milk ? milkHtml(c.milk_kg) : '';
    if (m) a.push(m);
    return a.join('・');
  }
  function setExcl(cow, on) {
    var ex = exclMap()[cow], me = F.me();
    if (on) {
      if (ex) return true;
      var rec = recFor(cow, workDate(), '繁殖検診');
      if (rec.ro) { alert('この日の繁殖検診は ' + nameOf(rec.by) + ' さんが入力済みです。除外にできるのは、入れた本人と管理者です。'); return false; }
      rec.data = rec.data || {};
      rec.data.treatment = [].concat(rec.data.treatment || []).filter(function (x) { return x !== 'なし' && x !== '除外'; }).concat(['除外']);
      keep(rec);
      return true;
    }
    if (!ex) return true;
    var foreign = ex.by || (ex.entered_name && ex.entered_name !== me ? ex.entered_name : '');
    if (foreign && !isOwner()) { alert('この除外は ' + nameOf(foreign) + ' さんが入れました。やめられるのは、入れた本人と管理者です。'); return false; }
    var r = store()[ex.id] || { id: ex.id, cow_id: ex.cow_id, date: ex.date, kind: ex.kind, data: JSON.parse(JSON.stringify(ex.data || {})) };
    if (foreign) r.by = foreign;
    r.data.treatment = [].concat(r.data.treatment || []).filter(function (x) { return x !== '除外'; });
    clean(r.data);
    // 除外だけの入力だったら、入力ごと取り消す（箱には「取り消し」として残る）
    if (!Object.keys(r.data).filter(function (k) { return k !== 'fixed_by'; }).length) { r.data = ex.data || {}; r.deleted = true; }
    keep(r);
    return true;
  }
  function byTab(tab, removed) {
    return listNow().filter(function (c) { return !c.excl && !!c.removed === !!removed && (tab === '妊鑑' ? isPreg(c) : !isPreg(c)); })
      .sort(function (a, b) { return a.pos - b.pos; });
  }
  function setEdit(cow, patch) {
    if (!S.listDate) return;
    var cur = edits()[cow], rec = recFor(cow, S.listDate, 'リスト', true);
    rec.data = Object.assign({}, cur ? cur.d : {}, patch);
    if (S.fix) { rec.data.cid = S.fix.cid; rec.data.cby = S.fix.by; rec.data.since = S.fix.since; }
    keep(rec);
    renderList();
  }
  function move(cow, d) {
    var rows = byTab(S.tab), i = rows.map(function (c) { return c.cow_id; }).indexOf(cow), j = i + d;
    if (i < 0 || j < 0 || j >= rows.length) return;
    var far = rows[j + d];
    setEdit(cow, { pos: far ? (rows[j].pos + far.pos) / 2 : rows[j].pos + d * 1000 });
  }

  // ロボットのネック番号（a077 など）でも探す（2026-11-22 本人）。4桁は数字のキーボードのまま打てるよう、
  // 「a」は横のボタンで付け外しする（数字のキーボードには a が無い。F.find は a077 をレリーの名前として探す）
  function aKey(id) { return '<button type="button" class="akey" data-akey="' + id + '" aria-label="ネックの番号（a）で探す">a</button>'; }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-akey]');
    if (!b) return;
    var q = document.getElementById(b.getAttribute('data-akey'));
    if (!q) return;
    q.value = /^a/i.test(q.value) ? q.value.slice(1) : 'a' + q.value;
    b.classList.toggle('on', /^a/i.test(q.value));
    q.focus();
    if (q.oninput) q.oninput();
  });

  // ---------- 2つの入り方（2026-11-22 本人） ----------
  // 1 1頭ずつ: 4桁・a番号で探して、その牛の結果を入れる（リストは要らない）
  // 2 リスト: 「リストを作る」→ 候補（PC が前日に作る案＝レリー22・23・分娩・処置・未経産）→ 選ぶ → 「リスト確定」→ そのリストで検診して入れる
  // 選ぶ画面は S.pick。選んだ牛は S.sel、4桁で足した牛は S.pickAdd。確定は今までの fixList（外した牛は removed で残る＝あとで戻せる）
  function candidates() {
    var ex = exclMap(), pg = pregMap(), seen = {}, out = [];
    var push = function (c) { if (!c || seen[c.cow_id] || ex[c.cow_id] || pg[c.cow_id]) return; seen[c.cow_id] = 1; out.push(c); };
    S.list.forEach(function (c) { if (!tooEarly(c)) push(c); });
    // 確定したリストの牛も候補に戻す（選んでいた牛はそのまま。選ばなかった牛は、分娩後40日前なら出さない）
    if (S.fix) listNow().sort(function (a, b) { return a.pos - b.pos; }).forEach(function (c) { if (!(c.removed && tooEarly(c))) push(c); });
    (S.pickAdd || []).forEach(push);
    return out;
  }
  function startPick() {
    var cur = {};
    if (S.fix) listNow().forEach(function (c) { if (!c.removed) cur[c.cow_id] = 1; });
    S.pick = true; S.sel = {}; S.pickAdd = []; S.edit = false;
    candidates().forEach(function (c) { S.sel[c.cow_id] = S.fix ? !!cur[c.cow_id] : true; });
  }
  function pickFix() {
    var rows = candidates().map(function (c) {
      return { c: c, removed: !S.sel[c.cow_id], added: !!c.added || (S.pickAdd || []).indexOf(c) >= 0 };
    });
    var n = rows.filter(function (x) { return !x.removed; }).length;
    if (!n) { alert('牛が1頭も選ばれていません。'); return; }
    var date = workDate();
    fixList(rows, S.fix && S.fix.date === date ? S.fix.since : date, date);
    S.pick = false; S.sel = {}; S.pickAdd = [];
  }
  function pickHtml() {
    var cs = candidates(), nOn = cs.filter(function (c) { return S.sel[c.cow_id]; }).length;
    var h = '<div class="rlisthead"><div class="rlt"><b>' + F.esc(F.md(workDate())) + ' のリストを作る</b> <span class="small muted">' +
      (S.pcDate ? F.md(S.pcDate) + ' に PC が作った候補・' : '') + cs.length + ' 頭</span></div>' +
      '<div class="rbtns"><button type="button" class="chipbtn" data-pickall="1">全部選ぶ</button>' +
      '<button type="button" class="chipbtn" data-pickall="0">全部外す</button>' +
      '<button type="button" class="chipbtn" data-pickcancel="1">やめる</button></div></div>' +
      '<p class="small muted">押すと ✓ が付きます（もう一度押すと外れます）。候補に無い牛は、上の「1頭ずつ」で探して「＋ リストに足す」。</p>';
    if (!cs.length) h += F.none('候補がまだありません（検診の前日に PC が作ります）。上で4桁を打って牛を足せます。');
    ['妊鑑', '検診'].forEach(function (t) {
      var g = cs.filter(function (c) { return t === '妊鑑' ? isPreg(c) : !isPreg(c); });
      if (!g.length) return;
      var on = g.filter(function (c) { return S.sel[c.cow_id]; }).length;
      h += '<h3 class="pickhd">' + (t === '妊鑑' ? '妊娠鑑定' : '繁殖検診') + ' <span class="small muted">' + on + ' / ' + g.length + ' 頭</span></h3><ul class="hits picks">' +
        g.map(function (c) {
          var sel = !!S.sel[c.cow_id];
          var facts = factsHtml(c, true);
          return '<li><button type="button" class="pickrow' + (sel ? ' on' : '') + (openLong(c) ? ' alert' : '') + '" data-pick="' + c.cow_id + '" aria-pressed="' + sel + '">' +
            '<span class="pk">' + (sel ? '✓' : '') + '</span><span class="no">' + F.no(c.cow_id, c.mgmt_no) + '</span><span class="pb">' +
            reasonHtml(c) + alertChip(c) + (c.added ? ' <span class="chip out">足した</span>' : '') +
            (facts ? '<br><span class="small muted">' + facts + '</span>' : '') +
            (c.note ? '<br><span class="small">' + F.esc(c.note) + '</span>' : '') + '</span></button></li>';
        }).join('') + '</ul>';
    });
    h += '<div class="pickfoot"><button type="button" class="wide primary" data-pickfix="1"' + (nOn ? '' : ' disabled') + '>リスト確定（' + nOn + ' 頭）</button></div>';
    return h;
  }

  function renderList() {
    if (F.tabOf() !== 'repro') return;
    settle();
    var html = head('list') + datePicker() +
      // 4桁で探す（2026-11-14 本人）。リストの牛もリストに無い牛も、ここから開ける
      '<div class="rsearch"><div class="rway"><b>1頭ずつ入力</b> <span class="small muted">4桁 か a番号で探して、結果を入れる</span></div>' +
      '<div class="aq">' + aKey('rq') + '<input id="rq" type="search" inputmode="numeric" pattern="[0-9]*" placeholder="4桁 か a番号" autocomplete="off" aria-label="4桁かネックの番号で探す"></div>' +
      '<ul class="hits" id="rhits"></ul></div>';
    if (workDate() !== localDate()) {
      html += '<div class="rnote warn">' + F.esc(F.day(workDate())) + ' のリストを見ています（入れると、この日の記録になります）。' +
        '<button type="button" class="chipbtn" data-goto="' + localDate() + '">今日に戻る</button></div>';
    }
    var now = listNow();
    if (S.pick) {
      html += pickHtml();
    } else if (!S.fix) {
      // まだ確定したリストが無い: 「リストを作る」から（PC の案をそのまま並べない）
      html += F.box('検診リスト（' + F.esc(F.day(workDate())) + '）', '<p class="small muted">この日のリストはまだありません。候補（' +
        (S.list.length ? F.md(S.pcDate) + ' に PC が作った ' + S.list.length + ' 頭' : 'まだありません') +
        '）から、診る牛を選んでリストにします。日付は いちばん上の「入力の日」で変えられます。</p>' +
        '<button type="button" class="wide primary" data-pickstart="1">' + F.esc(F.md(workDate())) + ' のリストを作る</button>');
    } else if (!now.length) {
      html += F.box('検診リスト', F.none('リストがまだ箱にありません。訪問の前に PC で「J_検診リストを作る」を押すと出ます。' +
        '上の「4桁で探す」から牛を足して、ここでリストを作ることもできます。'));
    } else {
      var tabs = ['妊鑑', '検診'], act = now.filter(function (c) { return !c.removed && !c.excl; }), n = act.length;
      // PC の新しい案に入れ替える帯は出さない（2026-11-23。リストはその日のもの。作り直すなら「リストを作り直す」）
      var left = act.filter(function (c) { return stateOf(c) !== 'done'; }).length, dr = null;
      // いまのタブが全部済んで、もう一方に残りがあれば、そちらを開く（入れるたびに減っていき、残りの牛がすぐ見える）
      var pgm0 = pregMap(), todoIn = function (t) { return byTab(t).filter(function (c) { return !pgm0[c.cow_id] && stateOf(c) !== 'done'; }).length; };
      if (!S.edit && !todoIn(S.tab)) { var oth = S.tab === '妊鑑' ? '検診' : '妊鑑'; if (todoIn(oth)) S.tab = oth; }
      // 見出しは1行（2026-11-19。前は箱で 130px あり、1頭目が下に押されていた）
      html += '<div class="rlisthead"><div class="rlt"><b>検診リスト</b> <span class="small muted">' +
        (S.fix ? '<span class="ok">✓ 確定</span> ' + F.md(S.fix.date) + (S.fix.by ? ' ' + F.esc(nameOf(S.fix.by)) : '') + '・' + n + ' 頭'
               : F.md(S.listDate) + ' の案・' + n + ' 頭') + '</span></div>' +
        '<div class="rbtns"><button type="button" class="chipbtn' + (S.edit ? ' on' : '') + '" data-edit="1">' + (S.edit ? '✓ 直し終わり' : '✎ 直す') + '</button>' +
        '<a class="chipbtn" href="#/repro/report">📄 一覧とレポート</a>' +
        '<button type="button" class="chipbtn" data-pickstart="1">リストを作り直す</button></div>' +
        '<div class="rdel"><button type="button" class="link danger" data-dellist="1">🗑 このリストを削除</button></div></div>';
      // 確定の帯。まだなら大きなボタン、確定したあとに PC の新しい案があれば入れ替えを選べる
      if (!S.fix) {
        html += '<div class="rnote warn"><b>まだ確定していません。</b>足す・外す・並べ替えをしてから確定すると、PC がリストを作り直しても、このリストは変わりません。' +
          '<button type="button" class="wide primary" data-fix="1">このリストで確定する（' + n + ' 頭）</button></div>';
      } else if (dr) {
        html += '<div class="rnote"><b>PC の新しい案があります</b>（' + F.md(dr.date) + ' 作成・' + dr.n + ' 頭。いまのリストに無い牛 ' + dr.plus +
          ' 頭・案から消えた牛 ' + dr.minus + ' 頭）。<div class="seg"><button type="button" data-swap="1">入れ替える<br><span class="small">足した牛・外した牛・並び・✓ を引き継ぐ</span></button>' +
          '<button type="button" data-swap="0">次の検診として確定<br><span class="small">引き継がない</span></button></div></div>';
      }
      html += '<div class="rleft" id="rleft">' + (left ? '<b>残り ' + left + ' 頭</b>' : '<b class="ok">✓ 全頭 入力済み</b>') +
        '<span class="small muted">（全 ' + n + ' 頭・済み ' + (n - left) + '）</span>' +
        '</div>' +
        (left ? '' : '<div class="rnote rfin"><b>✓ 全頭おわりました。</b>「一覧とレポート」で結果を確かめ、農家さんへ PDF を送ってください。' +
          '繁殖DC へは 12時・15時に自動で入ります。<a class="wide primary btnlink" href="#/repro/report">📄 一覧とレポート（PDF）へ</a></div>') +
        (S.flashMsg ? '<p class="rflash small ok">' + F.esc(S.flashMsg) + '</p>' : '') +
        '<div class="seg">' + tabs.map(function (t) {
          var rows = byTab(t), done = rows.filter(function (c) { return stateOf(c) === 'done'; }).length;
          return '<button type="button" data-rtab="' + t + '"' + (S.tab === t ? ' class="on"' : '') + '>' +
            (t === '妊鑑' ? '妊娠鑑定' : '繁殖検診') + ' ' + done + '/' + rows.length + '</button>';
        }).join('') + '</div>';
      // 入力済みは下の「入力済み（N頭）」にたたむ。リストを直しているあいだは全部を並べる（並び替えのため）
      var pgm = pregMap(), pgOut = S.edit ? [] : byTab('妊鑑').concat(byTab('検診')).filter(function (c) { return pgm[c.cow_id]; });
      var all = byTab(S.tab).filter(function (c) { return S.edit || !pgm[c.cow_id]; });
      var todo = S.edit ? all : all.filter(function (c) { return stateOf(c) !== 'done'; });
      var fin = S.edit ? [] : all.filter(function (c) { return stateOf(c) === 'done'; });
      if (!todo.length) html += F.none(all.length ? '✓ このタブの牛はぜんぶ入力済みです。' : 'このタブの牛はいません。');
      var row = function (c) {
        var got = inputsOf(c.cow_id), st = stateOf(c);
        var facts = factsHtml(c, true);
        var me = F.me();
        var body = '<span class="no">' + F.no(c.cow_id, c.mgmt_no) + '</span><span>' + reasonHtml(c) + alertChip(c) +
          (c.isNew ? ' <span class="chip out">新</span>' : '') + (st === 'part' ? ' <span class="chip out">途中</span>' : '') +
          (c.repro_status ? '<span class="small muted">（' + F.esc(c.repro_status) + '）</span>' : '') +
          (facts ? '<br><span class="small muted">' + facts + '</span>' : '') +
          (c.note ? '<br><span class="small">' + F.esc(c.note) + '</span>' : '') +
          (got.length ? '<br><span class="small ' + (st === 'part' ? 'warn' : 'ok') + '">' + (st === 'part' ? '途中：' : '✓ ') + F.esc(got.map(function (r) {
            var who = r.by || r.entered_name || '';
            return sumAll(r.data) + (who && who !== me ? '（' + nameOf(who) + '）' : '');
          }).join('｜')) + '</span>' : '') +
          '</span>';
        if (S.edit) {
          return '<li class="editrow"><div class="editbody">' + body + '</div><div class="editbtns">' +
            '<button type="button" data-up="' + c.cow_id + '" aria-label="上へ">↑</button>' +
            '<button type="button" data-down="' + c.cow_id + '" aria-label="下へ">↓</button>' +
            '<button type="button" class="danger" data-rm="' + c.cow_id + '">外す</button></div></li>';
        }
        return '<li id="rc' + c.cow_id + '"' + (openLong(c) ? ' class="alert"' : '') + '><a href="#/repro/cow/' + c.cow_id + '"' + (st === 'done' ? ' class="done"' : st === 'part' ? ' class="part"' : '') + '>' + body + '</a></li>';
      };
      html += '<ul class="hits">' + todo.map(row).join('') + '</ul>';
      if (fin.length) {
        html += '<details class="rdone" id="rdone"' + (S.doneOpen ? ' open' : '') + '><summary>✓ 入力済み（' + fin.length + ' 頭）・押すと開く</summary>' +
          '<ul class="hits">' + fin.map(row).join('') + '</ul></details>';
      }
      if (pgOut.length) {
        html += '<details class="rdone rgone"><summary>妊鑑＋でリストから外した牛（' + pgOut.length + ' 頭）・押すと開く</summary><ul class="list">' + pgOut.map(function (c) {
          return '<li><a href="#/repro/cow/' + c.cow_id + '"><b>' + F.no(c.cow_id, c.mgmt_no) + '</b></a> <span class="small muted">' +
            F.md(pgm[c.cow_id].date) + ' 妊鑑＋（押し間違いは牛を開いて直す）</span></li>';
        }).join('') + '</ul></details>';
      }
      var gone = byTab('妊鑑', true).concat(byTab('検診', true));
      if (gone.length) {
        // 選ばなかった候補はここ（たたんでおく。押すと開いて「戻す」）
        html += '<details class="rdone rgone"><summary>選ばなかった候補・外した牛（' + gone.length + ' 頭）・押すと開く</summary><ul class="list">' + gone.map(function (c) {
          return '<li><b>' + F.no(c.cow_id, c.mgmt_no) + '</b> ' + F.esc(c.reason || '') +
            ' <button type="button" class="link" data-back="' + c.cow_id + '">戻す</button></li>';
        }).join('') + '</ul></details>';
      }
    }
    html += pastHtml();
    var exm = exclMap(), exIds = Object.keys(exm);
    if (exIds.length) {
      html += F.box('繁殖除外（' + exIds.length + '頭）', '<p class="small muted">検診リストには出しません（次の分娩まで）。4桁で探せば開けます。</p><ul class="list">' +
        exIds.map(function (id) {
          var r = exm[id], led = F.byId()[id] || {}, who = r.by || r.entered_name || '';
          return '<li><a href="#/repro/cow/' + id + '"><b>' + F.no(id, led.mgmt_no) + '</b></a> <span class="small muted">' + F.md(r.date) + ' から' +
            (who && who !== F.me() ? '（' + F.esc(nameOf(who)) + '）' : '') + '</span> ' +
            '<button type="button" class="link" data-exoff="' + id + '">除外をやめる</button></li>';
        }).join('') + '</ul>');
    }
    html += historyHtml(workDate());
    F.app.innerHTML = html;
    bar();
    F.app.oninput = null;
    S.flashMsg = '';
    var dn = document.getElementById('rdone');
    if (dn) dn.ontoggle = function () { S.doneOpen = dn.open; };
    // OK で戻ってきたら: 済んだ牛は下へたたんだので、残りの先頭（「残り N 頭」）を見せる。途中の牛はその行を光らせる
    if (S.back) {
      var bc = listNow().filter(function (c) { return c.cow_id === S.back; })[0], el = document.getElementById('rc' + S.back);
      S.back = null;
      if (bc && stateOf(bc) === 'done' && !S.doneOpen) {
        var lf = document.getElementById('rleft');
        if (lf) window.scrollTo(0, Math.max(0, lf.getBoundingClientRect().top + window.scrollY - 64));
      } else if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); }
    }
    document.getElementById('rdate').onchange = function () {
      setWorkDate(this.value);
      ensureDate(workDate()).then(renderList);
    };
    F.app.onclick = function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-undo-id')) { if (undoById(b.getAttribute('data-undo-id'))) renderList(); return; }
      if (b.hasAttribute('data-redo-id')) { if (undoById(b.getAttribute('data-redo-id'), true)) renderList(); return; }
      if (b.hasAttribute('data-hist')) { S.hist = b.getAttribute('data-hist'); return renderList(); }
      if (b.hasAttribute('data-exoff')) {
        var xid = b.getAttribute('data-exoff');
        if (!confirm(String((F.byId()[xid] || {}).mgmt_no || xid.slice(5, 9)) + ' の繁殖除外をやめますか？')) return;
        if (setExcl(xid, false)) renderList();
        return;
      }
      if (b.hasAttribute('data-goto')) {
        setWorkDate(b.getAttribute('data-goto')); S.pick = false; S.edit = false;
        ensureDate(workDate()).then(function () { renderList(); window.scrollTo(0, 0); });
        return;
      }
      if (b.hasAttribute('data-dellist')) { if (deleteList()) { renderList(); window.scrollTo(0, 0); } return; }
      if (b.hasAttribute('data-pickstart')) { startPick(); renderList(); window.scrollTo(0, 0); return; }
      if (b.hasAttribute('data-pickcancel')) { S.pick = false; return renderList(); }
      if (b.hasAttribute('data-pickall')) { var all1 = b.getAttribute('data-pickall') === '1'; candidates().forEach(function (c) { S.sel[c.cow_id] = all1; }); return renderList(); }
      if (b.hasAttribute('data-pick')) { var pid = b.getAttribute('data-pick'); S.sel[pid] = !S.sel[pid]; return renderList(); }
      if (b.hasAttribute('data-pickfix')) { pickFix(); renderList(); window.scrollTo(0, 0); return; }
      if (b.hasAttribute('data-todo')) { S.todo = !S.todo; return renderList(); }
      if (b.hasAttribute('data-fix')) { fixNow(); S.edit = false; return renderList(); }
      if (b.hasAttribute('data-swap')) {
        var carry = b.getAttribute('data-swap') === '1';
        if (!confirm(carry ? 'PC の新しい案に入れ替えます。足した牛・外した牛・並び・入力済みの印は引き継ぎます。よいですか？'
                           : 'PC の新しい案を、次の検診のリストとして確定します。いまのリストの直しは引き継ぎません。よいですか？')) return;
        swapList(carry);
        return renderList();
      }
      if (b.hasAttribute('data-rtab')) { S.tab = b.getAttribute('data-rtab'); return renderList(); }
      if (b.hasAttribute('data-edit')) { S.edit = !S.edit; return renderList(); }
      if (b.hasAttribute('data-up')) return move(b.getAttribute('data-up'), -1);
      if (b.hasAttribute('data-down')) return move(b.getAttribute('data-down'), 1);
      if (b.hasAttribute('data-rm')) return setEdit(b.getAttribute('data-rm'), { removed: true });
      if (b.hasAttribute('data-back')) return setEdit(b.getAttribute('data-back'), { removed: false });
      if (b.hasAttribute('data-add') && S.pick) {
        var aid = b.getAttribute('data-add'), led = F.byId()[aid] || {};
        var atab = b.getAttribute('data-addtab') || S.tab;
        if (!candidates().some(function (c) { return c.cow_id === aid; }))
          S.pickAdd.push({ cow_id: aid, mgmt_no: led.mgmt_no, reason: atab === '妊鑑' ? '手で追加・妊鑑' : '手で追加', added: true });
        S.sel[aid] = true;
        return renderList();
      }
      if (b.hasAttribute('data-add')) {
        var id = b.getAttribute('data-add'), on = listNow().filter(function (c) { return c.cow_id === id; })[0];
        if (on) return setEdit(id, { removed: false });
        return setEdit(id, { added: true, removed: false, tab: S.tab });
      }
    };
    var q = document.getElementById('rq'), hits = document.getElementById('rhits');
    q.oninput = function () {
      var on = {}, exq = exclMap();
      listNow().forEach(function (c) { if (!c.removed) on[c.cow_id] = 1; });
      var lc = {};
      listNow().forEach(function (c) { lc[c.cow_id] = c; });
      hits.innerHTML = F.find(q.value).slice(0, 8).map(function (c) {
        var l = lc[c.cow_id], tag = (exq[c.cow_id] ? '繁殖除外中・' : '') + (l ? (l.removed ? 'リストから外した牛' : 'リスト：' + (l.reason || '')) : 'リストに無い牛');
        return '<li class="editrow"><a class="editbody" href="#/repro/cow/' + c.cow_id + '"><span class="no">' + F.no(c) + '</span><span>' +
          F.esc(c.name || '') + '<br><span class="small muted">' + F.esc(tag) + '・' + F.day(c.birth_date) + '生</span></span></a>' +
          (S.pick ? (S.sel[c.cow_id] ? '' : '<div class="editbtns"><button type="button" data-addtab="妊鑑" data-add="' + c.cow_id + '">＋ 妊鑑</button>' +
                      '<button type="button" data-addtab="検診" data-add="' + c.cow_id + '">＋ 検診</button></div>')
           : S.fix && !on[c.cow_id] ? '<div class="editbtns"><button type="button" data-add="' + c.cow_id + '">＋ ' +
            (S.tab === '妊鑑' ? '妊鑑' : '検診') + 'に足す</button></div>' : '') + '</li>';
      }).join('');
    };
  }


  // ---------- 検診レポート（2026-11-11 本人「検診が終わったらすぐ、今日記録した牛のレポートを農家に PDF で」） ----------
  // 1.概要 2.区分別の結果 3.次回までの予定（案） 4.処置表 5.確認事項。
  // PDF は外の部品を使わずに作る: 画面と同じ絵を canvas に描き、その絵（JPEG）を1ページずつ PDF に入れる。
  var FARM_NAME = '白川牧場';
  function addDays(d, n) {
    var t = new Date(d + 'T00:00:00');
    t.setDate(t.getDate() + n);
    return localDate(t);
  }
  function md(d) { return Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10)); }
  // SS（ショートシンク）は全部午前で PG → PG → E2 → 発情 の4日間。
  //   SS    … 1回目の PG は獣医が当日に打った。あす・あさって・しあさってをお願いする
  //   NdS   … N日後から4日間（4dS を 11日に決めたら 15PG・16PG・17E2・18発情）
  //   シダー … 8日間入れておく（11日に入れたら 19抜去＋PG・20PG・21E2・22発情）
  //   短縮SS   … PG（当日・獣医）→ E2（あす）の2日間。発情はその次の日
  //   蓄膿PG×2 … PG を2日間。当日は獣医、あすだけ農家さん
  function schedule(tr, d) {
    if (tr === '短縮SS') return [md(d) + ' 済', '—', md(addDays(d, 1)), md(addDays(d, 2))];
    if (tr === '蓄膿PG×2') return [md(d) + ' 済', md(addDays(d, 1)), '—', '—'];
    var m = /^(\d)dS$/.exec(tr), s;
    if (tr === 'SS') s = 0; else if (m) s = Number(m[1]); else if (tr === 'シダー') s = 8; else return null;
    return [md(addDays(d, s)) + (tr === 'SS' ? ' 済' : (tr === 'シダー' ? ' 抜去＋PG' : '')),
            md(addDays(d, s + 1)), md(addDays(d, s + 2)), md(addDays(d, s + 3))];
  }
  function reportData(d) {
    var s = store(), by = {};
    var mine = Object.keys(s).map(function (k) { return s[k]; });
    var ids = mine.map(function (r) { return r.id; });
    var rows = mine.concat(S.server.filter(function (r) { return ids.indexOf(r.id) < 0; })).filter(function (r) {
      return r.date === d && !r.deleted && (r.kind === '妊娠鑑定' || r.kind === '繁殖検診');
    }).sort(function (a, b) { return String(a.updated_at || '').localeCompare(String(b.updated_at || '')); });
    rows.forEach(function (r) {
      var o = by[r.cow_id] = by[r.cow_id] || { cow_id: r.cow_id, treatment: [] }, x = r.data || {};
      Object.keys(x).forEach(function (k) {
        if (k === 'treatment') [].concat(x[k] || []).forEach(function (t) { if (o.treatment.indexOf(t) < 0) o.treatment.push(t); });
        else if (k === 'note' && o.note && o.note !== x[k]) o.note += ' ' + x[k];
        else o[k] = x[k];
      });
    });
    var led = F.byId(), onList = {};
    listNow().forEach(function (c) { onList[c.cow_id] = c; });
    var cows = Object.keys(by).map(function (id) {
      var o = by[id];
      o.no = String((onList[id] && onList[id].mgmt_no) || (led[id] && led[id].mgmt_no) || id.slice(5, 9));
      var tr = o.treatment, has = function (t) { return tr.indexOf(t) >= 0; };
      var ss = tr.filter(function (t) { return t === 'SS' || /^\ddS$/.test(t) || t === '短縮SS'; }).length;
      var t1 = ss ? 'SS' : has('シダー') ? 'シダー' : has('蓄膿PG×2') ? 'PG' : has('LH') ? 'LH' : has('E2') ? 'E2' : has('薬注') ? '薬注' : has('発情') ? '発情' :
        has('出血') ? '出血' : has('様子見') ? '様子見' : has('除外') ? '除外' : '';
      o.group = o.preg_check === '＋' ? '妊娠＋' : o.preg_check === '−' ? '妊娠せず' + (t1 ? '・' + t1 : '') :
        o.preg_check ? o.preg_check : (t1 || '検診のみ');
      var ov = function (side, v) { return v ? side + String(v).replace(/・/g, ' ') : ''; };
      o.text = [o.preg_check === '＋' ? '妊娠＋' : o.preg_check === '−' ? '−' : (o.preg_check || ''),
                o.twin && o.twin !== '単胎' ? o.twin : '', ov('右', o.ov_right), ov('左', o.ov_left),
                o.uterus && o.uterus !== '正常' ? o.uterus : '', o.m_score != null ? 'm' + o.m_score : '',
                tr.join(' '), o.drug ? '（' + o.drug + '）' : '', o.note || '']
        .filter(Boolean).join(' ');
      o.prev = S.prevAll[id] || {};                       // 前回の BCS・RF（renderReport が先に読む）
      return o;
    });
    // BCS・RF は前回と並べた表にする（2026-11-14 本人「前回の値と並べて見たい」）
    var fmt = function (v, fx) { return v == null ? '—' : Number(v).toFixed(fx); };
    var was = function (p, fx) { return p ? p.v.toFixed(fx) + '（' + md(p.date) + '）' : '—'; };
    var dif = function (v, p, fx) {
      if (v == null || !p) return '';
      var x = Number(v) - p.v;
      return (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x).toFixed(fx);
    };
    var scores = cows.filter(function (o) { return o.bcs != null || o.rumen_fill != null; })
      .sort(function (a, b) { return a.no.localeCompare(b.no); })
      .map(function (o) {
        return [o.no, fmt(o.bcs, 2), was(o.prev.bcs, 2), dif(o.bcs, o.prev.bcs, 2),
                fmt(o.rumen_fill, 0), was(o.prev.rumen_fill, 0), dif(o.rumen_fill, o.prev.rumen_fill, 0)];
      });
    var order = ['妊娠＋', '妊娠せず', '再妊鑑', '流産・胚死滅', 'SS', 'シダー', 'PG', 'LH', 'E2', '薬注', '発情', '出血', '様子見', '除外', '検診のみ'];
    var rank = function (g) { for (var i = 0; i < order.length; i++) if (g.indexOf(order[i]) === 0) return i; return order.length; };
    cows.sort(function (a, b) { return rank(a.group) - rank(b.group) || a.group.localeCompare(b.group) || a.no.localeCompare(b.no); });
    var groups = [];
    cows.forEach(function (o) {
      var g = groups.filter(function (x) { return x[0] === o.group; })[0];
      if (g) g[1]++; else groups.push([o.group, 1]);
    });
    // 4. 処置表
    var sched = [], other = [];
    cows.forEach(function (o) {
      o.treatment.forEach(function (t) {
        var x = schedule(t, d);
        if (x) sched.push([o.no].concat(x).concat([t === 'SS' ? 'SS（当日PG）' : t === 'シダー' ? 'シダー（8日間）' :
          t === '短縮SS' ? '短縮SS（PG・E2）' : t === '蓄膿PG×2' ? '蓄膿 PG×2' : t.replace('dS', '日後からSS')]));
      });
    });
    sched.sort(function (a, b) {
      // 1回目の PG の日の順（年をまたぐ 12月→1月 も正しく並ぶよう、検診の日より前の月は翌年とみなす）
      var k = function (r) { var m = /^(\d+)\/(\d+)/.exec(r[1]), mo = Number(m[1]); return (mo < Number(d.slice(5, 7)) ? mo + 12 : mo) * 100 + Number(m[2]); };
      return k(a) - k(b) || a[0].localeCompare(b[0]);
    });
    // 3. 次回までの予定（案）
    var nos = function (f) { return cows.filter(f).map(function (o) { return o.no; }); };
    var has = function (t) { return function (o) { return o.treatment.indexOf(t) >= 0; }; };
    var plan = [];
    var push = function (list, text) { if (list.length) plan.push(list.join('、') + '：' + text); };
    push(nos(function (o) { return o.preg_check === '再妊鑑'; }), '次回 再妊鑑');
    push(sched.filter(function (r) { return r[5] !== '蓄膿 PG×2'; }).map(function (r) { return r[0]; })
           .filter(function (v, i, a) { return a.indexOf(v) === i; }),
         '処置表のとおり。発情の日に授精（またはET）、授精後28日から妊娠鑑定');
    push(nos(has('蓄膿PG×2')), '蓄膿。あすも PG（処置表）、次回再検');
    push(nos(function (o) { return /嚢腫/.test(String(o.ov_left) + String(o.ov_right)) && o.treatment.indexOf('除外') < 0; }), '嚢腫。次回再検');
    push(nos(has('様子見')), '様子見。次回再検');
    push(nos(has('発情')), '発情。授精・ET の確認');
    push(nos(has('出血')), '出血。次回確認');
    push(nos(has('LH')), 'LH。次回再検');
    push(nos(has('E2')), 'E2。次回再検');
    push(nos(has('薬注')), '薬注。次回再検');
    push(nos(has('除外')), '繁殖から除外（次の分娩まで検診リストに載せません）');
    // 5. 確認事項
    var check = [];
    var missRows = listNow().filter(function (c) { return !c.removed && !c.excl && !by[c.cow_id]; }).sort(function (a, b) { return a.pos - b.pos; });
    var miss = missRows.map(function (c) { return String(c.mgmt_no || ''); });
    if (miss.length) check.push('今回記載のない牛（' + miss.join('、') + '）：未検診');
    var nomm = nos(function (o) {
      return parseOv(o.ov_left).concat(parseOv(o.ov_right)).some(function (x) { return (x.t === 'CL' || x.t === 'F') && !x.mm; });
    });
    if (nomm.length) check.push(nomm.join('、') + '：卵巣所見の大きさ（mm）が未入力');
    var nopc = listNow().filter(function (c) { return !c.removed && isPreg(c) && by[c.cow_id] && !by[c.cow_id].preg_check; })
      .map(function (c) { return String(c.mgmt_no || ''); });
    if (nopc.length) check.push(nopc.join('、') + '：妊娠鑑定の結果が未入力');
    return { date: d, cows: cows, groups: groups, sched: sched, other: other, plan: plan, check: check, scores: scores, miss: missRows };
  }

  // canvas に描く（A4 を 150dpi で 1240×1754）
  function drawReport(R) {
    var W = 1240, H = 1754, M = 96, pages = [], ctx, y;
    var FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo","Noto Sans JP",sans-serif';
    function page() {
      var c = document.createElement('canvas');
      c.width = W; c.height = H;
      ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      ctx.textBaseline = 'middle';
      pages.push(c); y = M;
    }
    function need(h) { if (y + h > H - M) page(); }
    function font(px, bold) { ctx.font = (bold ? 'bold ' : '') + px + 'px ' + FONT; }
    function wrap(text, maxW) {
      var out = [], line = '';
      String(text).split('').forEach(function (ch) {
        if (ctx.measureText(line + ch).width > maxW && line) { out.push(line); line = ch; } else line += ch;
      });
      out.push(line);
      return out;
    }
    function title(t) { need(60); font(40, true); ctx.fillStyle = '#000'; ctx.textAlign = 'left'; ctx.fillText(t, M, y + 22); y += 56; }
    function h2(t) { need(110); y += 26; font(28, true); ctx.fillStyle = '#000'; ctx.textAlign = 'left'; ctx.fillText(t, M, y + 16); y += 40; }
    function para(t, color) {
      font(24);
      wrap(t, W - 2 * M).forEach(function (ln) {
        need(34); ctx.fillStyle = color || '#000'; ctx.textAlign = 'left'; ctx.fillText(ln, M, y + 16); y += 34;
      });
    }
    function table(heads, rows, widths, aligns) {
      var x0 = M, rowH = 36;
      function cells(vals, isHead, lines) {
        var h = rowH * Math.max.apply(null, lines.map(function (l) { return l.length; }));
        need(h);
        var x = x0;
        vals.forEach(function (v, i) {
          ctx.fillStyle = isHead ? '#2F5597' : '#fff';
          ctx.fillRect(x, y, widths[i], h);
          ctx.strokeStyle = '#999'; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, widths[i], h);
          ctx.fillStyle = isHead ? '#fff' : '#000';
          font(24, isHead || v.bold);
          var al = isHead ? 'center' : (aligns && aligns[i]) || 'left';
          ctx.textAlign = al;
          lines[i].forEach(function (ln, j) {
            ctx.fillText(ln, al === 'center' ? x + widths[i] / 2 : al === 'right' ? x + widths[i] - 10 : x + 10, y + rowH * j + rowH / 2);
          });
          x += widths[i];
        });
        y += h;
      }
      font(24, true);
      cells(heads, true, heads.map(function (v) { return [v]; }));
      rows.forEach(function (r) {
        font(24, r.bold);
        var vals = r.map(function (v) { return { toString: function () { return String(v); }, bold: r.bold }; });
        cells(vals, false, r.map(function (v, i) { return wrap(String(v), widths[i] - 20); }));
      });
    }
    page();
    title('繁殖検診報告 ' + R.date.replace(/-/g, '/'));
    para('農場：' + FARM_NAME + '　実施日：' + R.date.replace(/-/g, '/'));
    h2('1. 概要');
    var sum = R.groups.map(function (g) { return [g[0], g[1]]; }), tot = ['合計', R.cows.length];
    tot.bold = true;
    table(['区分', '頭数'], sum.concat([tot]), [300, 200], ['left', 'right']);
    h2('2. 区分別の結果');
    table(['区分', '牛番号', '所見・処置'], R.cows.map(function (o) { return [o.group, o.no, o.text]; }), [250, 130, W - 2 * M - 380], ['left', 'right', 'left']);
    h2('3. BCS・ルーメンフィル（前回との比較）');
    if (R.scores.length) {
      table(['牛番号', 'BCS', '前回', '差', 'RF', '前回', '差'], R.scores, [130, 120, 230, 110, 100, 230, 110],
            ['right', 'center', 'center', 'center', 'center', 'center', 'center']);
    } else para('・今回 BCS・ルーメンフィルの記録はありません');
    h2('4. 次回までの予定（案）');
    (R.plan.length ? R.plan : ['とくになし']).forEach(function (t) { para('・' + t); });
    h2('5. 処置表（SS＝ショートシンク。処置はすべて午前）');
    if (R.sched.length) {
      table(['牛番号', 'PG', 'PG', 'E2', '発情', '内容'], R.sched, [130, 230, 130, 130, 130, W - 2 * M - 750],
            ['right', 'center', 'center', 'center', 'center', 'left']);
      y += 8;
      para('※「済」は獣医が当日に打った分です。「抜去＋PG」はシダーを抜いて PG を打つ日です。');
    } else para('・今回 SS・シダー・PG の牛はいません');
    R.other.forEach(function (t) { para('・' + t); });
    h2('6. 確認事項');
    (R.check.length ? R.check : ['とくになし']).forEach(function (t) { para('・' + t, R.check.length ? '#C00000' : '#000'); });
    return pages;
  }

  // 絵（JPEG）を1ページずつ入れただけの PDF を組む
  function pdfFrom(pages) {
    var enc = function (str) { var a = new Uint8Array(str.length); for (var i = 0; i < str.length; i++) a[i] = str.charCodeAt(i) & 255; return a; };
    var parts = [], offs = [], pos = 0;
    var put = function (u) { parts.push(u); pos += u.length; };
    var obj = function (n, head, stream) {
      offs[n] = pos;
      put(enc(n + ' 0 obj\n' + head + (stream ? '\nstream\n' : '\n')));
      if (stream) { put(stream); put(enc('\nendstream\n')); }
      put(enc('endobj\n'));
    };
    put(enc('%PDF-1.4\n'));
    var n = pages.length, kids = [];
    pages.forEach(function (c, i) {
      var b64 = c.toDataURL('image/jpeg', 0.9).split(',')[1], bin = atob(b64), img = enc(bin);
      var pg = 3 + i * 3, ct = pg + 1, im = pg + 2;
      kids.push(pg + ' 0 R');
      var content = enc('q 595.28 0 0 841.89 0 0 cm /Im0 Do Q');
      obj(pg, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + ct + ' 0 R >>');
      obj(ct, '<< /Length ' + content.length + ' >>', content);
      obj(im, '<< /Type /XObject /Subtype /Image /Width ' + c.width + ' /Height ' + c.height +
          ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + img.length + ' >>', img);
    });
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Count ' + n + ' /Kids [' + kids.join(' ') + '] >>');
    var total = 3 + n * 3, xref = pos, t = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
    for (var i = 1; i < total; i++) t += ('0000000000' + offs[i]).slice(-10) + ' 00000 n \n';
    t += 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    put(enc(t));
    return new Blob(parts, { type: 'application/pdf' });
  }

  // その日に入れた牛の、前回の BCS・RF をまとめて読む（記録の BCS・RFS、PC が取り込んだ検診、箱にある入力）
  function loadPrevAll(d) {
    var ids = [];
    var s = store();
    Object.keys(s).map(function (k) { return s[k]; }).concat(S.server).forEach(function (r) {
      if (r.date === d && !r.deleted && (r.kind === '妊娠鑑定' || r.kind === '繁殖検診') && ids.indexOf(r.cow_id) < 0) ids.push(r.cow_id);
    });
    if (!ids.length) return Promise.resolve();
    var q = '?select=cow_id,date,bcs,rumen_fill&cow_id=in.(' + ids.join(',') + ')&date=lt.' + d;
    var q1 = F.get('cow_score' + q + '&order=date.desc&limit=1000').catch(function () { return []; });
    var q2 = F.get('v_repro_exam' + q + '&or=(bcs.not.is.null,rumen_fill.not.is.null)&order=date.desc&limit=1000').catch(function () { return []; });
    return Promise.all([q1, q2]).then(function (r) {
      var all = (r[0] || []).concat(r[1] || [], boxScores(ids, d)), out = {};
      ids.forEach(function (id) { out[id] = pickPrev(all.filter(function (x) { return x.cow_id === id; })); });
      S.prevAll = out;
    });
  }
  // 一覧とレポート（2026-11-14）: 上に入れた結果の一覧（行を押すと直せる）と未入力の牛、下に農家へ渡す PDF
  function renderReport() {
    if (F.tabOf() !== 'repro') return;
    var d = workDate();
    return loadPrevAll(d).then(function () { if (F.tabOf() === 'repro' && /^#\/repro\/report/.test(location.hash)) paintReport(d); });
  }
  function paintReport(d) {
    var R = reportData(d);
    var html = '<a class="back" href="#/repro">← リスト</a>' +
      '<div class="pickers rdate"><label class="small muted" for="rdate">入力の日</label><input id="rdate" type="date" value="' + d + '"></div>' +
      '<div class="head"><div class="name"><b>一覧とレポート</b></div><div class="id">' + F.day(d) + ' に入れた ' + R.cows.length + ' 頭' +
      (R.miss.length ? '・未入力 ' + R.miss.length + ' 頭' : '') + '</div></div>' +
      '<div id="rbar" class="rbar"></div>';
    if (R.cows.length) {
      html += F.box('入れた結果（' + R.cows.length + ' 頭）', '<p class="small muted">行を押すと、その牛の入力を直せます。</p><ul class="hits rres">' +
        R.cows.map(function (o) {
          var sc = [o.bcs != null ? 'BCS ' + Number(o.bcs).toFixed(2) + '（前回 ' + (o.prev.bcs ? o.prev.bcs.v.toFixed(2) : '—') + '）' : '',
                    o.rumen_fill != null ? 'RF ' + o.rumen_fill + '（前回 ' + (o.prev.rumen_fill ? o.prev.rumen_fill.v : '—') + '）' : ''].filter(Boolean).join('・');
          return '<li><a href="#/repro/cow/' + o.cow_id + '"><span class="no">' + F.esc(o.no) + '</span><span><span class="chip">' + F.esc(o.group) + '</span> ' +
            F.esc(o.text) + (sc ? '<br><span class="small muted">' + F.esc(sc) + '</span>' : '') + '</span></a></li>';
        }).join('') + '</ul>');
    }
    if (R.miss.length) {
      html += F.box('未入力（' + R.miss.length + ' 頭）', '<p class="rmiss">' + R.miss.map(function (c) {
        return '<a class="chipbtn" href="#/repro/cow/' + c.cow_id + '">' + F.no(c.cow_id, c.mgmt_no) + '</a>';
      }).join('') + '</p>');
    }
    if (!R.cows.length) {
      F.app.innerHTML = html + F.box('レポート', F.none('この日に入れた妊娠鑑定・繁殖検診がまだありません。'));
    } else {
      html += '<div class="head"><div class="name"><b>農家さんへ渡すレポート</b></div></div>' +
        '<div class="seg"><button type="button" class="primary" data-pdf="1">PDF を送る・保存する</button></div>' +
        '<p class="small muted" id="rpdfmsg">iPhone：送り先に LINE、「ファイルに保存」で OneDrive を選べます。PC：保存する場所（OneDrive のフォルダなど）を選べます。</p><div id="rpages"></div>';
      F.app.innerHTML = html;
      var pages = drawReport(R), box = document.getElementById('rpages');
      pages.forEach(function (c) { c.className = 'rpage'; box.appendChild(c); });
      F.app.onclick = function (e) {
        var b = e.target.closest('button');
        if (!b || !b.hasAttribute('data-pdf')) return;
        var name = '繁殖検診報告_' + d.replace(/-/g, '') + '.pdf', blob = pdfFrom(pages), msg = document.getElementById('rpdfmsg');
        var file = null;
        try { file = new File([blob], name, { type: 'application/pdf' }); } catch (err) { file = null; }
        // 2026-11-23 本人「PC からだと OneDrive や LINE に添付できなさそう」: PC（指で触らない画面）では保存先を選ぶ窓を出す。
        // OneDrive のフォルダを選べばそのまま OneDrive に入り、LINE（PC）にはそのファイルを引っぱって入れる。前に選んだフォルダを覚える
        var phone = (navigator.maxTouchPoints || 0) > 0 && /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent);
        if (!phone && window.showSaveFilePicker) {
          window.showSaveFilePicker({ suggestedName: name, id: 'repro-pdf', startIn: 'documents',
                                      types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] })
            .then(function (h) { return h.createWritable().then(function (w) { return w.write(blob).then(function () { return w.close(); }); }).then(function () { return h.name; }); })
            .then(function (nm) { if (msg) msg.textContent = nm + ' を保存しました。LINE（PC）には、このファイルをトークに引っぱって入れると添付できます。'; })
            .catch(function (err) { if (err && err.name !== 'AbortError' && msg) msg.textContent = '保存できませんでした: ' + err.message; });
          return;
        }
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: name }).catch(function () { /* やめたときは何もしない */ });
          return;
        }
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        if (msg) msg.textContent = name + ' を保存しました。';
      };
    }
    F.app.oninput = null;
    bar();
    document.getElementById('rdate').onchange = function () {
      setWorkDate(this.value);
      ensureDate(workDate()).then(renderReport);
    };
  }

  // ---------- 1頭の所見 ----------
  function cowRow() { return listNow().filter(function (c) { return c.cow_id === S.open; })[0] || null; }
  var current = null;                                   // いま開いている1件（控えの形）

  function renderCow() {
    if (F.tabOf() !== 'repro') return;
    var c = cowRow(), led = F.byId()[S.open] || {};
    if (!S.mode) {
      S.mode = c ? (inTab(c, S.tab) ? S.tab : (isPreg(c) ? '妊鑑' : '検診')) : '検診';
      // その日にもう入力がある種類を先に開く（入力済みを開いたら「直す」になる。別の種類で新しく入れてしまわない）
      var has = function (m) { return !recFor(S.open, workDate(), MODES[m][0]).fresh; };
      if (!has(S.mode)) { var alt = S.mode === '妊鑑' ? '検診' : '妊鑑'; if (has(alt)) S.mode = alt; }
    }
    var kind = MODES[S.mode][0];
    current = recFor(S.open, workDate(), kind);
    if (S.prev.cow !== S.open) S.prev = { cow: S.open };
    var state = current.ro
      ? '<p class="msg ok"><b>入力済み</b>（' + F.esc(nameOf(current.by)) + ' さん）。直せるのは、入れた本人と管理者です。</p>'
      : current.fresh ? ''
      : '<p class="msg ok"><b>入力済み</b>' + (current.by && current.by !== F.me() ? '（' + F.esc(nameOf(current.by)) + ' さんの入力）' : '') +
        '。新しくは作らず、この入力を直します。</p>';
    // 妊鑑・検診のどちらでも同じものを上に出す（2026-11-10 本人「乳量、DIM、直近の乳検の乳脂、乳蛋白、MUN もみたい」）
    var facts = c && !c.added ? [['産次', c.parity], ['DIM', c.dim], ['ロボ乳量', F.n(c.milk_kg, 1)], ['7日平均', F.n(c.milk_7d, 1)],
                     ['乳脂%', F.n(c.fat_pct, 2)], ['乳蛋白%', F.n(c.protein_pct, 2)], ['MUN', F.n(c.mun, 1)],
                     ['反芻分', F.n(c.rumination_min)]] : [];
    if (c && c.days_after_ai) facts.push(['AI-ET後', c.days_after_ai + '日']);
    if (c && c.ai_count) facts.push(['授精回数', c.ai_count]);
    // 上を詰める（2026-11-19。開いてすぐ入力が見えるように）: 「← リスト」と入力の日を1行に、数字は5列、最終授精は下の履歴に出るので外す
    var html = '<div class="rtopbar"><a class="back" href="#/repro">← リスト</a>' + datePicker() + '</div>' +
      '<div id="rbar" class="rbar"></div>' +
      '<div class="head rcowhead"><div class="no">' + F.no(S.open, c && c.mgmt_no) + '</div>' +
      '<div class="id">' + F.esc((c && (c.repro_status || c.reason)) || 'リストに無い牛') + '</div>' +
      (facts.length ? '<div class="facts">' + facts.map(function (f) {
        var v = f[1] == null ? '—' : f[1], cls = f[0] === 'ロボ乳量' && f[1] != null ? (Number(f[1]) >= MILK_HIGH ? ' class="c-red"' : Number(f[1]) >= MILK_WARN ? ' class="c-orange"' : '') : '';
        return '<div class="fact"><b' + cls + '>' + F.esc(v) + '</b><span>' + f[0] + '</span></div>';
      }).join('') + '</div>' : '') +
      (c && c.test_ym ? '<div class="small muted">乳検 ' + F.esc(c.test_ym) + '（' + F.esc(c.test_age_days) + '日前' + (c.test_flag ? '・' + F.esc(c.test_flag) : '') +
        '）P/F ' + F.n(c.pf_ratio, 2) + '</div>' : '') +
      (c && c.note ? '<div class="small">' + F.esc(c.note) + '</div>' : '') +
      '</div>' +
      // 授精・ET の履歴は入力より上（2026-11-15 本人）。種類を切り替えても読み直さず、前に読んだ分をそのまま出す
      '<div id="rai">' + (S.aiCow === S.open ? S.aiHtml : '<p class="small muted pad">授精・ET の履歴を読んでいます…</p>') + '</div>' +
      '<div class="seg">' + Object.keys(MODES).map(function (m) {
        return '<button type="button" data-mode="' + m + '"' + (S.mode === m ? ' class="on"' : '') + '>' + MODES[m][0] + '</button>';
      }).join('') + '</div>' +
      state + (current.by ? '' : othersHtml(S.open, workDate(), kind)) +
      '<section class="box" id="rform">' + formHtml() + '</section>' +
      '<div class="seg"><button type="button" data-step="-1">‹ 前の牛</button><button type="button" data-step="1">次の牛 ›</button></div>' +
      (exclMap()[S.open] ? '<div class="rnote warn"><b>繁殖除外中。</b>検診リストには出しません（4桁で探せば開けます）。</div>' : '') +
      '<div id="rprev"></div>' +
      // 取り消し・繁殖除外は、よく押す所から離していちばん下に（2026-11-19）
      '<section class="box rother" id="rother">' + otherHtml() + '</section>' +
      // 2026-11-14 本人「記録を入力して OK を押すと、牛一覧に戻るように」。下のタブのすぐ上に貼りつけ、長い画面でも親指で届く。
      // 「次 ›」は次の未入力の牛へ（2026-11-19）
      '<div class="rokbar"><div class="sbrow"><div class="sbinfo"><div id="roksum"></div><div id="roksend" class="oksend"></div></div>' +
      '<button type="button" class="sbnext" data-next="1" aria-label="次の未入力の牛へ">次 ›</button>' +
      '<button type="button" class="sbbtn" data-ok="1">OK</button></div></div>';
    F.app.innerHTML = html;
    bar();
    F.app.onclick = onClick;
    F.app.oninput = onInput;
    document.getElementById('rdate').onchange = function () { setWorkDate(this.value); ensureDate(workDate()).then(renderCow); };
    okSum();
    aiHistory();
    prevExams();
    prevScore();
  }
  // 授精・ET の履歴（2026-11-14 本人「繁殖、授精の履歴も見れるようにしたい」）。
  // PC の repro_book.py が farm_summary section='授精履歴' key=10桁 に置く1頭1行（TAF の繁殖 ＋ TAF にまだ無い TimeTree の授精メモ）。
  // 今の産次（最後の分娩より後）を上に出し、何回目の授精かを数える。前の産次は折りたたむ
  function aiHistory() {
    var cow = S.open;
    if (S.aiCow === cow) return;
    var put = function (el, html) { S.aiCow = cow; S.aiHtml = html; el.innerHTML = html; };
    F.get('farm_summary?select=date,n,note&section=eq.' + encodeURIComponent('授精履歴') + '&key=eq.' + cow).then(function (r) {
      var el = document.getElementById('rai');
      if (!el || S.open !== cow) return;
      var ev = [];
      try { ev = (JSON.parse((r[0] || {}).note || '{}').e || []).slice(); } catch (e) { ev = []; }
      var src = '<p class="small muted">出どころ: TAF の繁殖（報告は授精から中央19日遅れる）と、TAF にまだ無い TimeTree の授精メモ。PC が毎朝まとめる</p>';
      if (!ev.length) { put(el, F.box('授精・ET の履歴', F.none('TAF・TimeTree に授精の記録がありません。') + src)); return; }
      // 古い順に数える: 分娩のたびに回数を1に戻す
      var n = 0;
      ev.slice().reverse().forEach(function (x) { if (x[1] === '分娩') n = 0; else if (x[1] === 'AI' || x[1] === 'ET') x.n = ++n; });
      var cut = -1;
      ev.forEach(function (x, i) { if (cut < 0 && x[1] === '分娩') cut = i; });
      var now = cut < 0 ? ev : ev.slice(0, cut), old = cut < 0 ? [] : ev.slice(cut);
      var line = function (x) {
        if (x[1] === '分娩') return '<li class="calv"><span class="d">' + F.day(x[0]) + '</span>　<b>分娩</b>' + (x[2] ? '（' + F.esc(x[2]) + '）' : '') + '</li>';
        if (x[1] === '妊鑑') return '<li><span class="d">' + F.day(x[0]) + '</span>　妊鑑 <b class="' + (x[2] === '＋' ? 'ok' : 'hi') + '">' + F.esc(x[2] || '—') + '</b></li>';
        return '<li><span class="d">' + F.day(x[0]) + '</span>　<span class="chip">' + x[1] + ' ' + x.n + '回目</span> ' + F.esc(x[2] || '') +
          (x[3] === 'M' ? ' <span class="small muted">（TimeTree）</span>' : '') + '</li>';
      };
      var ais = now.filter(function (x) { return x[1] === 'AI' || x[1] === 'ET'; });
      var head = ais.length ? '今の産次：授精・ET <b>' + ais.length + ' 回</b>・最終 ' + F.md(ais[0][0]) + '（' + F.days(ais[0][0], workDate()) + ' 日前）'
                            : '今の産次：授精・ET の記録はまだありません';
      put(el, F.box('授精・ET の履歴', '<p class="small">' + head + '</p>' +
        (now.length ? '<ul class="list rai">' + now.map(line).join('') + '</ul>' : '') +
        '<details class="rgone"><summary>' + (old.length ? '前の産次まで（' + old.filter(function (x) { return x[1] === 'AI' || x[1] === 'ET'; }).length + ' 回）・出どころ' : '出どころ') +
          '</summary>' + (old.length ? '<ul class="list rai">' + old.map(line).join('') + '</ul>' : '') + src + '</details>'));
    }).catch(function () {
      var el = document.getElementById('rai');           // 履歴が読めなくても入力はできる
      if (el && S.open === cow) el.innerHTML = '';
    });
  }
  // 下の OK バーに、いま入っている中身を出す（押し間違いにその場で気づける）
  function okSum() {
    var el = document.getElementById('roksum');
    if (!el || !current) return;
    var has = current.data && Object.keys(current.data).length && !current.deleted;
    el.innerHTML = '<b>' + F.no(S.open, (cowRow() || {}).mgmt_no) + '</b> ' +
      (has ? '<span class="ok">' + F.esc(sumAll(current.data)) + '</span>' : '<span class="muted">まだ入力なし</span>');
  }

  // 前回の BCS・ルーメンフィル（記録の BCS・RFS、PC が取り込んだ検診、箱にある入力のうち新しいほう。項目ごとに）。
  // BCS・RF の欄の見出しに「前回 3.25（10/26）→ 今回 3.00（−0.25）」と並べ、前回の値のボタンに印を付ける（2026-11-14 本人）
  function boxScores(ids, before) {
    return S.server.filter(function (r) {
      var d = r.data || {};
      return !r.deleted && ids.indexOf(r.cow_id) >= 0 && r.date < before && (r.kind === '妊娠鑑定' || r.kind === '繁殖検診') &&
        (d.bcs != null || d.rumen_fill != null);
    }).map(function (r) { return { cow_id: r.cow_id, date: r.date, bcs: r.data.bcs, rumen_fill: r.data.rumen_fill }; });
  }
  function pickPrev(all) {
    all.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var pick = function (k) { for (var i = 0; i < all.length; i++) if (all[i][k] != null) return { v: Number(all[i][k]), date: all[i].date }; return null; };
    return { bcs: pick('bcs'), rumen_fill: pick('rumen_fill') };
  }
  function prevScore() {
    var cow = S.open, today = workDate();
    var q1 = F.get('cow_score?select=date,bcs,rumen_fill&cow_id=eq.' + cow + '&date=lt.' + today + '&order=date.desc&limit=5').catch(function () { return []; });
    var q2 = F.get('v_repro_exam?select=date,bcs,rumen_fill&cow_id=eq.' + cow + '&date=lt.' + today +
                   '&or=(bcs.not.is.null,rumen_fill.not.is.null)&order=date.desc&limit=5').catch(function () { return []; });
    // 2026-11-23 本人「BCS・RF は 農場訪問の記録 と 繁殖のとき の2つ」: 記録タブで入れて、まだ PC が取り込んでいない分（箱の input_record）も前回に入れる
    var q3 = F.get('input_record?select=date,data&cow_id=eq.' + cow + '&kind=eq.' + encodeURIComponent('BCS・RFS') + '&deleted=eq.false&date=lt.' + today +
                   '&order=date.desc&limit=5').then(function (rows) {
      return (rows || []).map(function (x) { var d = x.data || {}; return { date: x.date, bcs: d.bcs, rumen_fill: d.rumen_fill }; });
    }).catch(function () { return []; });
    Promise.all([q1, q2, q3]).then(function (r) {
      if (S.open !== cow) return;
      var p = pickPrev((r[0] || []).concat(r[1] || [], r[2] || [], boxScores([cow], today)));
      S.prev = { cow: cow, bcs: p.bcs, rumen_fill: p.rumen_fill, got: true };
      ['bcs', 'rumen_fill'].forEach(function (k) { if (document.querySelector('[data-field="' + k + '"]')) paintField(k); });
    });
  }
  function prevText(k, cur) {
    if (S.prev.cow !== S.open || !S.prev.got) return '';
    var p = S.prev[k], fx = k === 'bcs' ? 2 : 0;
    if (!p) return '前回 —';
    var t = '前回 ' + p.v.toFixed(fx) + '（' + F.md(p.date) + '）';
    if (cur == null || cur === '') return t;
    var df = Number(cur) - p.v;
    return t + ' → 今回 ' + Number(cur).toFixed(fx) + '（' + (df > 0 ? '+' : df < 0 ? '−' : '±') + Math.abs(df).toFixed(fx) + '）';
  }

  function othersHtml(cow, date, kind) {
    var o = others(cow, date, kind);
    return o.length ? '<p class="msg ok">ほかの人もこの日に入れています: ' + o.map(function (r) {
      return F.esc(nameOf(r.entered_name)) + '「' + F.esc(sumAll(r.data)) + '」';
    }).join('、') + '。</p>' : '';
  }

  // 前回までの所見（PC が取り込んだ v_repro_exam。きのうまでの分）と発情・処置
  // 2026-12-07 本人「1698 の今日の結果は反映されないの？」: PC の取り込み（毎朝）の前の入力（箱の input_repro と、このスマホの送る前の控え）も、
  // 取り込み済みの所見と同じ日が無ければ「PC 取込前」の印つきで並べる。取り込まれたら v_repro_exam のほうだけになる
  var EXAM_KINDS = ['繁殖検診', '妊娠鑑定'];
  function prevExams() {
    var cow = S.open;
    var q1 = F.get('v_repro_exam?select=date,preg_check,ov_left,cl_left,fol_left,ov_right,cl_right,fol_right,uterus,treatment,plan,plan_days,vet&cow_id=eq.' +
      cow + '&order=date.desc&limit=12');
    var q2 = F.get('input_repro?select=id,date,kind,data,entered_name,deleted&farm_id=eq.' + HOME_FARM + '&cow_id=eq.' + cow +
      '&kind=in.(' + EXAM_KINDS.map(encodeURIComponent).join(',') + ')&deleted=eq.false&order=date.desc&limit=12').catch(function () { return []; });
    Promise.all([q1, q2]).then(function (res) {
      if (S.open !== cow) return;
      var r = res[0] || [], done = {}, seen = {}, extra = [];
      r.forEach(function (x) { done[x.date] = 1; });
      var s = store();
      var mine = Object.keys(s).map(function (k) { return s[k]; }).filter(function (x) { return x.cow_id === cow && EXAM_KINDS.indexOf(x.kind) >= 0; });
      mine.concat(res[1] || []).forEach(function (x) {
        if (seen[x.id]) return;
        seen[x.id] = 1;
        if (x.deleted || done[x.date] || !x.data || summary(x.data) === '入力あり') return;
        var y = JSON.parse(JSON.stringify(x.data));
        y.date = x.date; y.vet = x.entered_name || (x.sent ? '' : F.me()); y.pending = true;
        extra.push(y);
      });
      r = extra.concat(r).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
      var el = document.getElementById('rprev');
      if (!el || !r.length) return;
      var li = function (x) {
        if (typeof x.treatment === 'string' && x.treatment) x.treatment = x.treatment.split(',');
        // 診た人は、スマホから入れた分はメールアドレスなので @ より前だけ出す
        return '<li><span class="d">' + F.day(x.date) + '</span>　' + F.esc(summary(x)) +
          (x.vet ? '<span class="small muted">（' + F.esc(String(x.vet).split('@')[0]) + '）</span>' : '') +
          (x.pending ? ' <span class="small muted">・PC 取込前</span>' : '') + '</li>';
      };
      // 新しい3回を出し、その前は折りたたむ（2026-11-14 繁殖の履歴も見たい）
      el.innerHTML = F.box('検診の所見の履歴', '<ul class="list">' + r.slice(0, 3).map(li).join('') + '</ul>' +
        (r.length > 3 ? '<details class="rgone"><summary>その前（' + (r.length - 3) + ' 回）</summary><ul class="list">' + r.slice(3).map(li).join('') + '</ul></details>' : '') +
        F.src('検診の所見（PC が毎朝取り込んだもの）' + (r.some(function (x) { return x.pending; }) ? '・「PC 取込前」は白川Farm の入力（あすの朝に取り込み）' : '')));
    }).catch(function () { /* 前回が読めなくても入力はできる */ });
  }

  function formHtml() {
    var r = current.data, c = cowRow() || {};
    var set = S.ev ? EVENT[S.ev.kind] : MODES[S.mode][1];
    // 見るだけ（ほかの人の入力を、管理者でない人が開いたとき）
    if (current.ro) return '<p class="big">' + F.esc(sumAll(r)) + '</p>' + (r.note ? '<p class="small">' + F.esc(r.note) + '</p>' : '');
    return set.map(function (f) { return fieldHtml(f, r, c); }).join('') +
      (S.ev ? '' : '<button type="button" class="more" data-more="1">' + (S.more ? '− ほかを閉じる' : '＋ ほかも入れる（跛行・BHB・直腸温）') + '</button>' +
        (S.more ? MORE.map(function (f) { return fieldHtml(f, r, c); }).join('') : '')) +
      '';
  }
  // いちばん下の「その他」: この入力の取り消し・繁殖除外（押し間違えると困るものを、よく押す所から離す）
  function otherHtml() {
    if (S.ev || !current) return '';
    var ex = exclMap()[S.open];
    return '<h3>その他</h3>' +
      (current.fresh || current.ro ? '' : '<button type="button" class="rdanger" data-undo="1">この入力（' + MODES[S.mode][0] + '）を取り消す</button>') +
      (ex ? '<button type="button" class="rdanger" data-excl="0">繁殖除外をやめる</button>'
          : '<button type="button" class="rdanger" data-excl="1">繁殖除外にする（検診リストに出さない）</button>');
  }
  function fieldHtml(f, r, c) {
    if (f.when && !f.when(r)) return '';
    var v = r[f.k];
    var h = '<div class="field' + (f.big ? ' big' : '') + '" data-field="' + f.k + '"><label>' + F.esc(f.label) +
      (!S.ev && (f.k === 'bcs' || f.k === 'rumen_fill') ? ' <span class="prevv" data-prev="' + f.k + '">' + F.esc(prevText(f.k, v)) + '</span>' : '') + '</label>';
    if (f.text) {
      var ph = f.placeholder && c ? (c[f.placeholder] || '') : '';
      h += f.long ? '<textarea data-text="' + f.k + '">' + F.esc(v || '') + '</textarea>'
        : '<input type="text" data-text="' + f.k + '" placeholder="' + F.esc(ph) + '" value="' + F.esc(v || '') + '">';
    } else if (f.number) {
      h += '<input type="number" inputmode="decimal" step="' + (f.step || '1') + '" data-text="' + f.k + '" value="' + F.esc(v == null ? '' : v) + '">';
    } else if (f.ov) {
      h += '<div class="opts">' + ovHtml(f, v) + '</div>';
    } else {
      h += '<div class="opts">' + optsHtml(f, v) + '</div>';
      if (f.free) {
        var inOpts = f.opts.some(function (o) { return sameVal(f, v, o); });
        h += '<div class="inline"><input type="number" inputmode="numeric" placeholder="直接入れる" data-text="' + f.k + '" value="' +
          F.esc(v != null && !inOpts ? v : '') + '"></div>';
      }
    }
    return h + '</div>';
  }
  // 数の欄は数として比べる（BCS の「3.00」は 3 として控えるので、文字で比べると 2.75 しか光らなかった。2026-11-11）
  function sameVal(f, v, o) {
    if (v == null || v === '') return false;
    return f && f.num ? Number(v) === Number(o) : String(v) === String(o);
  }
  function optsHtml(f, v) {
    var chosen = f.multi ? [].concat(v || []) : [];
    var pv = !S.ev && (f.k === 'bcs' || f.k === 'rumen_fill') && S.prev.cow === S.open ? S.prev[f.k] : null;
    var btn = function (o) {
      var on = f.multi ? chosen.indexOf(o) >= 0 : sameVal(f, v, o), was = pv && Number(o) === pv.v;
      return '<button type="button" data-set="' + f.k + '" data-val="' + F.esc(o) + '"' +
        (on || was ? ' class="' + (on ? 'on' : '') + (was ? ' was' : '') + '"' : '') + '>' + F.esc(o) + '</button>';
    };
    if (!f.group) return f.opts.map(btn).join('');
    // SS〜5dS は1列のタブ（1つだけ選ぶ）。ほかはその下に並べる
    return '<div class="ssrow">' + f.group.map(btn).join('') + '</div>' +
      f.opts.filter(function (o) { return f.group.indexOf(o) < 0; }).map(btn).join('');
  }
  // 卵巣: 上の列で足す → 足したものが1行ずつ並び、それぞれ mm を選ぶ。×で消す
  function ovHtml(f, v) {
    var a = parseOv(v), still = a.some(function (x) { return x.t === '静止'; });
    var h = OVT.map(function (t) {
      return '<button type="button" data-ovadd="' + f.k + '" data-val="' + t + '"' + (t === '静止' && still ? ' class="on"' : '') + '>' +
        (t === '静止' ? t : '＋' + t) + '</button>';
    }).join('');
    a.forEach(function (x, i) {
      if (x.t === '静止') return;
      var del = '<button type="button" class="ovdel" data-ovdel="' + f.k + '" data-i="' + i + '" aria-label="消す">×</button>';
      if (noSize(x.t)) {
        h += '<div class="ovrow"><div class="mm"><span class="ovname">' + F.esc(x.t) + '</span>' + del + '</div></div>';
        return;
      }
      // mm を選んだら1行にたたむ（2026-11-19。11個のボタンが残って画面が長くなっていた）
      if (x.mm && !S.ovOpen[f.k + ':' + i]) {
        h += '<div class="ovrow ovdone"><span class="ovname">' + F.esc(x.t) + ' ' + x.mm + 'mm</span>' +
          '<button type="button" class="ovedit" data-ovedit="' + f.k + '" data-i="' + i + '">直す</button>' + del + '</div>';
        return;
      }
      var main = mmMain(x.t);
      h += '<div class="ovrow"><span class="ovname">' + F.esc(x.t) + (x.mm ? ' ' + x.mm + 'mm' : '') + '</span><div class="mm">' +
        main.map(function (n) {
          return '<button type="button" data-ovmm="' + f.k + '" data-i="' + i + '" data-val="' + n + '"' + (x.mm === n ? ' class="on"' : '') + '>' + n + '</button>';
        }).join('') +
        '<select data-ovsel="' + f.k + '" data-i="' + i + '"' + (x.mm && main.indexOf(x.mm) < 0 ? ' class="on"' : '') + '><option value="">ほか</option>' +
        mmRest(x.t).map(function (n) { return '<option value="' + n + '"' + (x.mm === n ? ' selected' : '') + '>' + n + 'mm</option>'; }).join('') +
        '</select>' + del + '</div></div>';
    });
    return h;
  }
  function onOv(key, fn) {
    if (current.ro) return;
    var a = parseOv(current.data[key]);
    fn(a);
    current.data[key] = fmtOv(a);
    // 前の作りの欄（黄体 小中大・卵胞mm）は、いまの書き方では使わない
    var side = key === 'ov_left' ? 'left' : 'right';
    current.data['cl_' + side] = undefined;
    current.data['fol_' + side] = undefined;
    clean(current.data);
    var wasFresh = !!current.fresh;
    if (!current.deleted) keep(current);
    okSum();
    if (wasFresh) return repaintForm();
    var box = document.querySelector('[data-field="' + key + '"] .opts');
    if (box) box.innerHTML = ovHtml(fieldByKey(key), current.data[key]);
  }
  function paintField(key) {
    var box = document.querySelector('[data-field="' + key + '"] .opts');
    var f = fieldByKey(key);
    if (box && f) box.innerHTML = f.ov ? ovHtml(f, current.data[key]) : optsHtml(f, current.data[key]);
    var pv = document.querySelector('[data-prev="' + key + '"]');
    if (pv) pv.textContent = prevText(key, current.data[key]);
    okSum();
  }
  function hasWatcher(key) { return fieldsOf().some(function (f) { return f.watch === key; }); }
  function repaintForm() {
    var box = document.getElementById('rform');
    if (!box) return;
    var y = window.scrollY;
    box.innerHTML = formHtml();
    var ot = document.getElementById('rother');
    if (ot) ot.innerHTML = otherHtml();
    window.scrollTo(0, y);                // 欄が増減しても、見ていた場所に戻す
  }

  function onSet(key, val) {
    if (current.ro) return;
    var f = fieldByKey(key), r = current.data;
    if (f && f.multi) {
      var cur = [].concat(r[key] || []);
      if (val === 'なし') cur = cur.indexOf('なし') >= 0 ? [] : ['なし'];
      else {
        var had = cur.indexOf(val) >= 0;
        cur = cur.filter(function (x) {      // SS〜5dS はどれか1つ（別のを押したら入れ替える）
          return x !== 'なし' && x !== val && !(f.group && f.group.indexOf(val) >= 0 && f.group.indexOf(x) >= 0);
        });
        if (!had) cur.push(val);
      }
      r[key] = cur;
    } else {
      // 同じところをもう一度押したら取り消し（押し間違いをその場で直せるように）
      r[key] = sameVal(f, r[key], val) ? undefined : (f && f.num ? Number(val) : val);
    }
    // 妊鑑をマイナス以外に直したら、マイナスのときに入れた卵巣は消す（見えない所見を残さない）
    if (key === 'preg_check' && !S.ev && S.mode === '妊鑑' && r.preg_check !== '−') { r.ov_right = undefined; r.ov_left = undefined; }
    clean(r);
    // 発情・処置は「残す」を押したときに控えに入れる。所見は押したそばから控えに入れる
    var wasFresh = !!current.fresh;
    if (!S.ev && !current.deleted) keep(current);
    paintField(key);
    // 組み直すのは、出し入れする欄があるときと、はじめて控えに入った（「取り消す」を出す）ときだけ
    if (hasWatcher(key) || (!S.ev && wasFresh)) repaintForm();
  }
  function clean(r) { Object.keys(r).forEach(function (k) { if (r[k] === undefined || r[k] === '' || (Array.isArray(r[k]) && !r[k].length)) delete r[k]; }); }

  function onInput(e) {
    var sel = e.target.getAttribute && e.target.getAttribute('data-ovsel');
    if (sel && current) {
      var si = +e.target.getAttribute('data-i'), sv = e.target.value;
      delete S.ovOpen[sel + ':' + si];
      return onOv(sel, function (a) { if (a[si]) a[si].mm = sv ? Number(sv) : null; });
    }
    var k = e.target.getAttribute && e.target.getAttribute('data-text');
    if (!k || !current || current.ro) return;
    var f = fieldByKey(k), v = e.target.value;
    current.data[k] = v === '' ? undefined : ((f && (f.num || f.number)) ? Number(v) : v);
    clean(current.data);
    keep(current);
    okSum();
    if (f && f.free) paintField(k);
  }

  function onClick(e) {
    var t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-ovadd')) {
      var ot = t.getAttribute('data-val');
      return onOv(t.getAttribute('data-ovadd'), function (a) {
        var still = a.some(function (x) { return x.t === '静止'; });
        if (still || ot === '静止') a.length = 0;                 // 静止と、ほかの所見は一緒には入れない
        if (!(still && ot === '静止')) a.push({ t: ot, mm: null });
      });
    }
    if (t.hasAttribute('data-ovmm')) {
      var mi = +t.getAttribute('data-i'), mv = Number(t.getAttribute('data-val'));
      delete S.ovOpen[t.getAttribute('data-ovmm') + ':' + mi];
      return onOv(t.getAttribute('data-ovmm'), function (a) { if (a[mi]) a[mi].mm = a[mi].mm === mv ? null : mv; });
    }
    if (t.hasAttribute('data-ovdel')) {
      S.ovOpen = {};                          // 消すと番号がずれるので、開いていた行は閉じる
      var di = +t.getAttribute('data-i');
      return onOv(t.getAttribute('data-ovdel'), function (a) { a.splice(di, 1); });
    }
    if (t.hasAttribute('data-set')) return onSet(t.getAttribute('data-set'), t.getAttribute('data-val'));
    if (t.hasAttribute('data-mode')) { S.mode = t.getAttribute('data-mode'); return renderCow(); }
    if (t.hasAttribute('data-more')) { S.more = !S.more; return repaintForm(); }
    if (t.hasAttribute('data-step')) return step(+t.getAttribute('data-step'));
    if (t.hasAttribute('data-ok')) {
      // 入れたものは押したそばから控えに入っている。ここではすぐ送って、一覧に戻る
      clearTimeout(timer); send();
      S.back = S.open; S.mode = ''; S.more = false;
      var bc = cowRow();
      if (bc && pregMap()[bc.cow_id]) S.flashMsg = '✓ ' + String(bc.mgmt_no || '') + ' は妊鑑＋なので、リストから外しました';
      else if (bc && stateOf(bc) === 'done') S.flashMsg = '✓ ' + String(bc.mgmt_no || '') + ' を入力済みにしました（下の「入力済み」にあります）';
      location.hash = '#/repro';
      return;
    }
    // 次の未入力の牛へ（2026-11-19。OK は今どおり一覧へ戻る）
    if (t.hasAttribute('data-next')) {
      clearTimeout(timer); send();
      var nx = nextTodo();
      if (!nx) { S.back = S.open; S.mode = ''; S.more = false; S.flashMsg = '✓ このタブの未入力はもうありません'; location.hash = '#/repro'; return; }
      S.mode = ''; S.more = false;
      location.hash = '#/repro/cow/' + nx;
      window.scrollTo(0, 0);
      return;
    }
    if (t.hasAttribute('data-ovedit')) {
      S.ovOpen[t.getAttribute('data-ovedit') + ':' + t.getAttribute('data-i')] = true;
      return paintField(t.getAttribute('data-ovedit'));
    }
    if (t.hasAttribute('data-excl')) {
      var xon = t.getAttribute('data-excl') === '1', xno = String((cowRow() || F.byId()[S.open] || {}).mgmt_no || S.open.slice(5, 9));
      if (!confirm(xon ? xno + ' を繁殖除外にしますか？\n検診リストに出なくなります（4桁で探せば開けます。次の分娩まで）' : xno + ' の繁殖除外をやめますか？')) return;
      if (!setExcl(S.open, xon)) return;
      clearTimeout(timer); send();
      if (xon) { S.mode = ''; S.more = false; location.hash = '#/repro'; return; }
      return renderCow();
    }
    if (t.hasAttribute('data-undo')) {
      if (!confirm('この入力を取り消しますか？（箱には「取り消し」として残ります）')) return;
      current.deleted = true;
      keep(current);
      return S.ev ? renderEvent() : renderCow();
    }
    if (t.hasAttribute('data-kind')) { S.ev.kind = t.getAttribute('data-kind'); current = null; return renderEvent(); }
    if (t.hasAttribute('data-save')) return saveEvent();
  }

  // いまのタブで、この牛のあとにある未入力（途中も含む）の牛。最後まで行ったら先頭から
  function nextTodo() {
    var rows = byTab(S.tab), ids = rows.map(function (c) { return c.cow_id; }), i = ids.indexOf(S.open);
    if (i < 0) { rows = byTab('妊鑑').concat(byTab('検診')); ids = rows.map(function (c) { return c.cow_id; }); i = ids.indexOf(S.open); }
    for (var k = 1; k <= rows.length; k++) {
      var c = rows[(i + k + rows.length) % rows.length];
      if (c && c.cow_id !== S.open && stateOf(c) !== 'done') return c.cow_id;
    }
    return null;
  }
  function step(d) {
    var rows = byTab(S.tab);
    var i = rows.map(function (c) { return c.cow_id; }).indexOf(S.open);
    if (i < 0) rows = byTab('妊鑑').concat(byTab('検診')), i = rows.map(function (c) { return c.cow_id; }).indexOf(S.open);
    if (!rows.length) return;
    var j = Math.min(rows.length - 1, Math.max(0, i + d));
    S.mode = '';
    S.more = false;
    location.hash = '#/repro/cow/' + rows[j].cow_id;
    window.scrollTo(0, 0);
  }

  // ---------- 発情・処置 ----------
  function renderEvent() {
    if (F.tabOf() !== 'repro') return;
    var ev = S.ev;
    if (!current || current.kind !== ev.kind || current.cow_id !== ev.cow) {
      current = { id: uuid(), cow_id: ev.cow, date: workDate(), kind: ev.kind, data: {}, fresh: true };
    }
    var led = ev.cow ? (F.byId()[ev.cow] || {}) : null;
    var html = head('event') + datePicker(current.date, '日') +
      '<div class="seg">' + ['発情', '処置'].map(function (k) {
        return '<button type="button" data-kind="' + k + '"' + (ev.kind === k ? ' class="on"' : '') + '>' + k + '</button>';
      }).join('') + '</div>' +
      F.box('牛', (led ? '<p><b class="big">' + F.no(led) + '</b> <span class="small muted">' + F.esc(led.name || '') + '</span></p>' : '') +
        '<div class="aq">' + aKey('eq') + '<input id="eq" type="search" inputmode="numeric" pattern="[0-9]*" placeholder="4桁 か a番号" autocomplete="off" aria-label="4桁かネックの番号"></div><ul class="hits" id="ehits"></ul>') +
      '<section class="box" id="rform">' + formHtml() + '</section>' +
      '<button type="button" class="wide" data-save="1"' + (ev.cow ? '' : ' disabled') + '>' + (ev.cow ? '残す' : '先に牛を選んでください') + '</button>' +
      '<div id="rrecent">' + recentEvents() + '</div>';
    F.app.innerHTML = html;
    bar();
    F.app.onclick = function (e) {
      var pick = e.target.closest('[data-cow]');
      if (pick) { e.preventDefault(); S.ev.cow = pick.getAttribute('data-cow'); current = null; return renderEvent(); }
      var undo = e.target.closest('[data-undo-id]');
      if (undo) { if (undoById(undo.getAttribute('data-undo-id'))) renderEvent(); return; }
      onClick(e);
    };
    F.app.oninput = onEventInput;
    var q = document.getElementById('eq'), hits = document.getElementById('ehits');
    q.oninput = function () {
      hits.innerHTML = F.find(q.value).slice(0, 8).map(function (c) {
        return '<li><a href="#" data-cow="' + c.cow_id + '"><span class="no">' + F.no(c) + '</span><span>' +
          F.esc(c.name || '') + '<br><span class="small muted">' + F.day(c.birth_date) + '生</span></span></a></li>';
      }).join('');
    };
    document.getElementById('rdate').onchange = function () { current.date = this.value || localDate(); };
  }
  // 発情・処置は「残す」を押すまで控えに入れない（1回ずつが別の記録なので、押し間違いを送らない）
  function onEventInput(e) {
    var k = e.target.getAttribute && e.target.getAttribute('data-text');
    if (!k || !current) return;
    current.data[k] = e.target.value || undefined;
    clean(current.data);
  }
  function saveEvent() {
    if (!S.ev.cow) return;
    var d = current.data;
    if (!d.detail || !d.detail.length) { alert('「' + (S.ev.kind === '発情' ? '見たこと' : '処置') + '」を1つ以上選んでください'); return; }
    current.cow_id = S.ev.cow;
    keep(current);
    current = null;
    S.ev = { kind: S.ev.kind, cow: null };
    renderEvent();
  }
  function recentEvents() {
    var s = store(), me = F.me();
    var mine = Object.keys(s).map(function (k) { return s[k]; }).filter(function (r) { return r.kind === '発情' || r.kind === '処置'; });
    var ids = mine.map(function (r) { return r.id; });
    var all = mine.concat(S.server.filter(function (r) { return (r.kind === '発情' || r.kind === '処置') && ids.indexOf(r.id) < 0; }))
      .filter(function (r) { return !r.deleted; })
      .sort(function (a, b) { return (b.date + (b.at || b.updated_at || '')).localeCompare(a.date + (a.at || a.updated_at || '')); }).slice(0, 20);
    if (!all.length) return '';
    return F.box('最近の発情・処置', '<ul class="list">' + all.map(function (r) {
      var led = F.byId()[r.cow_id] || {}, d = r.data || {};
      var own = ids.indexOf(r.id) >= 0 || r.entered_name === me;
      return '<li><span class="d">' + F.day(r.date) + '</span>　<b>' + F.no(led) + '</b> ' + F.esc(r.kind) + '：' +
        F.esc([].concat(d.detail || []).join('・')) + (d.drug ? '（' + F.esc(d.drug) + '）' : '') + (d.note ? ' ' + F.esc(d.note) : '') +
        (r.sent === false ? ' <span class="small warn">送信待ち</span>' : '') +
        (own ? ' <button type="button" class="link danger" data-undo-id="' + r.id + '">取り消す</button>' : '') + '</li>';
    }).join('') + '</ul>');
  }

  // ---------- ET（会社の ET アプリと TAF から PC が作った一覧。見るだけ） ----------
  function renderEt() {
    F.app.onclick = F.app.oninput = null;
    F.app.innerHTML = head('et') + '<p class="muted pad">読んでいます…</p>';
    bar();
    F.get('et_list?select=*&order=date.desc&limit=300').then(function (rows) {
      if (F.tabOf() !== 'repro') return;
      var yr = localDate(new Date(Date.now() - 365 * 86400000));
      var y = rows.filter(function (r) { return r.date >= yr; });
      var done = y.filter(function (r) { return r.result === '受胎' || r.result === '不受胎'; });
      var ok = done.filter(function (r) { return r.result === '受胎'; }).length;
      var cls = { '受胎': 'ok', '不受胎': 'hi', '判定待ち': 'muted', '分からない': 'muted' };
      F.app.innerHTML = head('et') +
        F.box('ET（この1年）', '<div class="stats"><div class="stat"><div class="label">移植</div><div class="val">' + y.length + '</div><div class="sub">回</div></div>' +
          '<div class="stat"><div class="label">受胎</div><div class="val">' + (done.length ? Math.round(ok / done.length * 100) + '%' : '—') + '</div><div class="sub">' + ok + '/' + done.length + '（結果の出たもの）</div></div>' +
          '<div class="stat"><div class="label">判定待ち</div><div class="val">' + y.filter(function (r) { return r.result === '判定待ち'; }).length + '</div><div class="sub">移植から90日まで</div></div></div>') +
        // 2026-11-11 本人「移植日・10桁・ドナー・精液・借り腹（豊西）・凍結体内／凍結IVF」: ET記録（年度の表）から。
        // 妊鑑は note の頭（「妊鑑＋・…」）、借り腹は 業者か備考に「豊西」
        F.box('移植の記録（' + rows.length + '回）', '<ul class="list etlist">' + rows.slice(0, S.etN).map(function (r) {
          var note = r.note || '', m = note.match(/^(妊鑑[^・]*|胚死滅)(・|$)/), preg = m ? m[1] : '', rest = m ? note.slice(m[0].length) : note;
          var toyo = /豊西/.test((r.maker || '') + note);
          return '<li><span class="d">' + F.day(r.date) + '</span>　<a href="#/cow/' + r.cow_id + '"><b>' + F.no(r.cow_id, r.mgmt_no) + '</b></a>' +
            ' <span class="small muted">' + F.esc(r.cow_id) + '</span><br>' +
            (r.egg_type ? '<span class="chip">' + F.esc(r.egg_type) + '</span> ' : '') +
            (toyo ? '<span class="chip out">借り腹（豊西）</span> ' : '') +
            '精液 <b>' + F.esc(r.embryo || '—') + '</b>' + (r.donor ? '・ドナー ' + F.esc(r.donor) : '') +
            (r.maker ? ' <span class="small muted">' + F.esc(r.maker) + '</span>' : '') +
            '<br>' +                                     // 移植した技術者の名前は出さない（2026-11-14 本人）
            (preg ? '<span class="small ' + (/＋/.test(preg) ? 'ok' : 'hi') + '">' + F.esc(preg) + '</span>　' : '') +
            '<span class="small ' + (cls[r.result] || '') + '">' + F.esc(r.result || '') + '</span>' +
            (rest ? ' <span class="small muted">' + F.esc(rest) + '</span>' : '') + '</li>';
        }).join('') + '</ul>' +
          (rows.length > S.etN ? '<button type="button" class="more" data-etmore="1">もっと見る（あと ' + (rows.length - S.etN) + ' 回）</button>' : '') +
          F.src('TAF の繁殖（ET）・会社の ET記録（年度の表）・ET移植アプリ。卵の種類・ドナー・精液・妊鑑は ET記録、受胎は分娩か在籍牛一覧の分娩予定日で確かめる。ET はこのページでは入れない'));
      F.app.onclick = function (e) {
        var b = e.target.closest('button');
        if (!b || !b.hasAttribute('data-etmore')) return;
        var y = window.scrollY;
        S.etN += 60;
        renderEt();
        window.scrollTo(0, y);
      };
      bar();
    }).catch(function (err) {
      F.app.innerHTML = head('et') + '<p class="msg err">読めませんでした（' + F.esc(err.message) + '）。' +
        (err.status === 404 ? '箱にまだ ET の表がありません。' : '電波を確かめてください。') + '</p>';
      bar();
    });
  }

  window.ReproPage = { show: show, send: function () { return send(); }, unsent: unsent };
  // 記録のページ（record.js）も同じ控え・同じ送り方を使う（電波の切れ方は同じなので、2つ作らない）
  window.FarmQueue = {
    keep: function (r) { F = F || window.Farm; keep(r); }, store: store, unsent: unsent, uuid: uuid,
    localDate: localDate, bar: function () { bar(); }, send: function () { F = F || window.Farm; return send(); }
  };
})();
