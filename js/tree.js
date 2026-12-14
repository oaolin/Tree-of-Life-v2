/* 人生樹 v2 — 樹狀圖
   佈局：主幹向上長出各關係的分枝，葉子沿樹冠弧線排列；
   葉片大小＝親近度、顏色＝關係、虛線圈＝超過提醒天數未聯絡。
   姓名沿葉子的徑向方向往外擺，避免與葉片重疊。 */

(function (global) {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var W = 700;
  var H = 540;
  var CX = W / 2;
  var TRUNK_BOTTOM = 508;
  var TRUNK_TOP = 396;
  var CANOPY_RADIUS = 262;
  var JUNCTION_RADIUS = 104;
  var START_DEG = -166;
  var END_DEG = -14;

  function el(name, attrs) {
    var node = document.createElementNS(NS, name);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    return node;
  }

  function polar(radius, deg) {
    var rad = deg * Math.PI / 180;
    return { x: CX + Math.cos(rad) * radius, y: TRUNK_TOP + Math.sin(rad) * radius, rad: rad };
  }

  function leafRadius(closeness) {
    return 8 + closeness * 1.9;
  }

  function text(svg, content, attrs) {
    var node = el('text', attrs);
    node.textContent = content;
    svg.appendChild(node);
    return node;
  }

  function render(svg, options) {
    var people = options.people || [];
    var groups = options.groups || [];
    var onSelect = options.onSelect || function () {};
    var metrics = options.metrics || {};
    var compact = !!(global.matchMedia && global.matchMedia('(max-width: 640px)').matches);

    while (svg.firstChild) svg.removeChild(svg.firstChild);

    var title = el('title', { id: 'tree-title' });
    title.textContent = '人生樹狀圖';
    var desc = el('desc', { id: 'tree-desc' });
    desc.textContent = '每位人物是一片葉子，顏色代表關係類型，虛線代表久未聯絡。';
    svg.appendChild(title);
    svg.appendChild(desc);

    svg.appendChild(el('ellipse', {
      cx: CX, cy: TRUNK_BOTTOM + 16, rx: 172, ry: 13, fill: '#e6ebdf', opacity: '0.9'
    }));

    var trunkD = 'M' + CX + ' ' + TRUNK_BOTTOM +
      ' C' + (CX - 9) + ' ' + (TRUNK_BOTTOM - 44) + ' ' + (CX + 9) + ' ' + (TRUNK_BOTTOM - 78) +
      ' ' + CX + ' ' + TRUNK_TOP;
    svg.appendChild(el('path', { d: trunkD, stroke: '#8a6c50', 'stroke-width': '21', 'stroke-linecap': 'round', fill: 'none' }));
    svg.appendChild(el('path', { d: trunkD, stroke: '#a3836a', 'stroke-width': '6', 'stroke-linecap': 'round', fill: 'none', opacity: '0.55' }));

    if (!people.length) {
      text(svg, '這棵樹還沒有葉子', {
        x: CX, y: TRUNK_TOP - 70, 'text-anchor': 'middle', fill: '#8c9a90', 'font-size': '16', 'font-family': 'inherit'
      });
      text(svg, '按「新增人物」種下第一位，或在設定中載入範例資料', {
        x: CX, y: TRUNK_TOP - 44, 'text-anchor': 'middle', fill: '#a3afa7', 'font-size': '13', 'font-family': 'inherit'
      });
      svg.appendChild(el('path', {
        d: 'M' + CX + ' ' + TRUNK_TOP + ' C' + (CX - 20) + ' ' + (TRUNK_TOP - 40) + ' ' + (CX - 40) + ' ' + (TRUNK_TOP - 70) + ' ' + (CX - 52) + ' ' + (TRUNK_TOP - 96),
        stroke: '#b3a58f', 'stroke-width': '7', 'stroke-linecap': 'round', fill: 'none', opacity: '0.5'
      }));
      svg.appendChild(el('path', {
        d: 'M' + CX + ' ' + TRUNK_TOP + ' C' + (CX + 22) + ' ' + (TRUNK_TOP - 44) + ' ' + (CX + 44) + ' ' + (TRUNK_TOP - 74) + ' ' + (CX + 58) + ' ' + (TRUNK_TOP - 104),
        stroke: '#b3a58f', 'stroke-width': '7', 'stroke-linecap': 'round', fill: 'none', opacity: '0.5'
      }));
      return;
    }

    /* 依關係分組，並依人數分配樹冠上的角度 */
    var ordered = [];
    groups.forEach(function (group) {
      var members = people.filter(function (p) { return p.group === group.id; })
        .sort(function (a, b) {
          if (b.closeness !== a.closeness) return b.closeness - a.closeness;
          return String(a.name).localeCompare(String(b.name), 'zh-Hant');
        });
      if (members.length) ordered.push({ group: group, members: members, angles: [] });
    });

    var total = people.length;
    var cursor = 0;
    ordered.forEach(function (entry) {
      entry.members.forEach(function () {
        entry.angles.push(total === 1 ? -90 : START_DEG + (END_DEG - START_DEG) * (cursor + 0.5) / total);
        cursor++;
      });
      var sum = entry.angles.reduce(function (a, b) { return a + b; }, 0);
      entry.mid = sum / entry.angles.length;
    });

    /* 主幹上方的「我」 */
    svg.appendChild(el('circle', { cx: CX, cy: TRUNK_TOP, r: 11, fill: '#5f4a37' }));

    ordered.forEach(function (entry) {
      var group = entry.group;
      var junction = polar(JUNCTION_RADIUS, entry.mid);
      var rad = entry.mid * Math.PI / 180;

      /* 主枝：由樹幹彎向各組的交會點 */
      var ctrl = polar(JUNCTION_RADIUS * 0.55, entry.mid + 6);
      svg.appendChild(el('path', {
        d: 'M' + CX + ' ' + TRUNK_TOP + ' Q' + ctrl.x + ' ' + ctrl.y + ' ' + junction.x + ' ' + junction.y,
        stroke: '#8a6c50', 'stroke-width': String(Math.max(5, 10 - entry.members.length * 0.5)),
        'stroke-linecap': 'round', fill: 'none'
      }));


      entry.members.forEach(function (person, k) {
        var angle = entry.angles[k];
        var leafPos = polar(CANOPY_RADIUS + (k % 2 ? 9 : -5), angle);
        var r = leafRadius(person.closeness) * (compact ? 1.3 : 1);
        var overdue = metrics.isOverdue ? metrics.isOverdue(person.id) : false;
        var last = metrics.lastInteraction ? metrics.lastInteraction(person.id) : null;
        var when = metrics.daysSinceContact ? metrics.daysSinceContact(person.id) : Infinity;

        /* 細枝：交會點彎向葉子 */
        var midRadius = (JUNCTION_RADIUS + CANOPY_RADIUS) / 2;
        var bend = polar(midRadius, angle + (angle < entry.mid ? -2.5 : 2.5));
        svg.appendChild(el('path', {
          d: 'M' + junction.x + ' ' + junction.y + ' Q' + bend.x + ' ' + bend.y + ' ' + leafPos.x + ' ' + leafPos.y,
          stroke: group.color, 'stroke-width': '2', 'stroke-linecap': 'round', fill: 'none', opacity: '0.5'
        }));

        var g = el('g', {
          class: 'leaf-group',
          tabindex: '0',
          role: 'button',
          'aria-label': person.name + '，' + group.label + '，' +
            (global.LT ? global.LT.CLOSENESS_LABELS[person.closeness - 1] : '') + '，' +
            (global.LT ? global.LT.relativeDays(when) : '') + '聯絡'
        });
        g.setAttribute('data-person', person.id);

        var tip = el('title');
        tip.textContent = person.name + '｜' + group.label + '｜' +
          (last ? (global.LT.formatDate(last.date) + ' ' + last.type) : '尚未記錄互動');
        g.appendChild(tip);

        g.appendChild(el('circle', {
          cx: leafPos.x, cy: leafPos.y, r: r,
          fill: group.color, stroke: overdue ? '#c07a2c' : '#ffffff',
          'stroke-width': '2.5',
          'stroke-dasharray': overdue ? '4 3' : null,
          class: 'leaf', opacity: overdue ? '0.75' : '1'
        }));

        if (person.closeness >= 4) {
          g.appendChild(el('circle', {
            cx: leafPos.x - r * 0.3, cy: leafPos.y - r * 0.32, r: Math.max(1.6, r * 0.17),
            fill: '#ffffff', opacity: '0.6', 'pointer-events': 'none'
          }));
        }

        /* 姓名：沿徑向往外，並依左右半邊調整對齊 */
        var cos = Math.cos(leafPos.rad);
        var anchor = cos > 0.28 ? 'start' : (cos < -0.28 ? 'end' : 'middle');
        var label = el('text', {
          x: leafPos.x + cos * (r + 12),
          y: leafPos.y + Math.sin(leafPos.rad) * (r + 12) + 4,
          'text-anchor': anchor,
          class: 'leaf-label',
          'font-size': compact ? '16' : '11.5'
        });
        label.textContent = person.name;
        g.appendChild(label);

        g.addEventListener('click', function () { onSelect(person.id); });
        g.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onSelect(person.id); }
        });

        svg.appendChild(g);
      });
    });

    /* 樹根中央的「我」 */
    svg.appendChild(el('circle', { cx: CX, cy: TRUNK_BOTTOM - 14, r: 13, fill: '#5f4a37' }));
    text(svg, '我', {
      x: CX, y: TRUNK_BOTTOM - 9.5, 'text-anchor': 'middle',
      fill: '#f6f1e8', 'font-size': '13', 'font-weight': '700', 'font-family': 'inherit'
    });
  }

  global.LifeTree = { render: render };
})(window);
