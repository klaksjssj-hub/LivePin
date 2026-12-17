import { createLiveMap, formatCountdown, formatCoords, getSavedTheme, applyTheme } from '/mapHelper.js';

const SUN_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const MOON_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
const MAXIMIZE_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
const MINIMIZE_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>';

const themeBtn = document.getElementById('themeBtn');
const idleView = document.getElementById('idleView');
const activeView = document.getElementById('activeView');
const nameInput = document.getElementById('nameInput');
const durationGroup = document.getElementById('durationGroup');
const previewDurationLabel = document.getElementById('previewDurationLabel');
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const idleError = document.getElementById('idleError');
const idleErrorText = document.getElementById('idleErrorText');
const idleCoordsText = document.getElementById('idleCoordsText');
const idleAccuracyText = document.getElementById('idleAccuracyText');
const previewBadge = document.getElementById('previewBadge');
const previewBadgeText = document.getElementById('previewBadgeText');
const previewDot = document.getElementById('previewDot');

const activeBadge = document.getElementById('activeBadge');
const activeBadgeText = document.getElementById('activeBadgeText');
const activeSubStatus = document.getElementById('activeSubStatus');
const activeError = document.getElementById('activeError');
const activeErrorText = document.getElementById('activeErrorText');
const retryGpsBtn = document.getElementById('retryGpsBtn');
const countdownTimer = document.getElementById('countdownTimer');
const sharingAsName = document.getElementById('sharingAsName');
const activeCoordsText = document.getElementById('activeCoordsText');
const activeAccuracyText = document.getElementById('activeAccuracyText');
const shareUrlInput = document.getElementById('shareUrlInput');
const copyBtn = document.getElementById('copyBtn');
const copyLabel = document.getElementById('copyLabel');
const qrWrap = document.getElementById('qrWrap');
const downloadQrBtn = document.getElementById('downloadQrBtn');
const openViewerLink = document.getElementById('openViewerLink');
const nativeShareBtn = document.getElementById('nativeShareBtn');
const wsStatusText = document.getElementById('wsStatusText');
const activeSpeedText = document.getElementById('activeSpeedText');
const idleMapCard = document.getElementById('idleMapCard');
const activeMapCard = document.getElementById('activeMapCard');
const idleExpandBtn = document.getElementById('idleExpandBtn');
const activeExpandBtn = document.getElementById('activeExpandBtn');
const maxStopBtn = document.getElementById('maxStopBtn');

let currentTheme = getSavedTheme();
applyTheme(currentTheme);
themeBtn.innerHTML = currentTheme === 'dark' ? SUN_SVG : MOON_SVG;

const idleMap = createLiveMap('idleMap', { initialCenter: [20.5937, 78.9629], initialZoom: 4 });

let activeMap = null;
let selectedMinutes = 60;
let activeSession = null;
let ws = null;
let watchId = null;
let previewWatchId = null;
let latestPreviewLoc = null;
let countdownHandle = null;
let keepAliveHandle = null;
let wakeLock = null;
let wakeLockActive = false;
let latestQrSvg = '';
const trail = [];

const DURATION_LABELS = { 15: '15 minutes', 60: '1 hour', 480: '8 hours' };

themeBtn.addEventListener('click', () => {
  currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
  applyTheme(currentTheme);
  themeBtn.innerHTML = currentTheme === 'dark' ? SUN_SVG : MOON_SVG;
  idleMap.syncThemeColors();
  if (activeMap) activeMap.syncThemeColors();
});

durationGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('.duration-btn');
  if (!btn || activeSession) return;
  for (const el of durationGroup.querySelectorAll('.duration-btn')) {
    el.classList.remove('active');
    el.setAttribute('aria-checked', 'false');
  }
  btn.classList.add('active');
  btn.setAttribute('aria-checked', 'true');
  selectedMinutes = Number(btn.dataset.minutes);
  previewDurationLabel.textContent = DURATION_LABELS[selectedMinutes] || '1 hour';
});

