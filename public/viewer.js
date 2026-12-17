import {
  createLiveMap,
  formatCountdown,
  formatCoords,
  distanceMeters,
  formatDistance,
  getSavedTheme,
  applyTheme
} from '/mapHelper.js';

const SUN_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const MOON_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';

const sharerNameEl = document.getElementById('sharerName');
const statusBadge = document.getElementById('statusBadge');
const statusText = document.getElementById('statusText');
const lastUpdatedTop = document.getElementById('lastUpdatedTop');
const mobileCoordsText = document.getElementById('mobileCoordsText');

const followBtn = document.getElementById('followBtn');
const followLabel = document.getElementById('followLabel');
const mobileFollowBtn = document.getElementById('mobileFollowBtn');
const mobileFollowLabel = document.getElementById('mobileFollowLabel');
const themeBtn = document.getElementById('themeBtn');
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');
const recenterBtn = document.getElementById('recenterBtn');
const fitBothBtn = document.getElementById('fitBothBtn');

const metricSpeed = document.getElementById('metricSpeed');
const metricAccuracy = document.getElementById('metricAccuracy');
const metricUpdated = document.getElementById('metricUpdated');
const viewerCountdown = document.getElementById('viewerCountdown');

const endedOverlay = document.getElementById('endedOverlay');
const endedBadge = document.getElementById('endedBadge');
const endedBadgeText = document.getElementById('endedBadgeText');
const endedTitle = document.getElementById('endedTitle');
const endedDesc = document.getElementById('endedDesc');

const token = location.pathname.split('/').filter(Boolean).pop();

let currentTheme = getSavedTheme();
applyTheme(currentTheme);
themeBtn.innerHTML = currentTheme === 'dark' ? SUN_SVG : MOON_SVG;

const { map, updateLocation, updateViewerLocation, fitBoth, syncThemeColors } = createLiveMap('map', {
  initialCenter: [37.7858, -122.4064],
  initialZoom: 13,
  showDefaultZoom: false
});

themeBtn.addEventListener('click', () => {
  currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
  applyTheme(currentTheme);
  themeBtn.innerHTML = currentTheme === 'dark' ? SUN_SVG : MOON_SVG;
  syncThemeColors();
});

let followPin = true;
let sessionEnded = false;
let expiresAt = null;
let lastUpdatedAt = null;
let lastLocation = null;
let viewerLocation = null;
let sharerDisplayName = 'Someone';
const trail = [];

function setFollow(enabled) {
  followPin = enabled;
  followBtn.setAttribute('aria-pressed', String(enabled));
  mobileFollowBtn.setAttribute('aria-pressed', String(enabled));
  const text = enabled ? 'Following Pin' : 'Follow Pin';
  followLabel.textContent = text;
  mobileFollowLabel.textContent = text;
  if (enabled && lastLocation) {
    map.panTo([lastLocation.lat, lastLocation.lng], { animate: true });
  }
}

followBtn.addEventListener('click', () => setFollow(!followPin));
mobileFollowBtn.addEventListener('click', () => setFollow(!followPin));
map.on('dragstart', () => {
  if (followPin) setFollow(false);
});

zoomInBtn.addEventListener('click', () => map.zoomIn());
zoomOutBtn.addEventListener('click', () => map.zoomOut());
recenterBtn.addEventListener('click', () => {
  setFollow(true);
  if (lastLocation) {
    map.setView([lastLocation.lat, lastLocation.lng], Math.max(map.getZoom(), 16), { animate: true });
  }
});

fitBothBtn.addEventListener('click', () => {
  setFollow(false);
  fitBoth();
});

function setStatus(kind, label) {
  statusBadge.classList.remove('live', 'warn', 'error', 'neutral');
  statusBadge.classList.add(kind);
  statusText.textContent = label;
}

function formatAgo(ts) {
  if (!ts) return 'Waiting for GPS';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 3) return 'Updated just now';
  if (sec < 60) return `Updated ${sec}s ago`;
  const min = Math.floor(sec / 60);
  return `Updated ${min}m ago`;
}

