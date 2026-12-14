/* 明確的本機 regex 提示器；不會將聊天文字送到第三方。 */
(function(g){'use strict';
  var specs=[
    ['hometown','家鄉／哪裡人',/(?:家鄉|老家|來自|出生在)(?:是|在)?\s*([^，。！？；\n]{2,18})/],
    ['occupation','目前工作',/(?:目前|現在)(?:在|是|做)?\s*([^，。！？；\n]{2,28}?)(?:工作|上班|任職|，|。|；|$)/],
    ['favoriteDayOff','休假喜好',/(?:休假|放假)(?:時|最喜歡)?(?:會|喜歡|常)?\s*([^，。！？；\n]{2,24})/],
    ['favoriteFood','喜歡的食物',/(?:最喜歡吃|喜歡吃|愛吃)\s*([^，。！？；\n]{2,20})/],
    ['currentObsession','最近迷上的事',/(?:最近|最近在)(?:很)?(?:迷上|迷|熱衷於|沉迷)\s*([^，。！？；\n]{2,24})/],
    ['dreamDestination','最想去的地方',/(?:最想去|一直想去|夢想去)\s*([^，。！？；\n]{2,24})/],
    ['currentGoal','目前最想完成的事',/(?:目前|現在|最近)?(?:最想完成|最想達成|目標是)\s*([^，。！？；\n]{2,36})/],
    ['biggestInterest','最大興趣',/(?:最大興趣是|興趣是|平常喜歡|熱愛)\s*([^，。！？；\n]{2,24})/]
  ];
  function clean(v){return String(v||'').replace(/^[：:、\s]+|[\s，。！？；]+$/g,'').trim();}
  function analyze(text,person){var found=[];if(!String(text||'').trim())return found;specs.forEach(function(s){var re=new RegExp(s[2].source,s[2].flags);var m=re.exec(text);if(!m)return;var value=clean(m[1]);if(!value)return;var old=String(person[s[0]]||'');if(old.split(/[，、；;\n]/).map(function(x){return x.trim().toLowerCase();}).includes(value.toLowerCase()))return;found.push({field:s[0],label:s[1],oldValue:old,newValue:value});});return found;}
  g.ChatAnalysis={analyze:analyze};
})(window);