function setActiveBadge(kind, label) {
  activeBadge.classList.remove('live', 'warn', 'error', 'neutral');
  activeBadge.classList.add(kind);
  activeBadgeText.textContent = label;
}

function showIdleError(msg) {
  idleErrorText.textContent = msg;
  idleError.classList.remove('hidden');
}

function showActiveError(msg) {
  activeErrorText.textContent = msg;
  activeError.classList.remove('hidden');
}

function clearErrors() {
  idleError.classList.add('hidden');
  activeError.classList.add('hidden');
}

function updateActiveSubStatus() {
  if (!activeSession || trail.length === 0) return;
  activeSubStatus.textContent = wakeLockActive
    ? 'Transmitting GPS · Keep screen unlocked'
    : 'Transmitting GPS · Keep this tab open';
}

async function requestWakeLock() {
  wakeLockActive = false;
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLockActive = true;
      wakeLock.addEventListener('release', () => {
        wakeLockActive = false;
        updateActiveSubStatus();
      });
      updateActiveSubStatus();
    }
  } catch {
    wakeLockActive = false;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && activeSession) {
    requestWakeLock();
  }
});

function releaseWakeLock() {
  if (wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
  wakeLockActive = false;
}

function cleanupLocalSharing() {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
  if (ws) {
    ws.close();
    ws = null;
  }
  if (countdownHandle) {
    clearInterval(countdownHandle);
    countdownHandle = null;
  }
  if (keepAliveHandle) {
    clearInterval(keepAliveHandle);
    keepAliveHandle = null;
  }
  releaseWakeLock();
  activeSession = null;
  trail.length = 0;

  activeView.classList.add('hidden');
  idleView.classList.remove('hidden');
  qrWrap.classList.add('hidden');
  downloadQrBtn.classList.add('hidden');
  setMapMaximized(activeMapCard, activeExpandBtn, null, false);
  setTimeout(() => idleMap.map.invalidateSize(), 50);
  startPreviewWatch();
}

async function stopSharing() {
  if (!activeSession) return;
  const { token, secret } = activeSession;
  cleanupLocalSharing();
  try {
    await fetch(`/api/sessions/${token}`, {
      method: 'DELETE',
      headers: { 'x-share-secret': secret }
    });
  } catch {
    // Session will also expire automatically on the server.
  }
}

function connectSenderWs(token, secret) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(
    `${proto}//${location.host}/ws?role=sender&token=${encodeURIComponent(token)}&secret=${encodeURIComponent(secret)}`
  );

  ws.addEventListener('open', () => {
    wsStatusText.textContent = 'WebSocket connected';
    wsStatusText.style.color = 'var(--live)';
    if (trail.length > 0) {
      setActiveBadge('live', 'LIVE');
      updateActiveSubStatus();
    }
  });

  ws.addEventListener('message', (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === 'ended') {
        cleanupLocalSharing();
        showIdleError('Your previous live share expired.');
      }
    } catch {
      // Ignore malformed messages.
    }
  });

  ws.addEventListener('close', () => {
    if (activeSession) {
      wsStatusText.textContent = 'Reconnecting...';
      wsStatusText.style.color = 'var(--warning)';
      setActiveBadge('warn', 'Reconnecting');
      setTimeout(() => {
        if (activeSession) connectSenderWs(activeSession.token, activeSession.secret);
      }, 2000);
    }
  });
}

function stopPreviewWatch() {
  if (previewWatchId !== null) {
    navigator.geolocation.clearWatch(previewWatchId);
    previewWatchId = null;
  }
}

