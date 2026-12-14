/* 人生樹 v2 — 介面邏輯 */

(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var ui = {
    view: 'tree',
    search: '',
    groupFilter: 'all',
    sort: 'recent',
    typeFilter: 'all',
    drawerId: null,
    lastFocus: null
  };

  var toastTimer = null;

  /* ---------- 小工具 ---------- */

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(message) {
    var node = $('#toast');
    node.textContent = message;
    node.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove('is-visible'); }, 2400);
  }

  function avatarHTML(person, extraClass) {
    var g = LT.groupOf(person.group);
    return '<span class="avatar ' + (extraClass || '') + '" style="background:' + g.color + '" aria-hidden="true">' +
      esc(LT.initials(person.name)) + '</span>';
  }

  function dotsHTML(level) {
    var out = '<span class="dots" aria-hidden="true">';
    for (var i = 1; i <= 5; i++) out += '<i class="' + (i <= level ? 'on' : '') + '"></i>';
    return out + '</span>';
  }

  function badgeHTML(person) {
    var birthday = LT.nextBirthday(person.birthday);
    var when = LT.daysSinceContact(person.id);
    if (birthday && birthday.days <= 14) {
      return '<span class="badge">' + (birthday.days === 0 ? '今天生日' : '生日 ' + birthday.days + ' 天後') + '</span>';
    }
    if (LT.isOverdue(person.id)) return '<span class="badge">待問候</span>';
    if (when <= 7) return '<span class="badge is-ok">最近聯絡</span>';
    return '';
  }

  /* ---------- 初始建置 ---------- */

  function buildStaticControls() {
    var groupSelect = $('#person-group');
    groupSelect.innerHTML = LT.GROUPS.map(function (g) {
      return '<option value="' + g.id + '">' + g.label + '</option>';
    }).join('');

    var typeSelect = $('#interaction-type');
    typeSelect.innerHTML = LT.TYPES.map(function (t) {
      return '<option value="' + t + '">' + t + '</option>';
    }).join('');

    var legend = $('#legend');
    legend.innerHTML = LT.GROUPS.map(function (g) {
      return '<li><span class="dot" style="background:' + g.color + '"></span>' + g.label + '</li>';
    }).join('') + '<li><span class="ring"></span>超過提醒天數未聯絡</li>';
  }

  function buildChips() {
    var counts = {};
    LT.getState().people.forEach(function (p) { counts[p.group] = (counts[p.group] || 0) + 1; });

    var groupChips = [{ id: 'all', label: '全部' }].concat(LT.GROUPS);
    $('#group-filter').innerHTML = groupChips.map(function (g) {
      var count = g.id === 'all' ? LT.getState().people.length : (counts[g.id] || 0);
      return '<button type="button" class="chip" data-group="' + g.id + '" aria-pressed="' +
        (ui.groupFilter === g.id) + '">' + g.label + ' ' + count + '</button>';
    }).join('');

    var typeChips = [{ id: 'all', label: '全部' }].concat(LT.TYPES.map(function (t) { return { id: t, label: t }; }));
    $('#type-filter').innerHTML = typeChips.map(function (t) {
      return '<button type="button" class="chip" data-type="' + esc(t.id) + '" aria-pressed="' +
        (ui.typeFilter === t.id) + '">' + esc(t.label) + '</button>';
    }).join('');
  }

  /* ---------- 檢視 ---------- */

  function renderStats() {
    var s = LT.stats();
    var items = [
      { label: '樹上的人物', value: s.people, sub: LT.getState().people.length ? '共 ' + new Set(LT.getState().people.map(function (p) { return p.group; })).size + ' 種關係' : '尚未開始' },
      { label: '本月互動', value: s.month, sub: '每一次都算數' },
      { label: '待問候', value: s.overdue, sub: '超過 ' + LT.getState().settings.quietDays + ' 天未聯絡', warn: s.overdue > 0 },
      { label: '30 天內生日', value: s.soon, sub: '提早準備禮物' }
    ];
    $('#stats').innerHTML = items.map(function (it) {
      return '<div class="stat' + (it.warn ? ' is-warn' : '') + '"><span>' + it.label + '</span><strong>' +
        it.value + '</strong><small>' + esc(it.sub) + '</small></div>';
    }).join('');
  }

  function renderTree() {
    var state = LT.getState();
    LifeTree.render($('#tree-svg'), {
      people: state.people,
      groups: LT.GROUPS,
      metrics: {
        isOverdue: LT.isOverdue,
        daysSinceContact: LT.daysSinceContact,
        lastInteraction: LT.lastInteraction
      },
      onSelect: openDrawer
    });
  }

  function renderSide() {
    var people = LT.getState().people.slice();

    var overdue = people.filter(function (p) { return LT.isOverdue(p.id); })
      .sort(function (a, b) { return LT.daysSinceContact(b.id) - LT.daysSinceContact(a.id); })
      .slice(0, 5);

    $('#nudge-count').textContent = people.filter(function (p) { return LT.isOverdue(p.id); }).length;
    $('#nudge-list').innerHTML = overdue.length ? overdue.map(function (p) {
      var when = LT.daysSinceContact(p.id);
      return '<li><button type="button" class="mini-item" data-person="' + p.id + '">' +
        avatarHTML(p) + '<span class="grow"><span class="name">' + esc(p.name) + '</span>' +
        '<span class="sub">' + (isFinite(when) ? when + ' 天未聯絡' : '尚未記錄互動') + '</span></span></button></li>';
    }).join('') : '<li><p class="mini-empty">目前沒有需要問候的人。</p></li>';

    var birthdays = people.map(function (p) {
      var b = LT.nextBirthday(p.birthday);
      return b ? { person: p, b: b } : null;
    }).filter(function (x) { return x && x.b.days <= 60; })
      .sort(function (a, b) { return a.b.days - b.b.days; })
      .slice(0, 5);

    $('#birthday-list').innerHTML = birthdays.length ? birthdays.map(function (x) {
      var d = x.b.date;
      return '<li><button type="button" class="mini-item" data-person="' + x.person.id + '">' +
        avatarHTML(x.person) + '<span class="grow"><span class="name">' + esc(x.person.name) + '</span>' +
        '<span class="sub">' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · ' +
        (x.b.days === 0 ? '今天' : x.b.days + ' 天後') + '</span></span></button></li>';
    }).join('') : '<li><p class="mini-empty">未來 60 天沒有生日。</p></li>';
  }

  function filteredPeople() {
    var keyword = ui.search.toLowerCase();
    var list = LT.getState().people.filter(function (p) {
      if (ui.groupFilter !== 'all' && p.group !== ui.groupFilter) return false;
      if (!keyword) return true;
      var haystack = [p.name, p.note, (p.tags || []).join(' ')].join(' ').toLowerCase();
      if (haystack.indexOf(keyword) >= 0) return true;
      return LT.interactionsOf(p.id).some(function (it) {
        return (it.note + ' ' + it.type).toLowerCase().indexOf(keyword) >= 0;
      });
    });

    list.sort(function (a, b) {
      if (ui.sort === 'closeness') {
        if (b.closeness !== a.closeness) return b.closeness - a.closeness;
        return String(a.name).localeCompare(String(b.name), 'zh-Hant');
      }
      if (ui.sort === 'name') return String(a.name).localeCompare(String(b.name), 'zh-Hant');
      var da = LT.daysSinceContact(a.id);
      var db = LT.daysSinceContact(b.id);
      return da === db ? 0 : da - db;
    });
    return list;
  }

  function renderPeople() {
    var list = filteredPeople();
    var grid = $('#people-grid');
    grid.innerHTML = list.map(function (p) {
      var g = LT.groupOf(p.group);
      var when = LT.daysSinceContact(p.id);
      var tags = (p.tags || []).slice(0, 3).map(function (t) {
        return '<span class="tag">' + esc(t) + '</span>';
      }).join('');
      return '<button type="button" class="person-card" data-person="' + p.id + '">' +
        '<span class="person-top">' + avatarHTML(p) +
        '<span class="who"><h3>' + esc(p.name) + '</h3><span class="group-tag">' + g.label + '</span></span>' +
        badgeHTML(p) + '</span>' +
        '<span class="person-meta"><span>' + (isFinite(when) ? LT.relativeDays(when) + '聯絡' : '尚未記錄互動') + '</span>' +
        dotsHTML(p.closeness) + '</span>' +
        (p.note ? '<p class="person-note">' + esc(p.note) + '</p>' : '') +
        (tags ? '<span class="tags">' + tags + '</span>' : '') +
        '</button>';
    }).join('');
    $('#people-empty').hidden = list.length > 0;
    $('#people-empty').textContent = LT.getState().people.length
      ? '沒有符合條件的人物，換個關鍵字或篩選條件試試。'
      : '這裡還空著。按右上角「新增人物」，種下第一片葉子。';
  }

  function renderFeed() {
    var keyword = ui.search.toLowerCase();
    var items = LT.getState().interactions.filter(function (it) {
      if (ui.typeFilter !== 'all' && it.type !== ui.typeFilter) return false;
      if (!keyword) return true;
      var person = LT.findPerson(it.personId);
      return ((person ? person.name : '') + ' ' + it.note + ' ' + it.type).toLowerCase().indexOf(keyword) >= 0;
    }).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });

    var months = {};
    items.forEach(function (it) {
      var key = it.date.slice(0, 7);
      (months[key] = months[key] || []).push(it);
    });

    var keys = Object.keys(months).sort().reverse();
    $('#feed').innerHTML = keys.map(function (key) {
      var parts = key.split('-');
      var rows = months[key].map(function (it) {
        var person = LT.findPerson(it.personId);
        if (!person) return '';
        return '<li class="entry">' +
          '<span class="date">' + LT.formatDate(it.date) + '</span>' +
          avatarHTML(person) +
          '<span class="what"><span class="who">' + esc(person.name) + '<span class="type">' + esc(it.type) + '</span></span>' +
          (it.note ? '<p class="note">' + esc(it.note) + '</p>' : '') + '</span>' +
          '<span class="row-actions">' +
          '<button type="button" class="icon-btn" data-edit-interaction="' + it.id + '" aria-label="編輯這筆互動"><svg><use href="#i-edit"/></svg></button>' +
          '<button type="button" class="icon-btn" data-del-interaction="' + it.id + '" aria-label="刪除這筆互動"><svg><use href="#i-trash"/></svg></button>' +
          '</span></li>';
      }).join('');
      return '<section class="month"><h2>' + parts[0] + ' 年 ' + Number(parts[1]) + ' 月</h2><ul class="feed-list">' + rows + '</ul></section>';
    }).join('');

    var isEmpty = !items.length;
    $('#feed-empty').hidden = !isEmpty;
    $('#feed-empty').textContent = LT.getState().interactions.length
      ? '沒有符合條件的互動紀錄。'
      : '還沒有互動紀錄。每一次見面、通話或訊息，都值得留下來。';
  }

  function renderAll() {
    renderStats();
    renderTree();
    renderSide();
    renderPeople();
    renderFeed();
    buildChips();
  }

  function switchView(name) {
    ui.view = name;
    $$('.tab').forEach(function (tab) {
      var active = tab.dataset.view === name;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    ['tree', 'people', 'feed'].forEach(function (key) {
      var section = $('#view-' + key);
      var active = key === name;
      section.hidden = !active;
      section.classList.toggle('is-active', active);
    });
  }

  /* ---------- 抽屜 ---------- */

  function openDrawer(id) {
    var person = LT.findPerson(id);
    if (!person) return;
    ui.drawerId = id;
    ui.lastFocus = document.activeElement;

    var group = LT.groupOf(person.group);
    var list = LT.interactionsOf(id);
    var when = LT.daysSinceContact(id);
    var birthday = LT.nextBirthday(person.birthday);

    $('#drawer-avatar').style.background = group.color;
    $('#drawer-avatar').textContent = LT.initials(person.name);
    $('#drawer-name').textContent = person.name;
    $('#drawer-meta').textContent = group.label + ' · ' + LT.CLOSENESS_LABELS[person.closeness - 1] +
      (person.birthday ? ' · 生日 ' + LT.formatDate(person.birthday) : '');

    var cells = [
      { label: '上次聯絡', value: isFinite(when) ? LT.relativeDays(when) : '尚未記錄' },
      { label: '互動次數', value: list.length + ' 次' },
      { label: '親近度', value: dotsHTML(person.closeness) },
      { label: '下個生日', value: birthday ? (birthday.days === 0 ? '今天' : birthday.days + ' 天後') : '未填寫' }
    ];

    var timeline = list.slice(0, 10).map(function (it) {
      return '<li><p class="t-head">' + esc(it.type) + '<span class="t-date">' + LT.formatDate(it.date) + '</span></p>' +
        (it.note ? '<p class="t-note">' + esc(it.note) + '</p>' : '') + '</li>';
    }).join('');

    $('#drawer-body').innerHTML =
      '<div class="detail-grid">' + cells.map(function (c) {
        return '<div class="detail-cell"><span>' + c.label + '</span><strong>' + c.value + '</strong></div>';
      }).join('') + '</div>' +
      (person.tags && person.tags.length ? '<div class="tags">' + person.tags.map(function (t) {
        return '<span class="tag">' + esc(t) + '</span>';
      }).join('') + '</div>' : '') +
      (person.note ? '<section class="drawer-section"><h3>備註</h3><p class="drawer-note">' + esc(person.note) + '</p></section>' : '') +
      '<section class="drawer-section"><h3>互動時間軸</h3>' +
      (timeline ? '<ul class="timeline">' + timeline + '</ul>' : '<p class="mini-empty">還沒有紀錄。</p>') +
      '</section>' +
      '<div class="drawer-actions">' +
      '<button type="button" class="btn btn-primary" data-act="add-interaction">記錄互動</button>' +
      '<button type="button" class="btn btn-ghost" data-act="edit">編輯人物</button>' +
      '<button type="button" class="btn btn-danger" data-act="delete">刪除</button>' +
      '</div>';

    var drawer = $('#drawer');
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    $('#scrim').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#drawer-close').focus();
  }

  function closeDrawer() {
    var drawer = $('#drawer');
    if (!drawer.classList.contains('is-open')) return;
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    $('#scrim').hidden = true;
    document.body.style.overflow = '';
    ui.drawerId = null;
    if (ui.lastFocus && ui.lastFocus.focus) ui.lastFocus.focus();
  }

  /* ---------- 對話框 ---------- */

  function openPersonDialog(id) {
    var form = $('#person-form');
    form.reset();
    $('#closeness-out').value = '3';
    $$('.error', form).forEach(function (e) { e.hidden = true; });

    if (id) {
      var p = LT.findPerson(id);
      if (!p) return;
      form.elements.id.value = p.id;
      form.elements.name.value = p.name;
      form.elements.group.value = p.group;
      form.elements.closeness.value = p.closeness;
      form.elements.birthday.value = p.birthday || '';
      form.elements.tags.value = (p.tags || []).join('、');
      form.elements.note.value = p.note || '';
      $('#person-dialog-title').textContent = '編輯人物';
    } else {
      form.elements.id.value = '';
      $('#person-dialog-title').textContent = '新增人物';
    }
    $('#closeness-out').value = form.elements.closeness.value;
    $('#person-dialog').showModal();
    form.elements.name.focus();
  }

  function parseTags(value) {
    return String(value || '').split(/[,，、;；\s]+/).map(function (t) { return t.trim(); }).filter(Boolean);
  }

  function submitPerson(ev) {
    ev.preventDefault();
    var form = ev.target;
    var data = {
      name: form.elements.name.value.trim(),
      group: form.elements.group.value,
      closeness: form.elements.closeness.value,
      birthday: form.elements.birthday.value,
      tags: parseTags(form.elements.tags.value),
      note: form.elements.note.value.trim()
    };
    var error = $('[data-error="name"]', form);
    if (!data.name) {
      error.hidden = false;
      form.elements.name.focus();
      return;
    }
    error.hidden = true;

    if (form.elements.id.value) {
      LT.updatePerson(form.elements.id.value, data);
      toast('已更新「' + data.name + '」');
    } else {
      LT.addPerson(data);
      toast('已種下「' + data.name + '」');
    }
    $('#person-dialog').close();
    if (ui.drawerId) openDrawer(ui.drawerId);
  }

  function openInteractionDialog(personId, interactionId) {
    var form = $('#interaction-form');
    form.reset();
    var people = LT.getState().people;
    if (!people.length) {
      toast('先新增人物，才能記錄互動');
      return;
    }
    $('#interaction-person').innerHTML = people.map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.name) + '（' + LT.groupOf(p.group).label + '）</option>';
    }).join('');
    form.elements.date.value = LT.todayISO();

    if (interactionId) {
      var it = LT.findInteraction(interactionId);
      if (!it) return;
      form.elements.id.value = it.id;
      form.elements.personId.value = it.personId;
      form.elements.date.value = it.date;
      form.elements.type.value = it.type;
      form.elements.note.value = it.note || '';
      $('#interaction-dialog-title').textContent = '編輯互動';
    } else {
      form.elements.id.value = '';
      if (personId) form.elements.personId.value = personId;
      $('#interaction-dialog-title').textContent = '記錄互動';
    }
    $('#interaction-dialog').showModal();
  }

  function submitInteraction(ev) {
    ev.preventDefault();
    var form = ev.target;
    var data = {
      personId: form.elements.personId.value,
      date: form.elements.date.value || LT.todayISO(),
      type: form.elements.type.value,
      note: form.elements.note.value.trim()
    };
    if (!data.personId) {
      toast('請選擇互動對象');
      return;
    }
    if (form.elements.id.value) {
      LT.updateInteraction(form.elements.id.value, data);
      toast('互動紀錄已更新');
    } else {
      LT.addInteraction(data);
      toast('已記錄這次互動');
    }
    $('#interaction-dialog').close();
    if (ui.drawerId) openDrawer(ui.drawerId);
  }

  function openSettings() {
    var form = $('#settings-form');
    form.elements.quietDays.value = LT.getState().settings.quietDays;
    var state = LT.getState();
    $('#storage-info').textContent = '目前 ' + state.people.length + ' 位人物、' +
      state.interactions.length + ' 筆互動，約 ' +
      Math.max(1, Math.round(JSON.stringify(state).length / 1024)) + ' KB。';
    $('#settings-dialog').showModal();
  }

  function downloadJSON() {
    var blob = new Blob([LT.exportJSON()], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'life-tree-' + LT.todayISO() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('已匯出備份檔');
  }

  /* ---------- 事件 ---------- */

  function bindEvents() {
    $$('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () { switchView(tab.dataset.view); });
    });

    $('#btn-add-person').addEventListener('click', function () { openPersonDialog(); });
    $('#btn-add-interaction').addEventListener('click', function () { openInteractionDialog(); });
    $('#btn-settings').addEventListener('click', openSettings);
    $('#btn-export').addEventListener('click', downloadJSON);
    $('#btn-import').addEventListener('click', function () { $('#import-file').click(); });

    $('#import-file').addEventListener('change', function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var result = LT.importJSON(String(reader.result));
          toast('匯入完成：新增 ' + result.people + ' 位人物、' + result.interactions + ' 筆互動');
        } catch (err) {
          toast('匯入失敗：檔案格式不正確');
        }
      };
      reader.readAsText(file);
      ev.target.value = '';
    });

    $('#btn-demo').addEventListener('click', function () {
      if (LT.getState().people.length && !confirm('載入範例會取代目前的資料，確定嗎？')) return;
      LT.loadDemo();
      $('#settings-dialog').close();
      toast('已載入範例資料');
    });

    $('#btn-reset').addEventListener('click', function () {
      if (!confirm('這會刪除全部人物與互動紀錄，且無法復原。確定要清空嗎？')) return;
      LT.reset();
      $('#settings-dialog').close();
      toast('資料已清空');
    });

    $('#settings-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var days = parseInt($('#settings-form').elements.quietDays.value, 10);
      LT.getState().settings.quietDays = Math.min(365, Math.max(7, days || 45));
      LT.save();
      $('#settings-dialog').close();
      toast('設定已儲存');
    });

    $('#person-form').addEventListener('submit', submitPerson);
    $('#interaction-form').addEventListener('submit', submitInteraction);

    $('#closeness-range').addEventListener('input', function (ev) {
      $('#closeness-out').value = ev.target.value;
    });

    $$('[data-close]').forEach(function (btn) {
      btn.addEventListener('click', function () { btn.closest('dialog').close(); });
    });

    /* 點對話框背景關閉 */
    $$('.modal').forEach(function (dialog) {
      dialog.addEventListener('click', function (ev) {
        if (ev.target === dialog) dialog.close();
      });
    });

    $('#drawer-close').addEventListener('click', closeDrawer);
    $('#scrim').addEventListener('click', closeDrawer);

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeDrawer();
    });

    $('#drawer').addEventListener('click', function (ev) {
      var act = ev.target.closest('[data-act]');
      if (!act || !ui.drawerId) return;
      var person = LT.findPerson(ui.drawerId);
      if (act.dataset.act === 'add-interaction') openInteractionDialog(ui.drawerId);
      if (act.dataset.act === 'edit') openPersonDialog(ui.drawerId);
      if (act.dataset.act === 'delete' && person) {
        if (!confirm('刪除「' + person.name + '」以及他的所有互動紀錄？')) return;
        LT.removePerson(ui.drawerId);
        closeDrawer();
        toast('已刪除');
      }
    });

    document.addEventListener('click', function (ev) {
      var personTrigger = ev.target.closest('[data-person]');
      if (personTrigger) { openDrawer(personTrigger.dataset.person); return; }

      var editInteraction = ev.target.closest('[data-edit-interaction]');
      if (editInteraction) { openInteractionDialog(null, editInteraction.dataset.editInteraction); return; }

      var delInteraction = ev.target.closest('[data-del-interaction]');
      if (delInteraction) {
        if (confirm('刪除這筆互動紀錄？')) {
          LT.removeInteraction(delInteraction.dataset.delInteraction);
          toast('已刪除互動紀錄');
        }
        return;
      }

      var groupChip = ev.target.closest('[data-group]');
      if (groupChip) { ui.groupFilter = groupChip.dataset.group; renderPeople(); buildChips(); return; }

      var typeChip = ev.target.closest('[data-type]');
      if (typeChip) { ui.typeFilter = typeChip.dataset.type; renderFeed(); buildChips(); }
    });

    $('#people-sort').addEventListener('change', function (ev) {
      ui.sort = ev.target.value;
      renderPeople();
    });

    $('#global-search').addEventListener('input', function (ev) {
      ui.search = ev.target.value.trim();
      if (ui.search && ui.view !== 'people') switchView('people');
      renderPeople();
      renderFeed();
    });

    $('#tree-svg').addEventListener('dblclick', function (ev) {
      if (ev.target.id === 'tree-svg') openPersonDialog();
    });

    /* 儲存後同步畫面 */
    LT.onChange(renderAll);
  }

  /* ---------- 啟動 ---------- */

  LT.load();
  buildStaticControls();
  bindEvents();
  renderAll();

  if (LT.isEmpty()) {
    setTimeout(function () { toast('歡迎使用人生樹：先新增人物，或在設定中載入範例'); }, 600);
  }

  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 離線快取失敗不影響使用 */ });
    });
  }
})();
