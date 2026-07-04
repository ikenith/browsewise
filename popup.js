// BrowseWise — Popup UI

// ── Palette ────────────────────────────────────────────────────────────────
const COLORS = [
  '#5b8fff','#3ecf8e','#c084fc','#f5c842','#fb923c',
  '#22d3ee','#ff6b6b','#a78bfa','#34d399','#fbbf24',
  '#60a5fa','#f472b6','#4ade80','#e879f9','#38bdf8'
];

function colorFor(domain) {
  let h = 0;
  for (let i = 0; i < domain.length; i++) h = (h * 31 + domain.charCodeAt(i)) >>> 0;
  return COLORS[h % COLORS.length];
}

// ── Helpers ─────────────────────────────────────────────────────────────────
function fmt(s) {
  if (!s || s < 1) return '0m';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function fmtShort(s) {
  if (!s || s < 60) return '0m';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m > 0 ? `${h}h${m}m` : `${h}h`;
}

function getDateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function dayLabel(dateKey) {
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const d = new Date(dateKey + 'T00:00:00');
  return days[d.getDay()];
}

function faviconURL(domain) {
  return `https://www.google.com/s2/favicons?sz=32&domain=${domain}`;
}

function el(tag, cls = '', html = '') {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

// ── State ────────────────────────────────────────────────────────────────────
let currentTab = 'today';
let todayData = {};
let weekData = {};
let currentInfo = {};

// ── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  loadAndRender('today');

  document.querySelectorAll('.tab').forEach(t => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      currentTab = t.dataset.tab;
      loadAndRender(currentTab);
    });
  });
});

function loadAndRender(tab) {
  const content = document.getElementById('mainContent');
  content.innerHTML = '<div class="empty"><div class="spinner"></div></div>';

  if (tab === 'today') {
    Promise.all([
      new Promise(r => chrome.runtime.sendMessage({ type: 'GET_TODAY' }, r)),
      new Promise(r => chrome.runtime.sendMessage({ type: 'GET_CURRENT' }, r))
    ]).then(([data, cur]) => {
      todayData = data || {};
      currentInfo = cur || {};
      updateTrackingDot(currentInfo);
      renderToday();
    });
  } else if (tab === 'week') {
    chrome.runtime.sendMessage({ type: 'GET_WEEK' }, data => {
      weekData = data || {};
      renderWeek();
    });
  } else if (tab === 'settings') {
    renderSettings();
  }
}

function updateTrackingDot(cur) {
  const dot = document.getElementById('trackingDot');
  if (cur.isTracking) {
    dot.classList.remove('paused');
  } else {
    dot.classList.add('paused');
  }
}

// ── TODAY ────────────────────────────────────────────────────────────────────
function renderToday() {
  const content = document.getElementById('mainContent');
  content.innerHTML = '';

  // Now card
  content.appendChild(buildNowCard());

  const entries = Object.entries(todayData)
    .sort((a, b) => b[1].totalSeconds - a[1].totalSeconds);

  const total = entries.reduce((s, [, v]) => s + v.totalSeconds, 0);

  if (!entries.length) {
    content.appendChild(buildEmpty('No browsing recorded yet'));
    return;
  }

  // Stats row
  content.appendChild(buildStatCards(entries, total));

  // Donut chart
  content.appendChild(buildDonutChart(entries.slice(0, 6), total));

  // Site list
  const sec = el('div');
  const sh = el('div', 'section-header');
  sh.innerHTML = `<span class="section-title">Sites</span><span class="section-total">${fmt(total)} total</span>`;
  sec.appendChild(sh);

  const list = el('div', 'site-list');
  entries.forEach(([domain, val], i) => {
    list.appendChild(buildSiteRow(domain, val, total, i));
  });
  sec.appendChild(list);
  content.appendChild(sec);
}