function startPreviewWatch() {
  if (!('geolocation' in navigator)) {
    previewBadge.className = 'status-badge error';
    previewBadgeText.textContent = 'NO GPS';
    idleCoordsText.textContent = 'Geolocation unsupported';
    previewDot.style.background = 'var(--error)';
    return;
  }
  stopPreviewWatch();
  previewWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      const loc = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy
      };
      latestPreviewLoc = loc;
      idleMap.updateLocation(loc, { follow: true });
      idleCoordsText.textContent = formatCoords(loc.lat, loc.lng);
      idleAccuracyText.textContent =
        typeof loc.accuracy === 'number' ? `±${Math.round(loc.accuracy)} m` : '--';
      previewBadge.className = 'status-badge live';
      previewBadgeText.textContent = 'LIVE';
      previewDot.style.background = 'var(--live)';
    },
    (err) => {
      previewBadge.className = 'status-badge warn';
      previewBadgeText.textContent = 'GPS OFF';
      idleCoordsText.textContent = err.code === 1 ? 'Allow location access' : 'Location unavailable';
      idleAccuracyText.textContent = '--';
      previewDot.style.background = 'var(--warning)';
    },
    {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 15000
    }
  );
}

startPreviewWatch();

function startGeolocationWatch() {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      clearErrors();
      setActiveBadge('live', 'LIVE');

      const loc = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speed: pos.coords.speed,
        heading: pos.coords.heading
      };
      latestPreviewLoc = loc;

      trail.push([loc.lat, loc.lng]);
      if (trail.length > 30) trail.shift();
      updateActiveSubStatus();

      if (activeMap) {
        activeMap.updateLocation(loc, { follow: true, trail });
      }

      activeCoordsText.textContent = formatCoords(loc.lat, loc.lng);
      const acc = typeof loc.accuracy === 'number' ? `±${Math.round(loc.accuracy)} m` : '±-- m';
      activeAccuracyText.textContent = `Accuracy ${acc} · Updated just now`;
      const kmh = typeof loc.speed === 'number' && loc.speed >= 0 ? Math.round(loc.speed * 3.6) : 0;
      activeSpeedText.textContent = `${kmh} km/h`;

      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'update', ...loc }));
      }
    },
    (err) => {
      setActiveBadge('error', 'Location unavailable');
      activeSubStatus.textContent = 'Check browser location permission';
      showActiveError(`Location unavailable: ${err.message}`);
    },
    {
      enableHighAccuracy: true,
      maximumAge: 3000,
      timeout: 15000
    }
  );
}

async function startSharing() {
  clearErrors();
  if (!('geolocation' in navigator)) {
    showIdleError('Geolocation is not supported by this browser.');
    return;
  }

  startBtn.disabled = true;
  try {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: nameInput.value.trim(),
        durationMinutes: selectedMinutes
      })
    });

    if (!res.ok) throw new Error('Failed to create share session');

    const session = await res.json();
    activeSession = session;

    const viewerUrl = `${location.origin}/s/${session.token}`;
    shareUrlInput.value = viewerUrl;
    openViewerLink.href = viewerUrl;
    sharingAsName.textContent = session.name || 'Someone';

    if (typeof navigator.share === 'function') {
      nativeShareBtn.classList.remove('hidden');
    }

    if (typeof window.qrcode === 'function') {
      const qr = window.qrcode(0, 'M');
      qr.addData(viewerUrl);
      qr.make();
      latestQrSvg = qr.createSvgTag(4, 0);
      qrWrap.innerHTML = latestQrSvg;
      qrWrap.classList.remove('hidden');
      downloadQrBtn.classList.remove('hidden');
    }

    stopPreviewWatch();
    idleView.classList.add('hidden');
    activeView.classList.remove('hidden');

    const startCenter = latestPreviewLoc ? [latestPreviewLoc.lat, latestPreviewLoc.lng] : [20.5937, 78.9629];
    const startZoom = latestPreviewLoc ? 16 : 4;
    if (!activeMap) {
      activeMap = createLiveMap('activeMap', { initialCenter: startCenter, initialZoom: startZoom });
    } else {
      activeMap.resetView();
    }
    if (latestPreviewLoc) {
      activeMap.updateLocation(latestPreviewLoc, { follow: true });
    }
    setTimeout(() => activeMap.map.invalidateSize(), 50);

    setActiveBadge('warn', 'Waiting');
    activeSubStatus.textContent = 'Acquiring GPS fix...';
    activeCoordsText.textContent = 'Acquiring coordinates...';
    activeAccuracyText.textContent = 'Waiting for first GPS update';

    countdownTimer.textContent = formatCountdown(session.expiresAt);
    countdownHandle = setInterval(() => {
      if (!activeSession) return;
      if (Date.now() >= activeSession.expiresAt) {
        cleanupLocalSharing();
        showIdleError('Your private share link expired.');
        return;
      }
      countdownTimer.textContent = formatCountdown(activeSession.expiresAt);
    }, 1000);

    await requestWakeLock();
    connectSenderWs(session.token, session.secret);
    startGeolocationWatch();

    keepAliveHandle = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 240_000);
  } catch (err) {
    showIdleError(err.message || 'Could not start sharing.');
    cleanupLocalSharing();
  } finally {
    startBtn.disabled = false;
  }
}

