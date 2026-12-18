/* Supabase 單列快照同步；失敗時保留本機快照並等待重試。 */
(function(g){
  'use strict';
  var client=null,user=null,busy=false,pending=false,lastError='',listeners=[],retryTimer=null;
  function setup(){var cfg=g.RENSHU_CONFIG||{};if(!g.supabase||!cfg.supabaseUrl||!cfg.supabasePublishableKey)throw new Error('缺少 Supabase 前端設定。請檢查 config.js 是否已部署。');client=g.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});return client;}
  function setUser(u){user=u;}
  function getUser(){return user;}
  function status(){return{busy:busy,pending:pending,error:lastError,user:user};}
  function emit(){var s=status();listeners.slice().forEach(function(fn){try{fn(s);}catch(e){console.error(e);}});}
  function onStatus(fn){if(typeof fn==='function')listeners.push(fn);return function(){listeners=listeners.filter(function(x){return x!==fn;});};}
  function ensure(){if(!client)setup();if(!user||!user.id)throw new Error('登入狀態已失效，請重新登入。');}
  function readable(e){return e&&e.message?e.message:String(e||'未知錯誤');}
  async function fetchRemote(){ensure();var r=await client.from('renshu_snapshots').select('user_id,payload,updated_at').eq('user_id',user.id).maybeSingle();if(r.error)throw new Error('讀取雲端資料失敗：'+readable(r.error));return r.data&&r.data.payload?r.data.payload:null;}
  async function upsert(payload){ensure();var r=await client.from('renshu_snapshots').upsert({user_id:user.id,payload:payload,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(r.error)throw new Error('同步至 Supabase 失敗：'+readable(r.error));return true;}
  function queueRetry(){if(retryTimer||!pending||!user)return;retryTimer=setTimeout(function(){retryTimer=null;if(pending&&navigator.onLine)syncCurrent().catch(function(){});},15000);}
  function failed(err){pending=true;lastError=readable(err);emit();queueRetry();}
  async function initialize(u){if(busy)throw new Error('同步作業進行中，請稍候。');busy=true;emit();try{if(!client)setup();setUser(u);LT.setUserId(u.id);LT.migrateLegacy();LT.load();var local=LT.snapshot(),remote=await fetchRemote(),merged=remote?LT.mergeSnapshots(local,remote):local;LT.applySnapshot(merged);await upsert(merged);pending=false;lastError='';emit();return merged;}catch(e){failed(e);throw e;}finally{busy=false;emit();}}
  async function syncCurrent(){ensure();if(busy)throw new Error('同步作業進行中，請稍候。');busy=true;emit();try{var local=LT.snapshot(),remote=await fetchRemote(),merged=remote?LT.mergeSnapshots(local,remote):local;LT.applySnapshot(merged);await upsert(merged);pending=false;lastError='';emit();return merged;}catch(e){failed(e);throw e;}finally{busy=false;emit();}}
  function saveAndSync(){return syncCurrent();}
  function authClient(){if(!client)setup();return client;}
  window.addEventListener('online',function(){if(pending){if(retryTimer){clearTimeout(retryTimer);retryTimer=null;}syncCurrent().catch(function(){});}});
  g.Sync={setup:setup,setUser:setUser,getUser:getUser,authClient:authClient,initialize:initialize,syncCurrent:syncCurrent,saveAndSync:saveAndSync,isBusy:function(){return busy;},getStatus:status,onStatus:onStatus};
})(window);