function buildNowCard() {
  const card = el('div', 'now-card');
  const isTracking = currentInfo.isTracking;
  const domain = currentInfo.subdomain || currentInfo.domain || null;

  const fav = el('div', 'now-favicon');
  if (domain) {
    fav.innerHTML = `<img src="${faviconURL(domain)}" onerror="this.style.display='none'"/>`;
  } else {
    fav.textContent = '—';
  }

  const info = el('div', 'now-info');
  info.innerHTML = `
    <div class="now-label">Now tracking</div>
    <div class="now-domain">${domain || 'No active tab'}</div>
  `;

  const badge = el('div', isTracking ? 'now-badge' : 'now-badge paused');
  badge.textContent = isTracking ? '● LIVE' : '— IDLE';

  card.appendChild(fav);
  card.appendChild(info);
  card.appendChild(badge);
  return card;
}

function buildStatCards(entries, total) {
  const grid = el('div', 'stat-grid');

  const topSite = entries[0];
  const siteCount = entries.length;
  const avgPerSite = siteCount ? Math.floor(total / siteCount) : 0;
  const totalVisits = entries.reduce((s, [, v]) => s + Object.values(v.subdomains || {}).reduce((a, sub) => a + (sub.visits || 0), 0), 0);

  const cards = [
    { label: 'Total today', value: fmt(total), sub: `${siteCount} sites` },
    { label: 'Most visited', value: topSite[0].split('.')[0], sub: fmt(topSite[1].totalSeconds) },
    { label: 'Avg per site', value: fmt(avgPerSite), sub: 'mean time' },
    { label: 'Page visits', value: totalVisits, sub: 'tab switches' }
  ];

  cards.forEach(c => {
    const card = el('div', 'stat-card');
    card.innerHTML = `
      <div class="stat-label">${c.label}</div>
      <div class="stat-value">${c.value}</div>
      <div class="stat-sub">${c.sub}</div>
    `;
    grid.appendChild(card);
  });

  return grid;
}