function showEnded(reason) {
  sessionEnded = true;
  if (reason === 'stopped') {
    setStatus('neutral', 'Ended');
    endedBadge.className = 'status-badge neutral';
    endedBadgeText.textContent = 'Ended';
    endedTitle.textContent = 'Sharing stopped';
    endedDesc.textContent = `${sharerDisplayName} ended this live location session. Coordinates are no longer available.`;
  } else {
    setStatus('error', 'Expired');
    endedBadge.className = 'status-badge error';
    endedBadgeText.textContent = 'Expired';
    endedTitle.textContent = 'Link expired';
    endedDesc.textContent =
      'This private link reached its scheduled duration and has been permanently deactivated.';
  }
  viewerCountdown.textContent = '00:00';
  lastUpdatedTop.textContent = `${endedTitle.textContent} · LivePin`;
  endedOverlay.classList.remove('hidden');
}

function updateTopSubtitle() {
  if (!lastUpdatedAt || sessionEnded) return;
  const dist = viewerLocation && lastLocation ? formatDistance(distanceMeters(viewerLocation, lastLocation)) : '';
  lastUpdatedTop.textContent = dist ? `${formatAgo(lastUpdatedAt)} · ${dist}` : `${formatAgo(lastUpdatedAt)} · LivePin`;
  if (dist) {
    mobileCoordsText.textContent = dist;
  } else if (lastLocation) {
    mobileCoordsText.textContent = formatCoords(lastLocation.lat, lastLocation.lng);
  }
}

function applyLocation(loc) {
  if (!loc) return;
  lastLocation = loc;
  lastUpdatedAt = loc.updatedAt || Date.now();
  trail.push([loc.lat, loc.lng]);
  if (trail.length > 30) trail.shift();

  updateLocation(loc, { follow: followPin, trail });
  if (viewerLocation) fitBothBtn.classList.remove('hidden');

  const kmh = typeof loc.speed === 'number' && loc.speed >= 0 ? Math.round(loc.speed * 3.6) : 0;
  metricSpeed.textContent = `${kmh} km/h`;
  metricAccuracy.textContent = typeof loc.accuracy === 'number' ? `±${Math.round(loc.accuracy)} m` : '--';
  metricUpdated.textContent = new Date(lastUpdatedAt).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit'
  });
  updateTopSubtitle();
}

function startViewerSelfLocation() {
  if (!('geolocation' in navigator)) return;
  navigator.geolocation.watchPosition(
    (pos) => {
      viewerLocation = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy
      };
      updateViewerLocation(viewerLocation);
      if (lastLocation) fitBothBtn.classList.remove('hidden');
      updateTopSubtitle();
    },
    () => {
      // Viewer declined or GPS unavailable; keep watching sharer normally.
    },
    {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 15000
    }
  );
}

setInterval(() => {
  if (lastUpdatedAt && !sessionEnded) {
    updateTopSubtitle();
  }
  if (expiresAt && !sessionEnded) {
    if (Date.now() >= expiresAt) {
      showEnded('expired');
    } else {
      viewerCountdown.textContent = formatCountdown(expiresAt);
    }
  }
}, 1000);

function connectViewer() {
  if (!token) {
    sharerNameEl.textContent = 'Invalid link';
    showEnded('expired');
    return;
  }

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws?role=viewer&token=${encodeURIComponent(token)}`);

  ws.addEventListener('open', () => {
    if (!lastLocation) {
      setStatus('warn', 'Waiting');
      lastUpdatedTop.textContent = 'Waiting for location · LivePin';
    }
  });

  ws.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }

    if (msg.type === 'init') {
      expiresAt = msg.expiresAt;
      sharerDisplayName = msg.name || 'Someone';
      sharerNameEl.textContent = sharerDisplayName;
      document.title = `LivePin — ${sharerDisplayName}`;
      viewerCountdown.textContent = formatCountdown(expiresAt);

      if (Array.isArray(msg.trail)) {
        trail.length = 0;
        trail.push(...msg.trail);
      }
      if (msg.location) {
        setStatus('live', 'LIVE');
        applyLocation(msg.location);
      } else {
        setStatus('warn', 'Waiting');
        lastUpdatedTop.textContent = 'Waiting for first GPS fix · LivePin';
      }
    } else if (msg.type === 'location') {
      setStatus('live', 'LIVE');
      applyLocation(msg.location);
    } else if (msg.type === 'ended') {
      showEnded(msg.reason);
    }
  });

  ws.addEventListener('close', () => {
    if (!sessionEnded) {
      setStatus('warn', 'Reconnecting');
      lastUpdatedTop.textContent = 'Reconnecting... · LivePin';
      setTimeout(connectViewer, 2000);
    }
  });
}

connectViewer();
startViewerSelfLocation();
