/* 人生樹 v2 — 資料層
   資料模型：people（人物）、interactions（互動紀錄）、settings（偏好）
   儲存位置：localStorage；匯出／匯入為 JSON。 */

(function (global) {
  'use strict';

  var STORAGE_KEY = 'life-tree.v2';
  var VERSION = 2;

  var GROUPS = [
    { id: 'family', label: '家人', color: '#2f7d5f' },
    { id: 'friend', label: '朋友', color: '#3f7fb5' },
    { id: 'work', label: '同事', color: '#8a6cb0' },
    { id: 'school', label: '同學', color: '#c2703d' },
    { id: 'other', label: '其他', color: '#7a8a83' }
  ];

  var TYPES = ['見面', '通話', '訊息', '聚餐', '送禮', '其他'];

  var CLOSENESS_LABELS = ['點頭之交', '偶爾聯絡', '常聯絡', '熟朋友', '摯友至親'];

  var listeners = [];

  /* ---------- 基本工具 ---------- */

  function uid(prefix) {
    return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function todayISO(d) {
    var t = d || new Date();
    return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate());
  }

  function parseISO(value) {
    if (!value) return null;
    var parts = String(value).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function daysSince(iso) {
    var d = parseISO(iso);
    if (!d) return Infinity;
    var now = parseISO(todayISO());
    return Math.floor((now - d) / 86400000);
  }

  function formatDate(iso) {
    var d = parseISO(iso);
    if (!d) return '—';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function relativeDays(days) {
    if (!isFinite(days)) return '尚未記錄';
    if (days <= 0) return '今天';
    if (days === 1) return '昨天';
    if (days < 7) return days + ' 天前';
    if (days < 30) return Math.floor(days / 7) + ' 週前';
    if (days < 365) return Math.floor(days / 30) + ' 個月前';
    return Math.floor(days / 365) + ' 年前';
  }

  function initials(name) {
    var n = String(name || '').trim();
    if (!n) return '?';
    if (/^[A-Za-z]/.test(n)) {
      var words = n.split(/\s+/).filter(Boolean);
      return (words.length > 1 ? words[0][0] + words[1][0] : n.slice(0, 2)).toUpperCase();
    }
    return n.slice(0, 1);
  }

  function groupOf(id) {
    for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i].id === id) return GROUPS[i];
    return GROUPS[GROUPS.length - 1];
  }

  /* ---------- 狀態 ---------- */

  function blankState() {
    return { version: VERSION, people: [], interactions: [], settings: { quietDays: 45 } };
  }

  var state = blankState();

  function normalize(raw) {
    var next = blankState();
    if (!raw || typeof raw !== 'object') return next;
    if (Array.isArray(raw.people)) {
      next.people = raw.people.filter(function (p) { return p && typeof p.name === 'string' && p.name.trim(); })
        .map(function (p) {
          return {
            id: p.id || uid('p'),
            name: String(p.name).trim(),
            group: groupOf(p.group).id,
            closeness: Math.min(5, Math.max(1, parseInt(p.closeness, 10) || 3)),
            birthday: /^\d{4}-\d{2}-\d{2}$/.test(p.birthday || '') ? p.birthday : '',
            tags: Array.isArray(p.tags) ? p.tags.filter(Boolean).map(String) : [],
            note: typeof p.note === 'string' ? p.note : '',
            createdAt: p.createdAt || todayISO()
          };
        });
    }
    var ids = {};
    next.people.forEach(function (p) { ids[p.id] = true; });
    if (Array.isArray(raw.interactions)) {
      next.interactions = raw.interactions.filter(function (it) {
        return it && ids[it.personId] && /^\d{4}-\d{2}-\d{2}$/.test(it.date || '');
      }).map(function (it) {
        return {
          id: it.id || uid('i'),
          personId: it.personId,
          date: it.date,
          type: TYPES.indexOf(it.type) >= 0 ? it.type : '其他',
          note: typeof it.note === 'string' ? it.note : ''
        };
      });
    }
    if (raw.settings && raw.settings.quietDays) {
      next.settings.quietDays = Math.min(365, Math.max(7, parseInt(raw.settings.quietDays, 10) || 45));
    }
    return next;
  }

  function load() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      state = raw ? normalize(JSON.parse(raw)) : blankState();
    } catch (err) {
      console.warn('無法讀取本機資料，改用空白資料集', err);
      state = blankState();
    }
    return state;
  }

  function save() {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('資料儲存失敗', err);
    }
    listeners.forEach(function (fn) { fn(state); });
  }

  function onChange(fn) { listeners.push(fn); }

  function getState() { return state; }

  /* ---------- 人物 ---------- */

  function addPerson(data) {
    var person = normalize({ people: [Object.assign({ id: uid('p'), createdAt: todayISO() }, data)] }).people[0];
    if (!person) throw new Error('姓名不可空白');
    state.people.push(person);
    save();
    return person;
  }

  function updatePerson(id, data) {
    var person = findPerson(id);
    if (!person) return null;
    Object.assign(person, {
      name: String(data.name || person.name).trim() || person.name,
      group: groupOf(data.group).id,
      closeness: Math.min(5, Math.max(1, parseInt(data.closeness, 10) || person.closeness)),
      birthday: /^\d{4}-\d{2}-\d{2}$/.test(data.birthday || '') ? data.birthday : '',
      tags: Array.isArray(data.tags) ? data.tags : person.tags,
      note: typeof data.note === 'string' ? data.note : person.note
    });
    save();
    return person;
  }

  function removePerson(id) {
    state.people = state.people.filter(function (p) { return p.id !== id; });
    state.interactions = state.interactions.filter(function (it) { return it.personId !== id; });
    save();
  }

  function findPerson(id) {
    for (var i = 0; i < state.people.length; i++) if (state.people[i].id === id) return state.people[i];
    return null;
  }

  /* ---------- 互動 ---------- */

  function addInteraction(data) {
    var item = {
      id: uid('i'),
      personId: data.personId,
      date: /^\d{4}-\d{2}-\d{2}$/.test(data.date || '') ? data.date : todayISO(),
      type: TYPES.indexOf(data.type) >= 0 ? data.type : '其他',
      note: String(data.note || '').slice(0, 500)
    };
    if (!findPerson(item.personId)) throw new Error('找不到對應的人物');
    state.interactions.push(item);
    save();
    return item;
  }

  function updateInteraction(id, data) {
    var item = findInteraction(id);
    if (!item) return null;
    if (data.personId && findPerson(data.personId)) item.personId = data.personId;
    if (/^\d{4}-\d{2}-\d{2}$/.test(data.date || '')) item.date = data.date;
    if (TYPES.indexOf(data.type) >= 0) item.type = data.type;
    if (typeof data.note === 'string') item.note = data.note.slice(0, 500);
    save();
    return item;
  }

  function removeInteraction(id) {
    state.interactions = state.interactions.filter(function (it) { return it.id !== id; });
    save();
  }

  function findInteraction(id) {
    for (var i = 0; i < state.interactions.length; i++) if (state.interactions[i].id === id) return state.interactions[i];
    return null;
  }

  /* ---------- 查詢 ---------- */

  function interactionsOf(personId) {
    return state.interactions
      .filter(function (it) { return it.personId === personId; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }

  function lastInteraction(personId) {
    var list = interactionsOf(personId);
    return list.length ? list[0] : null;
  }

  function daysSinceContact(personId) {
    var last = lastInteraction(personId);
    return last ? daysSince(last.date) : Infinity;
  }

  function isOverdue(personId) {
    return daysSinceContact(personId) > state.settings.quietDays;
  }

  function nextBirthday(birthday) {
    var d = parseISO(birthday);
    if (!d) return null;
    var now = new Date();
    var year = now.getFullYear();
    var next = new Date(year, d.getMonth(), d.getDate());
    if (daysSince(todayISO(next)) > 0) next = new Date(year + 1, d.getMonth(), d.getDate());
    var diff = Math.round((next - parseISO(todayISO())) / 86400000);
    return { date: next, days: diff };
  }

  function stats() {
    var nowMonth = todayISO().slice(0, 7);
    var monthCount = state.interactions.filter(function (it) { return it.date.slice(0, 7) === nowMonth; }).length;
    var overdue = state.people.filter(function (p) { return isOverdue(p.id); }).length;
    var soon = state.people.filter(function (p) {
      var b = nextBirthday(p.birthday);
      return b && b.days <= 30;
    }).length;
    return { people: state.people.length, month: monthCount, overdue: overdue, soon: soon };
  }

  /* ---------- 匯出／匯入 ---------- */

  function exportJSON() {
    return JSON.stringify({
      app: 'life-tree',
      version: VERSION,
      exportedAt: new Date().toISOString(),
      people: state.people,
      interactions: state.interactions,
      settings: state.settings
    }, null, 2);
  }

  function importJSON(text) {
    var raw = JSON.parse(text);
    var incoming = normalize(raw);
    var known = {};
    state.people.forEach(function (p) { known[p.id] = true; });
    var addedPeople = 0, addedInteractions = 0;
    incoming.people.forEach(function (p) {
      if (!known[p.id]) { state.people.push(p); known[p.id] = true; addedPeople++; }
    });
    var knownIt = {};
    state.interactions.forEach(function (it) { knownIt[it.id] = true; });
    incoming.interactions.forEach(function (it) {
      if (!knownIt[it.id] && known[it.personId]) { state.interactions.push(it); knownIt[it.id] = true; addedInteractions++; }
    });
    if (incoming.settings.quietDays) state.settings.quietDays = incoming.settings.quietDays;
    save();
    return { people: addedPeople, interactions: addedInteractions };
  }

  function reset() {
    state = blankState();
    save();
  }

  /* ---------- 範例資料 ---------- */

  function daysAgoISO(n) {
    var d = new Date();
    d.setDate(d.getDate() - n);
    return todayISO(d);
  }

  function birthdayNear(daysFromNow) {
    var d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function loadDemo() {
    state = blankState();
    var seed = [
      { name: '林雅婷', group: 'family', closeness: 5, birthday: birthdayNear(12), tags: ['媽媽', '台中'], note: '每週日固定通話；喜歡桂花烏龍。' },
      { name: '陳柏宇', group: 'friend', closeness: 5, birthday: '1994-07-02', tags: ['大學', '登山'], note: '認識十年，去年一起走完嘉明湖。' },
      { name: '王思涵', group: 'friend', closeness: 4, birthday: birthdayNear(23), tags: ['大學', '攝影'], note: '在台北開攝影工作室，喜歡底片。' },
      { name: '黃俊豪', group: 'work', closeness: 3, birthday: '1990-05-09', tags: ['產品部'], note: '合作專案的 PM，習慣早上回信。' },
      { name: '李佳穎', group: 'work', closeness: 4, birthday: '1992-09-30', tags: ['設計', '咖啡'], note: '手沖咖啡同好，推薦過很多豆子。' },
      { name: '張哲瑋', group: 'school', closeness: 3, birthday: '1993-01-17', tags: ['高中'], note: '高中同學，現在在高雄做建築。' },
      { name: '吳佩珊', group: 'friend', closeness: 2, birthday: '1995-12-25', tags: ['瑜珈'], note: '瑜伽課認識，偶爾一起上課。' },
      { name: '劉冠廷', group: 'friend', closeness: 3, tags: ['鄰居', '籃球'], note: '住樓下，週末常在球場遇到。' },
      { name: '蔡宜蓁', group: 'family', closeness: 4, birthday: '1996-06-08', tags: ['表姊'], note: '在東京工作，過年才會回來。' },
      { name: '周宥辰', group: 'other', closeness: 2, tags: ['健身房'], note: '健身房的教練，很會調整動作。' }
    ];
    seed.forEach(function (p) {
      var person = normalize({ people: [Object.assign({ id: uid('p'), createdAt: daysAgoISO(200) }, p)] }).people[0];
      state.people.push(person);
    });
    var byName = {};
    state.people.forEach(function (p) { byName[p.name] = p.id; });

    var logs = [
      ['林雅婷', 2, '通話', '聊了半小時，她說院子裡的桂花開了。'],
      ['林雅婷', 30, '見面', '回台中吃飯，帶了鳳梨酥。'],
      ['林雅婷', 65, '訊息', '傳了體檢報告，一切正常。'],
      ['陳柏宇', 5, '聚餐', '牛肉麵老店，聊到想去雪山。'],
      ['陳柏宇', 40, '通話', '他換工作了，新公司離家更近。'],
      ['陳柏宇', 95, '見面', '一起爬七星山，天氣很好。'],
      ['王思涵', 21, '訊息', '問她展覽的事，順便約拍照。'],
      ['王思涵', 70, '見面', '在她的工作室看新作品。'],
      ['黃俊豪', 8, '訊息', '專案時程確認，下週二要交。'],
      ['黃俊豪', 35, '見面', '會議室討論需求，改了兩版。'],
      ['黃俊豪', 88, '訊息', '請假前交代代理人。'],
      ['李佳穎', 3, '見面', '中午一起吃飯，她推薦了新的手沖店。'],
      ['李佳穎', 26, '訊息', '傳了咖啡豆連結。'],
      ['張哲瑋', 120, '訊息', '他在高雄的新案子完工了。'],
      ['張哲瑋', 300, '通話', '聊高中同學會的事。'],
      ['吳佩珊', 9, '見面', '瑜伽課後一起喝豆漿。'],
      ['劉冠廷', 14, '見面', '球場三對三，輸了兩場。'],
      ['劉冠廷', 55, '訊息', '借了工具箱，下週還。'],
      ['蔡宜蓁', 18, '通話', '視訊聊東京的生活，她說春天會回來。'],
      ['蔡宜蓁', 110, '訊息', '寄了鳳梨酥給她。'],
      ['周宥辰', 60, '見面', '教練調整深蹲姿勢。']
    ];

    logs.forEach(function (row) {
      if (!byName[row[0]]) return;
      state.interactions.push({
        id: uid('i'),
        personId: byName[row[0]],
        date: daysAgoISO(row[1]),
        type: row[2],
        note: row[3]
      });
    });

    save();
  }

  function isEmpty() {
    return state.people.length === 0;
  }

  global.LT = {
    GROUPS: GROUPS,
    TYPES: TYPES,
    CLOSENESS_LABELS: CLOSENESS_LABELS,
    VERSION: VERSION,
    load: load,
    save: save,
    onChange: onChange,
    getState: getState,
    addPerson: addPerson,
    updatePerson: updatePerson,
    removePerson: removePerson,
    findPerson: findPerson,
    addInteraction: addInteraction,
    updateInteraction: updateInteraction,
    removeInteraction: removeInteraction,
    findInteraction: findInteraction,
    interactionsOf: interactionsOf,
    lastInteraction: lastInteraction,
    daysSinceContact: daysSinceContact,
    isOverdue: isOverdue,
    nextBirthday: nextBirthday,
    stats: stats,
    exportJSON: exportJSON,
    importJSON: importJSON,
    reset: reset,
    loadDemo: loadDemo,
    isEmpty: isEmpty,
    groupOf: groupOf,
    initials: initials,
    todayISO: todayISO,
    daysSince: daysSince,
    formatDate: formatDate,
    relativeDays: relativeDays
  };
})(window);
