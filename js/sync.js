/* Supabase 單列快照同步；所有資料庫操作都帶有目前登入者的 user_id。 */
(function(g){
  'use strict';
  var client=null, user=null, busy=false;
  function setup(){var cfg=g.RENSHU_CONFIG||{};if(!g.supabase||!cfg.supabaseUrl||!cfg.supabasePublishableKey)throw new Error('缺少 Supabase 前端設定。請檢查 config.js 是否已部署。');client=g.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});return client;}
  function setUser(u){user=u;}
  function getUser(){return user;}
  function ensure(){if(!client)setup();if(!user||!user.id)throw new Error('登入狀態已失效，請重新登入。');}
  function readable(e){return e&&e.message?e.message:String(e||'未知錯誤');}
  async function fetchRemote(){ensure();var r=await client.from('renshu_snapshots').select('user_id,payload,updated_at').eq('user_id',user.id).maybeSingle();if(r.error)throw new Error('讀取雲端資料失敗：'+readable(r.error));return r.data&&r.data.payload? r.data.payload:null;}
  async function upsert(payload){ensure();var r=await client.from('renshu_snapshots').upsert({user_id:user.id,payload:payload,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(r.error)throw new Error('同步至 Supabase 失敗：'+readable(r.error));return true;}
  async function initialize(u){if(busy)throw new Error('同步作業進行中，請稍候。');busy=true;try{if(!client)setup();setUser(u);LT.setUserId(u.id);LT.migrateLegacy();LT.load();var local=LT.snapshot(),remote=await fetchRemote();var merged=remote?LT.mergeSnapshots(local,remote):local;LT.applySnapshot(merged);await upsert(merged);return merged;}finally{busy=false;}}
  async function syncCurrent(){ensure();if(busy)throw new Error('同步作業進行中，請稍候。');busy=true;try{var local=LT.snapshot(),remote=await fetchRemote();var merged=remote?LT.mergeSnapshots(local,remote):local;LT.applySnapshot(merged);await upsert(merged);return merged;}finally{busy=false;}}
  async function saveAndSync(){return syncCurrent();}
  function authClient(){if(!client)setup();return client;}
  g.Sync={setup:setup,setUser:setUser,getUser:getUser,authClient:authClient,initialize:initialize,syncCurrent:syncCurrent,saveAndSync:saveAndSync,isBusy:function(){return busy;}};
})(window);
