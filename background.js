// BrowseWise - Background Service Worker
// Tracks active tab time, stores locally, fires daily & weekly summaries

// ─── Helpers ────────────────────────────────────────────────────────────────

function getRootDomain(hostname) {
  if (!hostname) return null;
  hostname = hostname.replace(/^www\./, '');
  const parts = hostname.split('.');
  if (parts.length <= 2) return hostname;
  // Handle country TLDs like co.uk, com.au
  const knownSubs = ['co', 'com', 'net', 'org', 'gov', 'edu'];
  if (parts.length >= 3 && knownSubs.includes(parts[parts.length - 2])) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

function getSubdomain(hostname) {
  if (!hostname) return null;
  hostname = hostname.replace(/^www\./, '');
  return hostname;
}

function getDateKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function todayKey() {
  return getDateKey(Date.now());
}

function isValidUrl(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch { return false; }
}

// ─── State ───────────────────────────────────────────────────────────────────

let activeTab = {
  id: null,
  url: null,
  hostname: null,
  subdomain: null,
  domain: null,
  startTime: null,
  title: null
};

let isWindowFocused = true;
let isIdle = false;

// ─── Storage ─────────────────────────────────────────────────────────────────

async function getDayData(dateKey) {
  const key = `day_${dateKey}`;
  const result = await chrome.storage.local.get(key);
  return result[key] || {};
}

async function saveDayData(dateKey, data) {
  const key = `day_${dateKey}`;
  await chrome.storage.local.set({ [key]: data });
}

// data structure per day:
// {
//   "google.com": {
//     totalSeconds: 0,
//     subdomains: {
//       "google.com": { totalSeconds: 0, visits: 0, title: "..." },
//       "mail.google.com": { totalSeconds: 0, visits: 0, title: "..." }
//     },
//     firstSeen: timestamp,
//     lastSeen: timestamp
//   }
// }

async function recordTime(hostname, subdomain, domain, seconds, title) {
  if (!domain || seconds < 1) return;
  const dateKey = todayKey();
  const data = await getDayData(dateKey);

  if (!data[domain]) {
    data[domain] = {
      totalSeconds: 0,
      subdomains: {},
      firstSeen: Date.now(),
      lastSeen: Date.now()
    };
  }

  data[domain].totalSeconds += seconds;
  data[domain].lastSeen = Date.now();

  const subKey = subdomain || domain;
  if (!data[domain].subdomains[subKey]) {
    data[domain].subdomains[subKey] = { totalSeconds: 0, visits: 0, title: title || subKey };
  }
  data[domain].subdomains[subKey].totalSeconds += seconds;
  data[domain].subdomains[subKey].visits += 1;
  if (title) data[domain].subdomains[subKey].title = title;

  await saveDayData(dateKey, data);
}

// ─── Active Session Flush ─────────────────────────────────────────────────────

async function flushActive() {
  if (!activeTab.startTime || !activeTab.domain) return;
  const now = Date.now();
  const seconds = Math.floor((now - activeTab.startTime) / 1000);
  if (seconds > 0) {
    await recordTime(activeTab.hostname, activeTab.subdomain, activeTab.domain, seconds, activeTab.title);
  }
  activeTab.startTime = now; // reset, don't null so we can keep going
}

async function stopActive() {
  await flushActive();
  activeTab.startTime = null;
}

function startTracking(tabId, url, title) {
  if (!isValidUrl(url)) {
    activeTab = { id: null, url: null, hostname: null, subdomain: null, domain: null, startTime: null, title: null };
    return;
  }
  try {
    const u = new URL(url);
    const hostname = u.hostname.replace(/^www\./, '');
    const domain = getRootDomain(u.hostname);
    activeTab = {
      id: tabId,
      url: url,
      hostname: hostname,
      subdomain: hostname,
      domain: domain,
      startTime: Date.now(),
      title: title || hostname
    };
  } catch {
    activeTab = { id: null, url: null, hostname: null, subdomain: null, domain: null, startTime: null, title: null };
  }
}

// ─── Tab / Window Events ──────────────────────────────────────────────────────

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  await stopActive();
  if (!isWindowFocused || isIdle) return;
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    startTracking(tab.id, tab.url, tab.title);
  } catch { /* tab closed */ }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  const currentActive = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!currentActive.length || currentActive[0].id !== tabId) return;
  await stopActive();
  if (!isWindowFocused || isIdle) return;
  startTracking(tab.id, tab.url, tab.title);
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    isWindowFocused = false;
    await stopActive();
  } else {
    isWindowFocused = true;
    if (isIdle) return;
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs.length) startTracking(tabs[0].id, tabs[0].url, tabs[0].title);
    } catch { /* no tab */ }
  }
});