startBtn.addEventListener('click', startSharing);
stopBtn.addEventListener('click', stopSharing);
maxStopBtn.addEventListener('click', stopSharing);
retryGpsBtn.addEventListener('click', startGeolocationWatch);

function setMapMaximized(cardEl, btnEl, mapWrapper, maximized) {
  cardEl.classList.toggle('is-maximized', maximized);
  document.body.classList.toggle('map-maximized', maximized);
  btnEl.innerHTML = maximized ? MINIMIZE_SVG : MAXIMIZE_SVG;
  const label = maximized ? 'Minimize map' : 'Maximize map';
  btnEl.setAttribute('aria-label', label);
  btnEl.setAttribute('title', label);
  btnEl.setAttribute('aria-expanded', String(maximized));

  if (mapWrapper) {
    setTimeout(() => {
      mapWrapper.map.invalidateSize();
      if (latestPreviewLoc) {
        mapWrapper.map.panTo([latestPreviewLoc.lat, latestPreviewLoc.lng], { animate: false });
      }
    }, 50);
  }
}

idleExpandBtn.innerHTML = MAXIMIZE_SVG;
activeExpandBtn.innerHTML = MAXIMIZE_SVG;

idleExpandBtn.addEventListener('click', () => {
  setMapMaximized(idleMapCard, idleExpandBtn, idleMap, !idleMapCard.classList.contains('is-maximized'));
});

activeExpandBtn.addEventListener('click', () => {
  setMapMaximized(activeMapCard, activeExpandBtn, activeMap, !activeMapCard.classList.contains('is-maximized'));
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (idleMapCard.classList.contains('is-maximized')) {
    setMapMaximized(idleMapCard, idleExpandBtn, idleMap, false);
  }
  if (activeMapCard.classList.contains('is-maximized')) {
    setMapMaximized(activeMapCard, activeExpandBtn, activeMap, false);
  }
});

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-map-action]');
  if (!btn) return;
  const action = btn.dataset.mapAction;
  const wrapper = btn.dataset.target === 'active' ? activeMap : idleMap;
  if (!wrapper) return;

  if (action === 'zoom-in') wrapper.map.zoomIn();
  if (action === 'zoom-out') wrapper.map.zoomOut();
  if (action === 'recenter' && latestPreviewLoc) {
    wrapper.map.setView([latestPreviewLoc.lat, latestPreviewLoc.lng], Math.max(wrapper.map.getZoom(), 16), {
      animate: true
    });
  }
});

copyBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(shareUrlInput.value);
    copyLabel.textContent = 'Copied';
    setTimeout(() => {
      copyLabel.textContent = 'Copy Link';
    }, 1800);
  } catch {
    shareUrlInput.select();
  }
});

downloadQrBtn.addEventListener('click', () => {
  if (!latestQrSvg) return;
  const blob = new Blob([latestQrSvg], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'livepin-qr.svg';
  a.click();
  URL.revokeObjectURL(url);
});

nativeShareBtn.addEventListener('click', async () => {
  if (!activeSession || typeof navigator.share !== 'function') return;
  try {
    await navigator.share({
      title: 'LivePin — Live Location',
      text: 'Watch my live location:',
      url: shareUrlInput.value
    });
  } catch {
    // User cancelled share sheet.
  }
});
