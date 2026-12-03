// 84_compare.js —— v33 多指标同屏叠加对比沙盘（Multi-Asset Compare Studio）
// 纯前端基于现有 DDATA 实时计算：支持「期初=100 归一化指数」与「双轴原值对比」、同步十字准星、区间对照表与 3 套高管一键预设。
// 零外部依赖、零后端改动、完全兼容离线单文件版与全部回归测试契约。
(function () {
  var dash = document.getElementById('dns-dash');
  if (!dash) return;

  var MAX_SERIES = 5;
  var selectedPids = [];
  var compareMode = 'indexed'; // 'indexed' | 'raw'
  var compareMonths = 12;      // 3 | 6 | 12 | 36 | 0(all)
  var dialogEl = null;
  var dockEl = null;
  var catalog = [];

  var PRESETS = {
    cost: { label: '和宏成本传导', pids: ['P26', 'P21', 'P36', 'P37'] },
    metals: { label: '内外铜价与黄金', pids: ['P26', 'P27', 'P30', 'P22'] },
    peers: { label: '上市竞对五强营收', pids: ['P205', 'P201', 'P204', 'P203', 'P202'] }
  };

  function palette() {
    var dark = dash.getAttribute('data-theme') === 'dark';
    return dark
      ? ['#E8545C', '#F4F5F7', '#32C98A', '#60A5FA', '#F59E0B']
      : ['#A31D24', '#141517', '#0E7A56', '#2563EB', '#C26D13'];
  }

  function S() { return window.DNSStudio; }

  function buildCatalog() {
    if (typeof DDATA === 'undefined') return [];
    var byPid = Object.create(null);
    // 先从页面真实卡片读取更直观的中文名（无 .card-top .t 的横条卡回退溯源词条全名）
    dash.querySelectorAll('.card[data-mid][data-k]').forEach(function (card) {
      var pid = 'P' + card.getAttribute('data-k').split(/\s+/)[0];
      if (byPid[pid]) return;
      var t = card.querySelector('.card-top .t');
      if (!t || !t.textContent.trim()) return;
      var panel = card.closest('[data-copanel]');
      var co = panel ? panel.getAttribute('data-copanel') : '';
      byPid[pid] = (co ? co + ' · ' : '') + t.textContent.trim();
    });
    var items = [];
    Object.keys(DDATA).forEach(function (pid) {
      if (!/^P\d+$/.test(pid)) return;
      var rows = S().validRows(pid, 1);
      if (rows.length < 2) return;
      var prov = S().provOf(pid);
      var title = byPid[pid] || (prov && prov.title) || pid;
      items.push({
        pid: pid,
        title: title,
        unit: S().unitOf(pid),
        count: rows.length,
        lastDate: rows[rows.length - 1][0]
      });
    });
    items.sort(function (a, b) {
      return Number(a.pid.slice(1)) - Number(b.pid.slice(1));
    });
    return items;
  }

  function titleOf(pid) {
    for (var i = 0; i < catalog.length; i++) {
      if (catalog[i].pid === pid) return catalog[i].title;
    }
    var p = S().provOf(pid);
    return (p && p.title) || pid;
  }

  function filterByMonths(rows, months) {
    if (!months || rows.length <= 2) return rows;
    var endDate = rows[rows.length - 1][0];
    var parts = endDate.split('-').map(Number);
    if (parts.length < 2 || !parts[0]) return rows;
    var d = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
    d.setMonth(d.getMonth() - months);
    var cutoff = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    var sub = rows.filter(function (r) { return r[0] >= cutoff; });
    return sub.length >= 2 ? sub : rows;
  }

  function syncCardButtons() {
    dash.querySelectorAll('[data-compare-pid]').forEach(function (btn) {
      var pid = btn.getAttribute('data-compare-pid');
      var on = selectedPids.indexOf(pid) >= 0;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.textContent = on ? '已选对比' : '+ 对比';
    });
    dash.querySelectorAll('[data-compare-count]').forEach(function (badge) {
      badge.textContent = String(selectedPids.length);
      badge.hidden = selectedPids.length === 0;
    });
    renderDock();
  }

  function togglePid(pid) {
    var idx = selectedPids.indexOf(pid);
    if (idx >= 0) {
      selectedPids.splice(idx, 1);
      syncCardButtons();
      S().notify('已从对比移除：' + titleOf(pid));
      return;
    }
    if (selectedPids.length >= MAX_SERIES) {
      S().notify('最多同时叠加 ' + MAX_SERIES + ' 项指标，请先移除一项');
      return;
    }
    selectedPids.push(pid);
    syncCardButtons();
    S().notify('已加入同屏对比：' + titleOf(pid));
  }

  function renderDock() {
    if (!dockEl) return;
    if (!selectedPids.length) {
      dockEl.hidden = true;
      return;
    }
    dockEl.hidden = false;
    var cols = palette();
    dockEl.innerHTML =
      '<div class="cmp-dock-chips">'
      + '<span class="cmp-dock-lbl">已选对比 (' + selectedPids.length + '/' + MAX_SERIES + ')</span>'
      + selectedPids.map(function (pid, i) {
          return '<span class="cmp-chip"><i style="background:' + cols[i % cols.length] + '"></i>'
            + S().esc(titleOf(pid))
            + '<button type="button" data-dock-rm="' + S().esc(pid) + '" aria-label="移除' + S().esc(titleOf(pid)) + '">×</button></span>';
        }).join('')
      + '</div>'
      + '<div class="cmp-dock-actions">'
      + '<button type="button" class="studio-pill-btn accent" data-dock-open="1">打开同屏叠加 ↗</button>'
      + '<button type="button" class="studio-pill-btn" data-dock-clear="1">清空</button>'
      + '</div>';
    dockEl.querySelectorAll('[data-dock-rm]').forEach(function (b) {
      b.addEventListener('click', function () { togglePid(b.getAttribute('data-dock-rm')); });
    });
    var openB = dockEl.querySelector('[data-dock-open]');
    if (openB) openB.addEventListener('click', openCompare);
    var clrB = dockEl.querySelector('[data-dock-clear]');
    if (clrB) clrB.addEventListener('click', function () { selectedPids = []; syncCardButtons(); });
  }

  function parseDateMs(ds) {
    var parts = String(ds || '').split('-').map(Number);
    return Date.UTC(parts[0] || 2020, (parts[1] || 1) - 1, parts[2] || 1);
  }

  function drawCompareCanvas(container, seriesList) {
    var dark = dash.getAttribute('data-theme') === 'dark';
    var cols = palette();
    var W = Math.max(320, container.clientWidth || 760);
    var H = W < 560 ? 270 : 340;
    var pl = 56, pr = (compareMode === 'raw' && seriesList.length === 2) ? 62 : 76, pt = 22, pb = 30;
    var gridCol = dark ? 'rgba(255,255,255,.075)' : '#EAE6DD';
    var baseCol = dark ? 'rgba(255,255,255,.24)' : '#C4BFB3';
    var mutedCol = dark ? '#8C92A0' : '#6C6A62';
    var surfCol = dark ? '#131418' : '#FFFFFF';

    var minT = Infinity, maxT = -Infinity;
    seriesList.forEach(function (s) {
      s.pts.forEach(function (ptItem) {
        if (ptItem.t < minT) minT = ptItem.t;
        if (ptItem.t > maxT) maxT = ptItem.t;
      });
    });
    if (!Number.isFinite(minT) || maxT <= minT) maxT = minT + 86400000;
    function X(t) { return pl + (t - minT) / (maxT - minT) * (W - pl - pr); }

    var dualRaw = compareMode === 'raw' && seriesList.length === 2;
    var yMin = Infinity, yMax = -Infinity;
    var yMinR = Infinity, yMaxR = -Infinity;
    seriesList.forEach(function (s, idx) {
      s.pts.forEach(function (p) {
        var v = compareMode === 'indexed' ? p.idx : p.raw;
        if (dualRaw && idx === 1) {
          if (v < yMinR) yMinR = v;
          if (v > yMaxR) yMaxR = v;
        } else {
          if (v < yMin) yMin = v;
          if (v > yMax) yMax = v;
        }
      });
    });
    var rgL = (yMax - yMin) || Math.abs(yMax) * 0.05 || 1;
    var loL = yMin - rgL * 0.14, hiL = yMax + rgL * 0.14;
    function YL(v) { return pt + (1 - (v - loL) / (hiL - loL)) * (H - pt - pb); }
    var loR = 0, hiR = 1;
    if (dualRaw) {
      var rgR = (yMaxR - yMinR) || Math.abs(yMaxR) * 0.05 || 1;
      loR = yMinR - rgR * 0.14; hiR = yMaxR + rgR * 0.14;
    }
    function YR(v) { return pt + (1 - (v - loR) / (hiR - loR)) * (H - pt - pb); }

    var svg = '<svg class="cmp-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">';
    // 网格线（4 档）
    for (var g = 0; g <= 4; g++) {
      var vL = loL + (hiL - loL) * g / 4;
      var yy = YL(vL);
      svg += '<line x1="' + pl + '" y1="' + yy.toFixed(1) + '" x2="' + (W - pr) + '" y2="' + yy.toFixed(1) + '" stroke="' + gridCol + '" stroke-width="1"/>';
      svg += '<text x="' + (pl - 8) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end" fill="' + mutedCol + '" font-size="11.5">' + (compareMode === 'indexed' ? vL.toFixed(0) : fmtT(vL)) + '</text>';
      if (dualRaw) {
        var vR = loR + (hiR - loR) * g / 4;
        svg += '<text x="' + (W - pr + 8) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="start" fill="' + cols[1] + '" font-size="11.5">' + fmtT(vR) + '</text>';
      }
    }
    // 归一化模式下的 100 基准虚线
    if (compareMode === 'indexed' && loL < 100 && hiL > 100) {
      var y100 = YL(100);
      svg += '<line x1="' + pl + '" y1="' + y100.toFixed(1) + '" x2="' + (W - pr) + '" y2="' + y100.toFixed(1) + '" stroke="' + baseCol + '" stroke-dasharray="4 4" stroke-width="1.2"/>';
      svg += '<text x="' + (W - pr - 6) + '" y="' + (y100 - 5).toFixed(1) + '" text-anchor="end" fill="' + mutedCol + '" font-size="11">基期 100</text>';
    }

    // 曲线绘制与右轴标签按真实纵坐标排序防交错
    var endTags = [];
    seriesList.forEach(function (s, idx) {
      var col = cols[idx % cols.length];
      var yFn = (dualRaw && idx === 1) ? YR : YL;
      var poly = s.pts.map(function (p) {
        return X(p.t).toFixed(1) + ',' + yFn(compareMode === 'indexed' ? p.idx : p.raw).toFixed(1);
      }).join(' ');
      svg += '<polyline fill="none" stroke="' + col + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="' + poly + '"/>';
      var lastP = s.pts[s.pts.length - 1];
      var lx = X(lastP.t), ly = yFn(compareMode === 'indexed' ? lastP.idx : lastP.raw);
      svg += '<circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="3.4" fill="' + surfCol + '" stroke="' + col + '" stroke-width="2"/>';
      if (!dualRaw) {
        var endTxt = compareMode === 'indexed'
          ? ((s.chgPct >= 0 ? '+' : '') + s.chgPct.toFixed(1) + '%')
          : S().fmtVal(s.pid, lastP.raw);
        endTags.push({ ly: ly, col: col, txt: endTxt });
      }
    });
    endTags.sort(function (a, b) { return a.ly - b.ly; });
    var prevTagY = -999;
    endTags.forEach(function (tag) {
      var tagY = Math.max(pt + 10, Math.min(H - pb - 8, tag.ly));
      if (tagY - prevTagY < 19) tagY = Math.min(H - pb - 8, prevTagY + 19);
      prevTagY = tagY;
      svg += '<rect x="' + (W - pr + 6).toFixed(1) + '" y="' + (tagY - 9).toFixed(1) + '" width="' + (pr - 10) + '" height="18" rx="4" fill="' + tag.col + '"/>';
      svg += '<text x="' + (W - pr + 6 + (pr - 10) / 2).toFixed(1) + '" y="' + (tagY + 4).toFixed(1) + '" text-anchor="middle" fill="' + (dark && tag.col === '#F4F5F7' ? '#08090B' : '#FFFFFF') + '" font-size="11.5" font-weight="600">' + S().esc(tag.txt) + '</text>';
    });

    // 时间轴首/中/尾标注
    [minT, (minT + maxT) / 2, maxT].forEach(function (ts, ti) {
      var dd = new Date(ts);
      var lbl = dd.getUTCFullYear() + '-' + ('0' + (dd.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + dd.getUTCDate()).slice(-2);
      var anc = ti === 0 ? 'start' : (ti === 2 ? 'end' : 'middle');
      svg += '<text x="' + X(ts).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + anc + '" fill="' + mutedCol + '" font-size="11.5">' + lbl + '</text>';
    });

    svg += '<line class="cmp-guide" x1="0" y1="' + pt + '" x2="0" y2="' + (H - pb) + '" stroke="' + baseCol + '" stroke-dasharray="3 3" style="display:none"/>';
    svg += '<rect class="cmp-hit" x="' + pl + '" y="' + pt + '" width="' + Math.max(1, W - pl - pr) + '" height="' + Math.max(1, H - pt - pb) + '" fill="transparent" style="cursor:crosshair"/>';
    svg += '</svg><div class="cmp-tip" hidden></div>';
    container.innerHTML = svg;

    var guide = container.querySelector('.cmp-guide');
    var hit = container.querySelector('.cmp-hit');
    var tip = container.querySelector('.cmp-tip');

    function nearestPoint(pts, targetT) {
      var best = pts[0], bestDist = Math.abs(pts[0].t - targetT);
      for (var i = 1; i < pts.length; i++) {
        var d = Math.abs(pts[i].t - targetT);
        if (d < bestDist) { bestDist = d; best = pts[i]; }
      }
      return best;
    }

    hit.addEventListener('pointermove', function (e) {
      var rect = container.getBoundingClientRect();
      if (!rect.width) return;
      var rx = (e.clientX - rect.left) / rect.width * W;
      var ratio = Math.max(0, Math.min(1, (rx - pl) / (W - pl - pr)));
      var targetT = minT + ratio * (maxT - minT);
      var gx = X(targetT);
      guide.setAttribute('x1', gx); guide.setAttribute('x2', gx); guide.style.display = 'block';

      var rowsHtml = seriesList.map(function (s, idx) {
        var p = nearestPoint(s.pts, targetT);
        var col = cols[idx % cols.length];
        var pctDiff = p.idx - 100;
        return '<div class="cmp-tip-row"><i style="background:' + col + '"></i>'
          + '<span class="cmp-tip-name">' + S().esc(s.title) + '</span>'
          + '<span class="cmp-tip-val"><b>' + S().esc(S().fmtVal(s.pid, p.raw)) + '</b> ' + S().esc(s.unit) + '</span>'
          + '<span class="cmp-tip-idx ' + (pctDiff >= 0 ? 'up' : 'down') + '">' + (pctDiff >= 0 ? '+' : '') + pctDiff.toFixed(1) + '%</span>'
          + '<span class="cmp-tip-dt">' + S().esc(p.date) + '</span></div>';
      }).join('');
      tip.innerHTML = rowsHtml;
      tip.hidden = false;
      var tx = gx + 14;
      if (tx + tip.offsetWidth > W - 8) tx = gx - tip.offsetWidth - 14;
      tip.style.left = Math.max(8, tx) + 'px';
      tip.style.top = '18px';
    });
    hit.addEventListener('pointerleave', function () { guide.style.display = 'none'; tip.hidden = true; });
  }

  function renderStudioBody() {
    if (!dialogEl) return;
    if (!selectedPids.length) {
      selectedPids = PRESETS.cost.pids.filter(function (p) { return S().validRows(p, 1).length >= 2; });
      if (!selectedPids.length && catalog.length) selectedPids = catalog.slice(0, 2).map(function (c) { return c.pid; });
      syncCardButtons();
    }
    var cols = palette();
    var seriesList = selectedPids.map(function (pid) {
      var rawRows = filterByMonths(S().validRows(pid, 1), compareMonths);
      if (rawRows.length < 2) return null;
      var base = rawRows[0][1];
      var denom = Math.abs(base) > 1e-9 ? Math.abs(base) : 1;
      var pts = rawRows.map(function (r) {
        var v = r[1];
        var idxVal = base !== 0 ? (100 + (v - base) / denom * 100) : 100;
        return { date: r[0], t: parseDateMs(r[0]), raw: v, idx: idxVal };
      });
      var vals = rawRows.map(function (r) { return r[1]; });
      var firstV = vals[0], lastV = vals[vals.length - 1];
      var chgPct = base !== 0 ? ((lastV - firstV) / Math.abs(firstV) * 100) : 0;
      return {
        pid: pid, title: titleOf(pid), unit: S().unitOf(pid), pts: pts,
        firstDate: rawRows[0][0], lastDate: rawRows[rawRows.length - 1][0],
        firstV: firstV, lastV: lastV, minV: Math.min.apply(null, vals), maxV: Math.max.apply(null, vals),
        chgPct: chgPct, n: rawRows.length
      };
    }).filter(Boolean);

    var presetBtns = Object.keys(PRESETS).map(function (k) {
      var pr = PRESETS[k];
      var valid = pr.pids.filter(function (p) { return S().validRows(p, 1).length >= 2; });
      if (valid.length < 2) return '';
      return '<button type="button" class="studio-pill-btn" data-cmp-preset="' + k + '">' + S().esc(pr.label) + '</button>';
    }).join('');

    var optionsHtml = '<option value="">+ 添加指标到画布…</option>' + catalog.map(function (c) {
      var disabled = selectedPids.indexOf(c.pid) >= 0 ? ' disabled' : '';
      return '<option value="' + S().esc(c.pid) + '"' + disabled + '>' + S().esc(c.pid + ' · ' + c.title + (c.unit ? '（' + c.unit + '）' : '')) + '</option>';
    }).join('');

    var legendHtml = seriesList.map(function (s, idx) {
      var col = cols[idx % cols.length];
      return '<span class="cmp-leg-chip"><i style="background:' + col + '"></i>'
        + '<b>' + S().esc(s.title) + '</b>'
        + '<span class="' + (s.chgPct >= 0 ? 'up' : 'down') + '">' + (s.chgPct >= 0 ? '+' : '') + s.chgPct.toFixed(1) + '%</span>'
        + '<button type="button" data-cmp-rm="' + S().esc(s.pid) + '" aria-label="移除">×</button></span>';
    }).join('');

    var tableRows = seriesList.map(function (s, idx) {
      var col = cols[idx % cols.length];
      return '<tr><td><i class="cmp-dot" style="background:' + col + '"></i><b>' + S().esc(s.title) + '</b> <small>' + S().esc(s.pid) + '</small></td>'
        + '<td>' + S().esc(s.firstDate) + ' → ' + S().esc(s.lastDate) + '</td>'
        + '<td>' + S().esc(S().fmtVal(s.pid, s.firstV)) + '</td>'
        + '<td><b>' + S().esc(S().fmtVal(s.pid, s.lastV)) + '</b> <small>' + S().esc(s.unit) + '</small></td>'
        + '<td><span class="dpill ' + (s.chgPct >= 0 ? 'up' : 'down') + '">' + (s.chgPct >= 0 ? '▲ +' : '▼ ') + s.chgPct.toFixed(2) + '%</span></td>'
        + '<td>' + S().esc(S().fmtVal(s.pid, s.minV)) + ' ~ ' + S().esc(S().fmtVal(s.pid, s.maxV)) + '</td></tr>';
    }).join('');

    dialogEl.innerHTML =
      '<div class="studio-dlg-head">'
      + '<div><span class="br-kicker">MULTI-ASSET COMPARE STUDIO</span><h2>多指标同屏叠加对比沙盘</h2></div>'
      + '<button type="button" class="studio-dlg-close" data-cmp-close="1" aria-label="关闭对比沙盘">关闭 ✕</button>'
      + '</div>'
      + '<div class="cmp-controls">'
      + '<div class="cmp-presets"><span class="cmp-ctrl-lbl">高管预设</span>' + presetBtns + '</div>'
      + '<div class="cmp-right-ctrl">'
      + '<select class="cmp-select" aria-label="添加指标">' + optionsHtml + '</select>'
      + '<div class="cmp-seg" role="group" aria-label="坐标模式">'
      + '<button type="button" class="' + (compareMode === 'indexed' ? 'on' : '') + '" data-cmp-mode="indexed">归一化 (100)</button>'
      + '<button type="button" class="' + (compareMode === 'raw' ? 'on' : '') + '" data-cmp-mode="raw">' + (seriesList.length === 2 ? '双轴原值' : '原值刻度') + '</button>'
      + '</div>'
      + '<div class="cmp-seg" role="group" aria-label="时间周期">'
      + [[3, '3月'], [6, '6月'], [12, '1年'], [36, '3年'], [0, '全部']].map(function (p) {
          return '<button type="button" class="' + (compareMonths === p[0] ? 'on' : '') + '" data-cmp-m="' + p[0] + '">' + p[1] + '</button>';
        }).join('')
      + '</div></div></div>'
      + '<div class="cmp-legend">' + legendHtml + '</div>'
      + '<div class="cmp-canvas"></div>'
      + '<div class="cmp-table-wrap"><table class="cmp-table"><thead><tr><th>指标</th><th>观测窗口</th><th>期初值</th><th>期末值</th><th>区间变化</th><th>最低 ~ 最高</th></tr></thead><tbody>'
      + (tableRows || '<tr><td colspan="6">请从上方预设或下拉框选择至少 1 项时间序列</td></tr>')
      + '</tbody></table></div>';

    var canvas = dialogEl.querySelector('.cmp-canvas');
    if (seriesList.length) drawCompareCanvas(canvas, seriesList);
    else canvas.innerHTML = '<div class="cmp-empty">请选择至少 1 项时间序列开始同屏对比</div>';

    dialogEl.querySelector('[data-cmp-close]').addEventListener('click', function () { dialogEl.close(); });
    dialogEl.querySelectorAll('[data-cmp-preset]').forEach(function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-cmp-preset');
        selectedPids = PRESETS[key].pids.filter(function (p) { return S().validRows(p, 1).length >= 2; }).slice(0, MAX_SERIES);
        syncCardButtons();
        renderStudioBody();
      });
    });
    var sel = dialogEl.querySelector('.cmp-select');
    if (sel) sel.addEventListener('change', function () {
      if (sel.value) { togglePid(sel.value); renderStudioBody(); }
    });
    dialogEl.querySelectorAll('[data-cmp-rm]').forEach(function (b) {
      b.addEventListener('click', function () {
        selectedPids = selectedPids.filter(function (x) { return x !== b.getAttribute('data-cmp-rm'); });
        syncCardButtons();
        renderStudioBody();
      });
    });
    dialogEl.querySelectorAll('[data-cmp-mode]').forEach(function (b) {
      b.addEventListener('click', function () { compareMode = b.getAttribute('data-cmp-mode'); renderStudioBody(); });
    });
    dialogEl.querySelectorAll('[data-cmp-m]').forEach(function (b) {
      b.addEventListener('click', function () { compareMonths = Number(b.getAttribute('data-cmp-m')); renderStudioBody(); });
    });
  }

  function openCompare() {
    if (!dialogEl) return;
    if (!dialogEl.open) dialogEl.showModal();
    renderStudioBody();
  }
  function openComparePreset(key) {
    var pr = PRESETS[key];
    if (pr) {
      selectedPids = pr.pids.filter(function (p) { return S().validRows(p, 1).length >= 2; }).slice(0, MAX_SERIES);
      syncCardButtons();
    }
    openCompare();
  }

  function initCompare() {
    if (dash.dataset.studioCompareReady) return;
    dash.dataset.studioCompareReady = 'true';
    catalog = buildCatalog();

    // 1. 给每张含有效时间序列的 KPI/图表卡片右上角注入轻克制的「+ 对比」按钮（排除榜单/外链资讯卡）
    dash.querySelectorAll('.card[data-mid][data-k]').forEach(function (card) {
      if (card.getAttribute('data-article-navigation') === 'external') return;
      if (card.getAttribute('data-card-kind') === 'list' || card.querySelector('[data-toplist]')) return;
      var top = card.querySelector('.card-top');
      if (!top) return;
      var pid = 'P' + card.getAttribute('data-k').split(/\s+/)[0];
      if (!pid || S().validRows(pid, 1).length < 2) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'studio-card-btn compare-btn';
      btn.setAttribute('data-compare-pid', pid);
      btn.setAttribute('aria-pressed', 'false');
      btn.title = '加入多指标同屏叠加对比';
      btn.textContent = '+ 对比';
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        togglePid(pid);
      });
      top.appendChild(btn);
    });

    // 2. 底部浮选对比条与对比沙盘 Modal
    dockEl = document.createElement('div');
    dockEl.className = 'cmp-dock';
    dockEl.hidden = true;
    dash.appendChild(dockEl);

    dialogEl = document.createElement('dialog');
    dialogEl.className = 'studio-dialog compare-dialog';
    dialogEl.setAttribute('aria-label', '多指标同屏叠加对比沙盘');
    dialogEl.addEventListener('click', function (ev) { if (ev.target === dialogEl) dialogEl.close(); });
    dash.appendChild(dialogEl);

    dash.addEventListener('dns:theme-change', function () {
      if (dialogEl && dialogEl.open) renderStudioBody();
      renderDock();
    });

    if (window.DNSStudio) {
      window.DNSStudio.openCompare = openCompare;
      window.DNSStudio.openComparePreset = openComparePreset;
      window.DNSStudio.toggleComparePid = togglePid;
      window.DNSStudio.getCompareCatalog = function () { return catalog; };
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCompare, { once: true });
  else initCompare();
})();
