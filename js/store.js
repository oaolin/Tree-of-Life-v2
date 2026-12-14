/* 人生樹：帳號隔離的本機資料層。雲端讀寫由 sync.js 負責。 */
(function (g) {
  'use strict';
  var VERSION = 3, LEGACY = 'life-tree.v2', key = LEGACY, userId = null;
  var GROUPS = [{id:'family',label:'家人',color:'#2f7d5f'},{id:'friend',label:'朋友',color:'#3f7fb5'},{id:'work',label:'同事',color:'#8a6cb0'},{id:'school',label:'同學',color:'#c2703d'},{id:'other',label:'其他',color:'#7a8a83'}];
  var TYPES = ['見面','通話','訊息','聚餐','送禮','其他'], CLOSENESS_LABELS = ['點頭之交','偶爾聯絡','常聯絡','熟朋友','摯友至親'], listeners = [];
  function uid(p){return (p||'id')+'_'+Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-4);}
  function now(){return new Date().toISOString();}
  function todayISO(d){d=d||new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function parseISO(v){if(!v)return null;var a=String(v).split('-').map(Number);return a.length===3&&!a.some(isNaN)?new Date(a[0],a[1]-1,a[2]):null;}
  function daysSince(v){var d=parseISO(v);return d?Math.floor((parseISO(todayISO())-d)/86400000):Infinity;}
  function formatDate(v){var d=parseISO(v);return d?(d.getMonth()+1)+'月'+d.getDate()+'日':'—';}
  function relativeDays(n){if(!isFinite(n))return'尚未記錄';if(n<=0)return'今天';if(n===1)return'昨天';if(n<7)return n+' 天前';if(n<30)return Math.floor(n/7)+' 週前';if(n<365)return Math.floor(n/30)+' 個月前';return Math.floor(n/365)+' 年前';}
  function initials(v){var s=String(v||'').trim();return /^[A-Za-z]/.test(s)?s.slice(0,2).toUpperCase():(s.slice(0,1)||'?');}
  function groupOf(id){return GROUPS.find(function(x){return x.id===id;})||GROUPS[4];}
  function blank(){return{version:VERSION,people:[],interactions:[],settings:{quietDays:45,updatedAt:now()},tombstones:[]};}
  var state=blank();
  var personFields=['preferredName','photoDataUrl','hometown','occupation','biggestInterest','favoriteDayOff','favoriteFood','currentObsession','dreamDestination','currentGoal'];
  function normalize(raw){var out=blank();if(!raw||typeof raw!=='object')return out;
    out.people=(Array.isArray(raw.people)?raw.people:[]).filter(function(p){return p&&typeof p.name==='string'&&p.name.trim();}).map(function(p){var x={id:String(p.id||uid('p')),name:String(p.name).trim(),group:groupOf(p.group).id,closeness:Math.max(1,Math.min(5,parseInt(p.closeness,10)||3)),birthday:/^\d{4}-\d{2}-\d{2}$/.test(p.birthday||'')?p.birthday:'',tags:Array.isArray(p.tags)?p.tags.filter(Boolean).map(String):[],note:typeof p.note==='string'?p.note:'',createdAt:p.createdAt||now(),updatedAt:p.updatedAt||p.createdAt||now()};personFields.forEach(function(k){x[k]=typeof p[k]==='string'?p[k]:'';});return x;});
    var ids={};out.people.forEach(function(p){ids[p.id]=1;});
    out.interactions=(Array.isArray(raw.interactions)?raw.interactions:[]).filter(function(i){return i&&ids[i.personId]&&/^\d{4}-\d{2}-\d{2}$/.test(i.date||'');}).map(function(i){return{id:String(i.id||uid('i')),personId:String(i.personId),date:i.date,type:TYPES.indexOf(i.type)>=0?i.type:'其他',topic:String(i.topic||''),note:String(i.note||''),updatedAt:i.updatedAt||i.date||now()};});
    if(raw.settings&&raw.settings.quietDays)out.settings.quietDays=Math.max(7,Math.min(365,parseInt(raw.settings.quietDays,10)||45));
    out.settings.updatedAt=(raw.settings&&raw.settings.updatedAt)||now();
    out.tombstones=(Array.isArray(raw.tombstones)?raw.tombstones:[]).filter(function(t){return t&&t.id&&['person','interaction'].includes(t.kind);}).map(function(t){return{kind:t.kind,id:String(t.id),updatedAt:t.updatedAt||now()};});
    return out;
  }
  function notify(){listeners.slice().forEach(function(fn){try{fn(state);}catch(e){console.error(e);}});}
  function save(){state.version=VERSION;g.localStorage.setItem(key,JSON.stringify(state));notify();return state;}
  function setUserId(id){userId=id;key=LEGACY+':'+id;}
  function load(){try{var raw=g.localStorage.getItem(key);state=raw?normalize(JSON.parse(raw)):blank();}catch(e){throw new Error('讀取本機資料失敗：'+e.message);}return state;}
  function migrateLegacy(){var flag='life-tree.v2.legacyMigrated';if(g.localStorage.getItem(flag))return false;var raw=g.localStorage.getItem(LEGACY);if(raw&&!g.localStorage.getItem(key)){state=normalize(JSON.parse(raw));g.localStorage.setItem(key,JSON.stringify(state));}g.localStorage.setItem(flag,'1');return !!raw;}
  function getState(){return state;} function onChange(fn){listeners.push(fn);} function snapshot(){return JSON.parse(JSON.stringify(state));}
  function findPerson(id){return state.people.find(function(p){return p.id===id;})||null;} function findInteraction(id){return state.interactions.find(function(i){return i.id===id;})||null;}
  function addPerson(data){var p=normalize({people:[Object.assign({id:uid('p'),createdAt:now(),updatedAt:now()},data)]}).people[0];if(!p)throw new Error('姓名不可空白');state.people.push(p);save();return p;}
  function updatePerson(id,data){var p=findPerson(id);if(!p)return null;var patch={};['name','group','closeness','birthday','tags','note'].concat(personFields).forEach(function(k){if(data[k]!==undefined)patch[k]=data[k];});Object.assign(p,patch,{updatedAt:now()});state=normalize(state);save();return findPerson(id);}
  function removePerson(id){var p=findPerson(id);if(!p)return 0;var related=state.interactions.filter(function(i){return i.personId===id;});var stamp=now();state.people=state.people.filter(function(x){return x.id!==id;});state.interactions=state.interactions.filter(function(x){return x.personId!==id;});state.tombstones.push({kind:'person',id:id,updatedAt:stamp});related.forEach(function(i){state.tombstones.push({kind:'interaction',id:i.id,updatedAt:stamp});});save();return related.length;}
  function addInteraction(data){if(!findPerson(data.personId))throw new Error('找不到對應的人物');var i={id:uid('i'),personId:data.personId,date:/^\d{4}-\d{2}-\d{2}$/.test(data.date||'')?data.date:todayISO(),type:TYPES.includes(data.type)?data.type:'其他',topic:String(data.topic||''),note:String(data.note||'').slice(0,4000),updatedAt:now()};state.interactions.push(i);save();return i;}
  function updateInteraction(id,data){var i=findInteraction(id);if(!i)return null;if(data.personId&&findPerson(data.personId))i.personId=data.personId;if(/^\d{4}-\d{2}-\d{2}$/.test(data.date||''))i.date=data.date;if(TYPES.includes(data.type))i.type=data.type;if(data.topic!==undefined)i.topic=String(data.topic);if(data.note!==undefined)i.note=String(data.note).slice(0,4000);i.updatedAt=now();save();return i;}
  function removeInteraction(id){var i=findInteraction(id);if(!i)return;state.interactions=state.interactions.filter(function(x){return x.id!==id;});state.tombstones.push({kind:'interaction',id:id,updatedAt:now()});save();}
  function interactionsOf(id){return state.interactions.filter(function(i){return i.personId===id;}).sort(function(a,b){return a.date<b.date?1:a.date>b.date?-1:0;});}
  function lastInteraction(id){return interactionsOf(id)[0]||null;}function daysSinceContact(id){var i=lastInteraction(id);return i?daysSince(i.date):Infinity;}function isOverdue(id){return daysSinceContact(id)>state.settings.quietDays;}
  function nextBirthday(value){var d=parseISO(value);if(!d)return null;var nowd=new Date(),year=nowd.getFullYear(),next=new Date(year,d.getMonth(),d.getDate());if(daysSince(todayISO(next))>0)next=new Date(year+1,d.getMonth(),d.getDate());return{date:next,days:Math.round((next-parseISO(todayISO()))/86400000)};}
  function stats(){var m=todayISO().slice(0,7);return{people:state.people.length,month:state.interactions.filter(function(i){return i.date.slice(0,7)===m;}).length,overdue:state.people.filter(function(p){return isOverdue(p.id);}).length,soon:state.people.filter(function(p){var b=nextBirthday(p.birthday);return b&&b.days<=30;}).length};}
  function exportJSON(){return JSON.stringify(Object.assign({app:'life-tree',exportedAt:now()},snapshot()),null,2);}
  function mergeSnapshots(a,b){a=normalize(a);b=normalize(b);function newest(listA,listB){var m={};listA.concat(listB).forEach(function(x){var old=m[x.id];if(!old||Date.parse(x.updatedAt||0)>=Date.parse(old.updatedAt||0))m[x.id]=x;});return Object.keys(m).map(function(k){return m[k];});}
    var tomb=newest(a.tombstones,b.tombstones), tombMap={};tomb.forEach(function(t){var k=t.kind+':'+t.id;if(!tombMap[k]||Date.parse(t.updatedAt)>Date.parse(tombMap[k].updatedAt))tombMap[k]=t;});
    var people=newest(a.people,b.people).filter(function(p){var t=tombMap['person:'+p.id];return !t||Date.parse(p.updatedAt||0)>Date.parse(t.updatedAt||0);});
    var pids={};people.forEach(function(p){pids[p.id]=1;});var interactions=newest(a.interactions,b.interactions).filter(function(i){var t=tombMap['interaction:'+i.id];return pids[i.personId]&&(!t||Date.parse(i.updatedAt||0)>Date.parse(t.updatedAt||0));});
    var result=blank();result.people=people;result.interactions=interactions;result.tombstones=Object.keys(tombMap).map(function(k){return tombMap[k];});result.settings=Date.parse(a.settings.updatedAt||0)>Date.parse(b.settings.updatedAt||0)?a.settings:b.settings;return result;}
  function applySnapshot(s){state=normalize(s);save();return state;}
  function importJSON(text){var incoming=normalize(JSON.parse(text));var before={people:state.people.length,interactions:state.interactions.length};state=mergeSnapshots(state,incoming);save();return{people:Math.max(0,state.people.length-before.people),interactions:Math.max(0,state.interactions.length-before.interactions)};}
  function reset(){var old=state, stamp=now();state=blank();old.people.forEach(function(p){state.tombstones.push({kind:'person',id:p.id,updatedAt:stamp});});old.interactions.forEach(function(i){state.tombstones.push({kind:'interaction',id:i.id,updatedAt:stamp});});save();}
  function loadDemo(){var old=state,stamp=now();state=blank();state.tombstones=(old.tombstones||[]).slice();old.people.forEach(function(p){state.tombstones.push({kind:'person',id:p.id,updatedAt:stamp});});old.interactions.forEach(function(i){state.tombstones.push({kind:'interaction',id:i.id,updatedAt:stamp});});var seed=[{name:'林雅婷',group:'family',closeness:5,birthday:todayISO(),preferredName:'雅婷',hometown:'台中',favoriteFood:'桂花烏龍'},{name:'陳柏宇',group:'friend',closeness:5,tags:['大學','登山'],biggestInterest:'登山',dreamDestination:'雪山'},{name:'王思涵',group:'friend',closeness:4,tags:['大學','攝影'],occupation:'攝影工作室',currentObsession:'底片攝影'}];seed.forEach(function(p){p.id=uid('p');p.createdAt=stamp;p.updatedAt=stamp;state.people.push(p);});save();}
  function isEmpty(){return !state.people.length;}
  g.LT={VERSION:VERSION,GROUPS:GROUPS,TYPES:TYPES,CLOSENESS_LABELS:CLOSENESS_LABELS,personFields:personFields,setUserId:setUserId,migrateLegacy:migrateLegacy,load:load,save:save,onChange:onChange,getState:getState,snapshot:snapshot,applySnapshot:applySnapshot,mergeSnapshots:mergeSnapshots,addPerson:addPerson,updatePerson:updatePerson,removePerson:removePerson,findPerson:findPerson,addInteraction:addInteraction,updateInteraction:updateInteraction,removeInteraction:removeInteraction,findInteraction:findInteraction,interactionsOf:interactionsOf,lastInteraction:lastInteraction,daysSinceContact:daysSinceContact,isOverdue:isOverdue,nextBirthday:nextBirthday,stats:stats,exportJSON:exportJSON,importJSON:importJSON,reset:reset,loadDemo:loadDemo,isEmpty:isEmpty,groupOf:groupOf,initials:initials,todayISO:todayISO,daysSince:daysSince,formatDate:formatDate,relativeDays:relativeDays};
})(window);