function buildDonutChart(entries, total) {
  const wrap = el('div', 'chart-wrap');
  wrap.innerHTML = `<div class="chart-title">Time breakdown</div>`;

  const dw = el('div', 'donut-wrap');
  const size = 90;
  const cx = size / 2, cy = size / 2, r = 34, innerR = 22;

  // SVG donut
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.classList.add('donut-canvas');

  let cumAngle = -Math.PI / 2;
  entries.forEach(([domain, val]) => {
    const pct = val.totalSeconds / total;
    const angle = pct * 2 * Math.PI;
    const x1 = cx + r * Math.cos(cumAngle);
    const y1 = cy + r * Math.sin(cumAngle);
    const x2 = cx + r * Math.cos(cumAngle + angle);
    const y2 = cy + r * Math.sin(cumAngle + angle);
    const large = angle > Math.PI ? 1 : 0;
    const xi1 = cx + innerR * Math.cos(cumAngle + angle);
    const yi1 = cy + innerR * Math.sin(cumAngle + angle);
    const xi2 = cx + innerR * Math.cos(cumAngle);
    const yi2 = cy + innerR * Math.sin(cumAngle);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${xi1} ${yi1} A ${innerR} ${innerR} 0 ${large} 0 ${xi2} ${yi2} Z`);
    path.setAttribute('fill', colorFor(domain));
    path.setAttribute('opacity', '0.9');
    svg.appendChild(path);
    cumAngle += angle;
  });

  // Center label
  const tg = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  tg.setAttribute('x', cx); tg.setAttribute('y', cy + 2);
  tg.setAttribute('text-anchor', 'middle');
  tg.setAttribute('dominant-baseline', 'middle');
  tg.setAttribute('fill', '#e2e4ef');
  tg.setAttribute('font-family', 'JetBrains Mono, monospace');
  tg.setAttribute('font-size', '9');
  tg.setAttribute('font-weight', '600');
  tg.textContent = fmt(total);
  svg.appendChild(tg);

  const legend = el('div', 'donut-legend');
  entries.slice(0, 5).forEach(([domain, val]) => {
    const pct = Math.round((val.totalSeconds / total) * 100);
    const item = el('div', 'donut-item');
    item.innerHTML = `
      <div class="donut-dot" style="background:${colorFor(domain)}"></div>
      <div class="donut-name">${domain}</div>
      <div class="donut-pct">${pct}%</div>
    `;
    legend.appendChild(item);
  });

  dw.appendChild(svg);
  dw.appendChild(legend);
  wrap.appendChild(dw);
  return wrap;
}

function buildSiteRow(domain, val, total, idx) {
  const row = el('div', 'site-row');
  const subdomains = Object.entries(val.subdomains || {}).sort((a, b) => b[1].totalSeconds - a[1].totalSeconds);
  const hasMultiple = subdomains.length > 1;
  const pct = total > 0 ? Math.round((val.totalSeconds / total) * 100) : 0;
  const color = colorFor(domain);
  const totalVisits = subdomains.reduce((s, [, v]) => s + (v.visits || 0), 0);

  const main = el('div', 'site-row-main');
  main.innerHTML = `
    <div class="site-color" style="background:${color}"></div>
    <div class="site-favicon">
      <img src="${faviconURL(domain)}" onerror="this.style.display='none'"/>
    </div>
    <div class="site-info">
      <div class="site-domain">${domain}</div>
      <div class="site-visits">${totalVisits} visit${totalVisits !== 1 ? 's' : ''}${hasMultiple ? ` · ${subdomains.length} subdomains` : ''}</div>
    </div>
    <div class="site-time-block">
      <div class="site-time">${fmt(val.totalSeconds)}</div>
      <div class="site-pct">${pct}%</div>
    </div>
    ${hasMultiple ? `
    <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <polyline points="6 9 12 15 18 9"/>
    </svg>` : ''}
  `;

  const barWrap = el('div', 'site-bar-wrap');
  const bar = el('div', 'site-bar');
  bar.style.width = pct + '%';
  bar.style.background = color;
  barWrap.appendChild(bar);

  row.appendChild(main);
  row.appendChild(barWrap);

  // Subdomains
  if (hasMultiple) {
    const subDiv = el('div', 'site-subdomains');
    subdomains.forEach(([subdomain, sv]) => {
      const sr = el('div', 'subdomain-row');
      sr.innerHTML = `
        <div class="subdomain-name">${subdomain}</div>
        <div class="subdomain-visits">${sv.visits || 0}×</div>
        <div class="subdomain-time">${fmt(sv.totalSeconds)}</div>
      `;
      subDiv.appendChild(sr);
    });
    row.appendChild(subDiv);

    main.addEventListener('click', () => {
      const open = subDiv.classList.toggle('open');
      const chev = main.querySelector('.chevron');
      if (chev) chev.classList.toggle('open', open);
    });
  }

  return row;
}

function buildEmpty(msg) {
  const e = el('div', 'empty');
  e.innerHTML = `<div class="empty-icon">◌</div><div class="empty-text">${msg}</div>`;
  return e;
}

// ── WEEK ─────────────────────────────────────────────────────────────────────
function renderWeek() {
  const content = document.getElementById('mainContent');
  content.innerHTML = '';

  const days = Object.entries(weekData);
  const todayKey = getDateKey(new Date());

  const totalByDay = {};
  const domainTotal = {};
  let grandTotal = 0;

  days.forEach(([key, data]) => {
    const daySum = Object.values(data).reduce((s, v) => s + v.totalSeconds, 0);
    totalByDay[key] = daySum;
    grandTotal += daySum;
    Object.entries(data).forEach(([domain, val]) => {
      domainTotal[domain] = (domainTotal[domain] || 0) + val.totalSeconds;
    });
  });

  const maxDay = Math.max(...Object.values(totalByDay), 1);

  // ── Week stats
  const avgDay = days.length ? Math.floor(grandTotal / 7) : 0;
  const activeDays = Object.values(totalByDay).filter(v => v > 0).length;
  const topDomain = Object.entries(domainTotal).sort((a, b) => b[1] - a[1])[0];

  const statGrid = el('div', 'stat-grid');
  [
    { label: 'Week total', value: fmt(grandTotal), sub: `${activeDays}/7 active days` },
    { label: 'Daily avg', value: fmt(avgDay), sub: 'per active day' },
    { label: 'Top site', value: topDomain ? topDomain[0].split('.')[0] : '—', sub: topDomain ? fmt(topDomain[1]) : '' },
    { label: 'Sites tracked', value: Object.keys(domainTotal).length, sub: 'unique domains' }
  ].forEach(c => {
    const card = el('div', 'stat-card');
    card.innerHTML = `<div class="stat-label">${c.label}</div><div class="stat-value">${c.value}</div><div class="stat-sub">${c.sub}</div>`;
    statGrid.appendChild(card);
  });
  content.appendChild(statGrid);

  // ── Bar chart — days
  const chartWrap = el('div', 'chart-wrap');
  chartWrap.innerHTML = '<div class="chart-title">Daily time (last 7 days)</div>';

  const now = new Date();
  const allDays = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    allDays.push(getDateKey(d));
  }

  const barChart = el('div', 'bar-chart');
  allDays.forEach(key => {
    const sec = totalByDay[key] || 0;
    const pct = Math.round((sec / maxDay) * 76); // max 76px
    const isToday = key === todayKey;
    const col = el('div', 'bar-col');
    const bar = el('div', 'bar-col-bar');
    bar.style.height = Math.max(pct, 2) + 'px';
    bar.style.background = isToday ? 'var(--accent)' : 'var(--border2)';
    bar.style.opacity = sec > 0 ? '1' : '0.3';

    const lbl = el('div', 'bar-col-label');
    lbl.textContent = dayLabel(key);
    lbl.style.color = isToday ? 'var(--accent)' : '';

    // tooltip on hover
    if (sec > 0) {
      bar.title = `${key}: ${fmt(sec)}`;
    }

    col.appendChild(bar);
    col.appendChild(lbl);
    barChart.appendChild(col);
  });
  chartWrap.appendChild(barChart);
  content.appendChild(chartWrap);

  // ── Per-day rows
  const secWrap = el('div');
  const sh = el('div', 'section-header');
  sh.innerHTML = `<span class="section-title">Day breakdown</span>`;
  secWrap.appendChild(sh);

  allDays.forEach(key => {
    const sec = totalByDay[key] || 0;
    const isToday = key === todayKey;
    const pct = Math.round((sec / maxDay) * 100);
    const row = el('div', 'week-day-row');
    row.innerHTML = `
      <div class="week-day-label ${isToday ? 'today' : ''}">${dayLabel(key)}</div>
      <div class="week-bar-outer">
        <div class="week-bar-inner" style="width:${pct}%;background:${isToday ? 'var(--accent)' : 'var(--border2)'}"></div>
      </div>
      <div class="week-bar-time">${fmtShort(sec)}</div>
    `;
    secWrap.appendChild(row);
  });
  content.appendChild(secWrap);

  // ── Top sites this week
  if (Object.keys(domainTotal).length) {
    const topWrap = el('div', 'mt-14');
    const topSh = el('div', 'section-header');
    topSh.innerHTML = '<span class="section-title">Top sites this week</span>';
    topWrap.appendChild(topSh);
    const maxSite = Math.max(...Object.values(domainTotal), 1);
    const topList = el('div', 'site-list');
    Object.entries(domainTotal).sort((a, b) => b[1] - a[1]).slice(0, 8).forEach(([domain, sec], i) => {
      const pct = Math.round((sec / maxSite) * 100);
      const color = colorFor(domain);
      const row = el('div', 'site-row');
      const main = el('div', 'site-row-main');
      main.style.cursor = 'default';
      main.innerHTML = `
        <div class="site-color" style="background:${color}"></div>
        <div class="site-favicon">
          <img src="${faviconURL(domain)}" onerror="this.style.display='none'"/>
        </div>
        <div class="site-info">
          <div class="site-domain">${domain}</div>
          <div class="site-visits">#${i + 1} this week</div>
        </div>
        <div class="site-time-block">
          <div class="site-time">${fmt(sec)}</div>
        </div>
      `;
      const barWrap = el('div', 'site-bar-wrap');
      const bar = el('div', 'site-bar');
      bar.style.width = pct + '%';
      bar.style.background = color;
      barWrap.appendChild(bar);
      row.appendChild(main);
      row.appendChild(barWrap);
      topList.appendChild(row);
    });
    topWrap.appendChild(topList);
    content.appendChild(topWrap);
  }
}

// ── SETTINGS ─────────────────────────────────────────────────────────────────
function renderSettings() {
  const content = document.getElementById('mainContent');
  content.innerHTML = '';

  // Storage info
  chrome.storage.local.getBytesInUse(null, bytes => {
    const kb = (bytes / 1024).toFixed(1);

    const infoSection = el('div', 'settings-section');
    infoSection.innerHTML = `<div class="settings-label">Storage</div>`;
    const row = el('div', 'settings-row');
    row.innerHTML = `
      <div>
        <div class="settings-row-label">Local storage used</div>
        <div class="settings-row-sub">Stored on your device only</div>
      </div>
      <span style="font-family:var(--font-mono);font-size:12px;color:var(--accent)">${kb} KB</span>
    `;
    infoSection.appendChild(row);
    content.appendChild(infoSection);
  });

  // Notifications
  const notifSection = el('div', 'settings-section');
  notifSection.innerHTML = '<div class="settings-label">Notifications</div>';

  chrome.storage.local.get(['notifDaily', 'notifWeekly'], prefs => {
    const daily = prefs.notifDaily !== false;
    const weekly = prefs.notifWeekly !== false;

    const makeToggleRow = (label, sub, key, val) => {
      const row = el('div', 'settings-row');
      const toggle = el('div', `toggle ${val ? 'on' : ''}`);
      toggle.addEventListener('click', () => {
        const now = !toggle.classList.contains('on');
        toggle.classList.toggle('on', now);
        chrome.storage.local.set({ [key]: now });
      });
      row.innerHTML = `<div>
        <div class="settings-row-label">${label}</div>
        <div class="settings-row-sub">${sub}</div>
      </div>`;
      row.appendChild(toggle);
      return row;
    };

    notifSection.appendChild(makeToggleRow('Daily summary', 'Every day at 10:00 PM', 'notifDaily', daily));
    notifSection.appendChild(makeToggleRow('Weekly summary', 'Every Sunday at 11:00 AM', 'notifWeekly', weekly));
    content.appendChild(notifSection);
  });

  // Actions
  const actSection = el('div', 'settings-section');
  actSection.innerHTML = '<div class="settings-label">Data</div>';

  const exportRow = el('div', 'settings-row');
  exportRow.innerHTML = `<div>
    <div class="settings-row-label">Export data</div>
    <div class="settings-row-sub">Download as JSON</div>
  </div>`;
  const expBtn = el('button', 'btn btn-ghost', 'Export');
  expBtn.addEventListener('click', exportData);
  exportRow.appendChild(expBtn);
  actSection.appendChild(exportRow);

  const clearRow = el('div', 'settings-row');
  clearRow.innerHTML = `<div>
    <div class="settings-row-label">Clear all data</div>
    <div class="settings-row-sub">Removes everything permanently</div>
  </div>`;
  const clrBtn = el('button', 'btn btn-danger', 'Clear');
  clrBtn.addEventListener('click', () => {
    if (confirm('Delete all BrowseWise data? This cannot be undone.')) {
      chrome.runtime.sendMessage({ type: 'CLEAR_DATA' }, () => {
        loadAndRender('settings');
      });
    }
  });
  clearRow.appendChild(clrBtn);
  actSection.appendChild(clearRow);

  content.appendChild(actSection);

  // About
  const aboutSection = el('div', 'settings-section');
  aboutSection.innerHTML = `
    <div class="settings-label">About</div>
    <div class="settings-row" style="flex-direction:column;align-items:flex-start;gap:4px">
      <div style="font-family:var(--font-mono);font-size:11px;color:var(--accent)">BrowseWise v1.0</div>
      <div style="font-size:11px;color:var(--muted)">All data stored locally. No servers, no tracking, no cost.</div>
    </div>
  `;
  content.appendChild(aboutSection);
}

async function exportData() {
  chrome.runtime.sendMessage({ type: 'GET_HISTORY' }, data => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `browsewise_${getDateKey(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
}
