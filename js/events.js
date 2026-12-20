/* 私人活動通知；活動獨立存於 life_events，不混入單列人物快照。 */
(function (g) {
  'use strict';
  var state = { user: null, items: [], loading: false, error: '', push: 'unknown', initialized: false };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); };
  function client() { return g.Sync.authClient(); }
  function root() { return $('#events-root'); }
  function localInput(date) { var d = new Date(date); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
  function dateLabel(value) { return new Intl.DateTimeFormat('zh-TW', { dateStyle: 'full', timeStyle: 'short' }).format(new Date(value)); }
  function setStatus(text, error) { var n = $('#event-form-status'); if (!n) return; n.textContent = text || ''; n.classList.toggle('is-error', !!error); }
  function injectDialog() {
    if ($('#event-dialog')) return;
    var dlg = document.createElement('dialog'); dlg.id = 'event-dialog'; dlg.className = 'modal event-modal';
    dlg.innerHTML = '<form id="event-form" novalidate><header class="modal-head"><h2 id="event-dialog-title">新增活動</h2><button class="icon-btn" type="button" data-event-close aria-label="關閉">×</button></header><div class="modal-body"><input type="hidden" name="id"><label class="field"><span>活動事項／名稱 <b>*</b></span><input name="title" type="text" required maxlength="160" placeholder="例如：和小美吃晚餐"></label><label class="field"><span>活動日期與時間 <b>*</b></span><input name="startsAt" type="datetime-local" required></label><fieldset class="event-people"><legend>參與人物（可多選；只作為你的私人備註）</legend><div id="event-people-options"></div></fieldset><label class="field"><span>餐廳／地點（選填）</span><input name="location" type="text" maxlength="300" placeholder="餐廳名稱或地址"></label><label class="field"><span>備註（選填）</span><textarea name="notes" rows="3" maxlength="4000" placeholder="訂位資訊、邀約細節等"></textarea></label><fieldset class="event-reminders"><legend>提醒方式</legend><label><input name="remindPreviousDay" type="checkbox" checked> 前一天提醒（活動前 24 小時）</label><label><input name="remindAt" type="checkbox" checked> 指定時間提醒</label><label class="field event-reminder-time"><span>提醒日期與時間 <b>*</b></span><input name="remindAtTime" type="datetime-local" required><small>可設定在活動開始前；指定時間提醒只提醒活動建立者。</small></label></fieldset><p class="form-sync-status" id="event-form-status" role="status" aria-live="polite"></p></div><footer class="modal-foot"><button class="btn btn-ghost" type="button" data-event-close>取消</button><button class="btn btn-primary" type="submit">儲存活動</button></footer></form>';
    document.body.appendChild(dlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.querySelectorAll('[data-event-close]').forEach(function (b) { b.addEventListener('click', function () { dlg.close(); }); });
    $('#event-form').addEventListener('submit', saveEvent);
  }
  function peopleOptions(selected) {
    var ppl = g.LT.getState().people, chosen = new Set(selected || []);
    $('#event-people-options').innerHTML = ppl.length ? ppl.map(function (p) { return '<label class="event-person-option"><input type="checkbox" name="participant" value="' + esc(p.id) + '" ' + (chosen.has(p.id) ? 'checked' : '') + '><span>' + esc(p.name) + '</span><small>' + esc(g.LT.groupOf(p.group).label) + '</small></label>'; }).join('') : '<p class="hint">目前沒有已建立的人物，可先儲存活動，再新增人物。</p>';
  }
  function openDialog(id) {
    injectDialog(); var f = $('#event-form'), item = id ? state.items.find(function (x) { return x.id === id; }) : null;
    f.reset(); f.elements.id.value = item ? item.id : ''; f.elements.title.value = item ? item.title : '';
    var suggestion = new Date(Date.now() + 60 * 60 * 1000); suggestion.setMinutes(Math.ceil(suggestion.getMinutes() / 10) * 10, 0, 0);
    f.elements.startsAt.value = localInput(item ? item.starts_at : suggestion);
    f.elements.remindAtTime.value = localInput(item ? (item.remind_at_time || item.starts_at) : suggestion);
    f.elements.location.value = item ? (item.location || '') : ''; f.elements.notes.value = item ? (item.notes || '') : '';
    f.elements.remindPreviousDay.checked = item ? item.remind_previous_day !== false : true; f.elements.remindAt.checked = item ? item.remind_at !== false : true; f.elements.remindAtTime.disabled = !f.elements.remindAt.checked;
    f.elements.remindAt.addEventListener('change', function () { f.elements.remindAtTime.disabled = !f.elements.remindAt.checked; });
    peopleOptions(item ? (item.participant_ids || []) : []); $('#event-dialog-title').textContent = item ? '編輯活動' : '新增活動'; setStatus(''); $('#event-dialog').showModal();
  }
  async function saveEvent(ev) {
    ev.preventDefault(); var f = ev.target, id = f.elements.id.value, title = f.elements.title.value.trim(), dt = f.elements.startsAt.value;
    if (!title) { setStatus('請填寫活動事項／名稱。', true); return; }
    if (!dt || !isFinite(new Date(dt).getTime()) || new Date(dt).getTime() <= Date.now()) { setStatus('請選擇未來的活動日期與時間。', true); return; }
    var reminderValue = f.elements.remindAtTime.value, reminderDate = new Date(reminderValue), activityDate = new Date(dt);
    if (f.elements.remindAt.checked && (!reminderValue || !isFinite(reminderDate.getTime()) || reminderDate.getTime() <= Date.now() || reminderDate > activityDate)) { setStatus('請設定未來且不晚於活動開始的提醒日期與時間。', true); return; }
    var ids = Array.from(f.querySelectorAll('[name="participant"]:checked')).map(function (x) { return x.value; });
    var people = ids.map(function (pid) { var p = g.LT.findPerson(pid); return p ? { id: p.id, name: p.name } : null; }).filter(Boolean);
    var existing = id ? state.items.find(function (x) { return x.id === id; }) : null;
    var record = { owner_id: state.user.id, title: title, starts_at: activityDate.toISOString(), remind_at_time: f.elements.remindAt.checked ? reminderDate.toISOString() : null, participant_ids: people.map(function (p) { return p.id; }), participant_names: people, location: f.elements.location.value.trim(), notes: f.elements.notes.value.trim(), remind_previous_day: f.elements.remindPreviousDay.checked, remind_at: f.elements.remindAt.checked, status: existing ? existing.status : 'scheduled', updated_at: new Date().toISOString() };
    var button = $('button[type="submit"]', f); button.disabled = true; button.textContent = '儲存中…'; setStatus('正在儲存至你的私人活動清單…');
    try {
      var result = id ? await client().from('life_events').update(record).eq('id', id).eq('owner_id', state.user.id) : await client().from('life_events').insert(record);
      if (result.error) throw result.error;
      $('#event-dialog').close(); await load(); if (g.showToast) g.showToast(id ? '活動已更新' : '活動已建立');
    } catch (e) { setStatus(e.message || '儲存失敗。請確認已套用 Supabase 活動資料庫遷移。', true); }
    finally { button.disabled = false; button.textContent = '儲存活動'; }
  }
  async function removeEvent(id) {
    var item = state.items.find(function (x) { return x.id === id; }); if (!item || !confirm('刪除活動「' + item.title + '」及其未發送提醒？')) return;
    try { var r = await client().from('life_events').delete().eq('id', id).eq('owner_id', state.user.id); if (r.error) throw r.error; await load(); if (g.showToast) g.showToast('活動已刪除，未發送提醒已取消'); }
    catch (e) { state.error = e.message; render(); }
  }
  async function completeEvent(id, button) {
    var item = state.items.find(function (x) { return x.id === id; });
    if (!item || item.status === 'completed' || !confirm('將「' + item.title + '」標記為已完成，並把活動紀錄加入所有參與人物的互動歷史？')) return;
    if (button) { button.disabled = true; button.textContent = '處理中…'; }
    try {
      var result = await client().from('life_events').update({ status: 'completed', updated_at: new Date().toISOString() }).eq('id', id).eq('owner_id', state.user.id).select('id').maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) throw new Error('找不到此活動，或目前帳號沒有權限更新。');
      item.status = 'completed'; item.updated_at = new Date().toISOString();
      var added = g.LT.addCompletedEventInteractions(item), syncError = '';
      try { await g.Sync.saveAndSync(); } catch (e) { syncError = e.message || String(e); }
      await load();
      if (syncError) state.error = '活動已完成，人物互動紀錄已保留在本機；同步失敗：' + syncError + '。請稍後重新同步。';
      render();
      if (g.showToast) g.showToast(added ? '活動已完成，已加入 ' + added + ' 位參與人物的互動紀錄' : '活動已完成；沒有新增參與人物互動紀錄');
    } catch (e) { state.error = '完成活動失敗：' + (e.message || String(e)); render(); }
    finally { if (button) { button.disabled = false; button.textContent = '完成活動'; } }
  }
  function render() {
    var el = root(); if (!el || !state.user) return;
    var sorted = state.items.slice().sort(function (a, b) { return a.starts_at.localeCompare(b.starts_at); });
    var cards = sorted.map(function (x) {
      var participants = Array.isArray(x.participant_names) ? x.participant_names.map(function (p) { return p.name || ''; }).filter(Boolean).join('、') : '';
      var reminderTime = x.remind_at ? '指定時間 ' + new Intl.DateTimeFormat('zh-TW', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(x.remind_at_time || x.starts_at)) : '';
      var completed = x.status === 'completed';
      return '<article class="event-card' + (completed ? ' is-completed' : '') + '"><div class="event-date"><strong>' + esc(dateLabel(x.starts_at)) + '</strong><span>' + (x.remind_previous_day ? '前一天' : '') + (x.remind_previous_day && x.remind_at ? '＋' : '') + (x.remind_at ? esc(reminderTime) : '') + (x.remind_previous_day || x.remind_at ? '提醒' : '未設定提醒') + '</span></div><div class="event-info"><h3>' + esc(x.title) + (completed ? ' <span class="event-completed-badge">已完成</span>' : '') + '</h3>' + (participants ? '<p><b>參與人物</b> ' + esc(participants) + '</p>' : '') + (x.location ? '<p><b>地點</b> ' + esc(x.location) + '</p>' : '') + (x.notes ? '<p class="event-note">' + esc(x.notes) + '</p>' : '') + '</div><div class="event-actions">' + (!completed ? '<button class="btn btn-primary" type="button" data-event-complete="' + esc(x.id) + '">完成活動</button>' : '') + '<button class="btn btn-ghost" type="button" data-event-edit="' + esc(x.id) + '">編輯</button><button class="btn btn-danger" type="button" data-event-delete="' + esc(x.id) + '">刪除</button></div></article>';
    }).join('');
    var pushText = state.push === 'enabled' ? '此裝置推播已啟用並同步' : state.push === 'needs-sync' ? '裝置通知未綁定帳號，點此修復' : state.push === 'check-error' ? '無法驗證伺服器訂閱，點此重試' : state.push === 'unsupported' ? '此瀏覽器目前不支援背景推播' : state.push === 'denied' ? '通知權限已被拒絕，請至系統／瀏覽器設定開啟' : '啟用此裝置的手機推播';
    var isEnabled = state.push === 'enabled';
    el.innerHTML = '<section class="events-hero"><div><span class="events-eyebrow">PRIVATE EVENT REMINDERS</span><h1>多人活動通知</h1><p>為聚餐、邀約或重要事項設定時間；所選人物只是你的私人參與者標記，推播只會送到你已啟用的裝置。</p></div><button class="btn ' + (isEnabled ? 'btn-ghost' : 'btn-primary') + '" type="button" id="btn-event-push">' + esc(pushText) + '</button></section><p class="event-lockscreen-note">通知可能顯示在手機鎖定畫面；本 APP 不會把活動分享給所選人物。</p>' + (state.error ? '<p class="event-alert is-error" role="alert">' + esc(state.error) + '</p>' : '') + '<div class="events-toolbar"><div><h2>你的活動</h2><p>前一天提醒為活動前 24 小時；提醒由伺服器排程，APP 關閉時也可發送。</p></div><button class="btn btn-primary" type="button" id="btn-event-add">＋ 新增活動</button></div>' + (state.loading ? '<p class="event-empty">正在讀取活動…</p>' : cards || '<div class="event-empty"><strong>尚未建立活動</strong><p>新增餐廳聚餐或邀約，並選擇希望接收的提醒時點。</p></div>');
    $('#btn-event-add').addEventListener('click', function () { openDialog(); });
    $('#btn-event-push').addEventListener('click', function () { if (isEnabled) disablePush(); else enablePush(); });
    el.querySelectorAll('[data-event-edit]').forEach(function (b) { b.addEventListener('click', function () { openDialog(b.dataset.eventEdit); }); });
    el.querySelectorAll('[data-event-delete]').forEach(function (b) { b.addEventListener('click', function () { removeEvent(b.dataset.eventDelete); }); });
    el.querySelectorAll('[data-event-complete]').forEach(function (b) { b.addEventListener('click', function () { completeEvent(b.dataset.eventComplete, b); }); });
  }
  async function load() {
    if (!state.user) return; state.loading = true; state.error = ''; render();
    try { var r = await client().from('life_events').select('*').eq('owner_id', state.user.id).order('starts_at', { ascending: true }); if (r.error) throw r.error; state.items = r.data || []; }
    catch (e) { state.error = /life_events|relation|schema cache/i.test(e.message || '') ? '活動資料表尚未部署。請先在 Supabase SQL Editor 執行 supabase-event-notifications.sql。' : e.message; }
    finally { state.loading = false; render(); }
  }
  function decodeKey(value) { var s = value.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var raw = atob(s), out = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; }
  async function pushApi(body) { var r = await client().functions.invoke('push-api', { body: body }); if (r.error) throw r.error; if (r.data && r.data.error) throw new Error(r.data.error); return r.data; }
  async function checkPush() {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { state.push = 'unsupported'; return; }
      if (Notification.permission === 'denied') { state.push = 'denied'; return; }
      var reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
      if (!sub) { state.push = 'disabled'; return; }
      try { var server = await pushApi({ action: 'status', endpoint: sub.endpoint }); state.push = server && server.subscribed ? 'enabled' : 'needs-sync'; }
      catch (_) { state.push = 'check-error'; }
    } catch (_) { state.push = 'unsupported'; }
  }
  async function enablePush() {
    var ua = navigator.userAgent || '', isIOS = /iPhone|iPad|iPod/.test(ua), installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (isIOS && !installed) { alert('iPhone／iPad 請先在 Safari 點「分享」→「加入主畫面」，再從主畫面開啟人生樹後啟用推播。需要 iOS／iPadOS 16.4 以上。'); return; }
    var cfg = g.RENSHU_CONFIG || {}; if (!cfg.pushVapidPublicKey) { state.error = '尚未完成 VAPID 公開金鑰設定。'; render(); return; }
    try {
      if (Notification.permission === 'default') { var permission = await Notification.requestPermission(); if (permission !== 'granted') { state.push = permission === 'denied' ? 'denied' : 'disabled'; render(); return; } }
      if (Notification.permission !== 'granted') { state.push = 'denied'; render(); return; }
      var reg = await navigator.serviceWorker.ready;
      var sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(cfg.pushVapidPublicKey) });
      await pushApi({ action: 'subscribe', subscription: sub.toJSON(), userAgent: navigator.userAgent });
      state.push = 'enabled'; state.error = ''; render(); if (g.showToast) g.showToast('此裝置已啟用活動推播');
    } catch (e) { state.error = '啟用推播失敗：' + (e.message || '請確認 Edge Function 與 VAPID 設定已部署。'); render(); }
  }
  async function disablePush() {
    try { var reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); if (sub) { await pushApi({ action: 'unsubscribe', endpoint: sub.endpoint }); await sub.unsubscribe(); } state.push = 'disabled'; render(); if (g.showToast) g.showToast('此裝置已關閉推播'); }
    catch (e) { state.error = '關閉推播失敗：' + e.message; render(); }
  }
  async function init() {
    if (state.initialized) return; state.initialized = true; injectDialog();
    var el = root(); if (el) el.addEventListener('focusin', function () { if ($('#event-dialog') && $('#event-dialog').open) peopleOptions(Array.from($('#event-form').querySelectorAll('[name="participant"]:checked')).map(function (x) { return x.value; })); });
  }
  async function activate(user) { await init(); state.user = user; await Promise.all([load(), checkPush()]); render(); }
  async function onShow() { if (!state.user) return; await Promise.all([load(), checkPush()]); }
  async function logout() {
    try { var reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); if (sub) { await pushApi({ action: 'unsubscribe', endpoint: sub.endpoint }); await sub.unsubscribe(); } } catch (e) { console.warn('Could not remove this device push subscription on logout', e); }
    state.user = null; state.items = []; state.push = 'unknown';
  }
  async function clearAll() { if (!state.user) return; var r = await client().from('life_events').delete().eq('owner_id', state.user.id); if (r.error) throw r.error; state.items = []; render(); }
  g.Events = { init: init, activate: activate, onShow: onShow, render: render, logout: logout, clearAll: clearAll };
})(window);