// Idle detection — pause tracking after 3 min idle
chrome.idle.setDetectionInterval(180);
chrome.idle.onStateChanged.addListener(async (state) => {
  if (state === 'idle' || state === 'locked') {
    isIdle = true;
    await stopActive();
  } else {
    isIdle = false;
    if (!isWindowFocused) return;
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs.length) startTracking(tabs[0].id, tabs[0].url, tabs[0].title);
    } catch { /* no tab */ }
  }
});

// Periodic flush every 30s to prevent data loss on crash
setInterval(async () => {
  if (!isIdle && isWindowFocused && activeTab.startTime) {
    await flushActive();
  }
}, 30000);

// ─── Alarms ───────────────────────────────────────────────────────────────────

async function scheduleAlarms() {
  await chrome.alarms.clearAll();

  // Daily summary at 10 PM
  const now = new Date();
  const daily = new Date(now);
  daily.setHours(22, 0, 0, 0);
  if (daily <= now) daily.setDate(daily.getDate() + 1);
  chrome.alarms.create('daily_summary', {
    when: daily.getTime(),
    periodInMinutes: 1440
  });

  // Weekly summary — next Sunday 11am
  const weekly = new Date(now);
  weekly.setHours(11, 0, 0, 0);
  const daysUntilSunday = (7 - weekly.getDay()) % 7 || 7;
  weekly.setDate(weekly.getDate() + daysUntilSunday);
  chrome.alarms.create('weekly_summary', {
    when: weekly.getTime(),
    periodInMinutes: 10080
  });
}

chrome.runtime.onInstalled.addListener(scheduleAlarms);
chrome.runtime.onStartup.addListener(scheduleAlarms);

// ─── Notifications ────────────────────────────────────────────────────────────

function formatTime(seconds) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

async function fireDailySummary() {
  const data = await getDayData(todayKey());
  const entries = Object.entries(data).sort((a, b) => b[1].totalSeconds - a[1].totalSeconds);
  if (!entries.length) return;

  const total = entries.reduce((s, [, v]) => s + v.totalSeconds, 0);
  const top3 = entries.slice(0, 3).map(([d, v]) => `${d}: ${formatTime(v.totalSeconds)}`).join('\n');

  chrome.notifications.create('daily_' + Date.now(), {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: '📊 BrowseWise — Daily Summary',
    message: `Total: ${formatTime(total)}\n\n${top3}`,
    priority: 1
  });
}

async function fireWeeklySummary() {
  const days = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    days.push(getDateKey(d.getTime()));
  }

  let total = 0;
  const domainMap = {};
  for (const day of days) {
    const data = await getDayData(day);
    for (const [domain, val] of Object.entries(data)) {
      total += val.totalSeconds;
      domainMap[domain] = (domainMap[domain] || 0) + val.totalSeconds;
    }
  }

  const top3 = Object.entries(domainMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([d, s]) => `${d}: ${formatTime(s)}`).join('\n');

  chrome.notifications.create('weekly_' + Date.now(), {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: '📅 BrowseWise — Weekly Summary',
    message: `Week total: ${formatTime(total)}\n\nTop sites:\n${top3}`,
    priority: 2
  });
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'daily_summary') await fireDailySummary();
  if (alarm.name === 'weekly_summary') await fireWeeklySummary();
});

// ─── Message Bridge (popup → background) ─────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'GET_TODAY') {
    flushActive().then(() => getDayData(todayKey())).then(sendResponse);
    return true;
  }
  if (msg.type === 'GET_WEEK') {
    (async () => {
      const now = new Date();
      const result = {};
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const key = getDateKey(d.getTime());
        result[key] = await getDayData(key);
      }
      sendResponse(result);
    })();
    return true;
  }
  if (msg.type === 'GET_CURRENT') {
    sendResponse({ ...activeTab, isTracking: !!activeTab.startTime });
    return true;
  }
  if (msg.type === 'CLEAR_DATA') {
    chrome.storage.local.clear(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'GET_HISTORY') {
    // last 30 days
    (async () => {
      const now = new Date();
      const result = {};
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const key = getDateKey(d.getTime());
        const data = await getDayData(key);
        if (Object.keys(data).length) result[key] = data;
      }
      sendResponse(result);
    })();
    return true;
  }
});
