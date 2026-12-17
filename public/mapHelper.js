const OSM_TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export function getSavedTheme() {
  try {
    const saved = localStorage.getItem('livepin-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage errors.
  }
  return 'light';
}

export function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem('livepin-theme', theme);
  } catch {
    // Ignore storage errors.
  }
}

export function createLiveMap(
  containerId,
  { initialCenter = [37.7858, -122.4064], initialZoom = 13, showDefaultZoom = false } = {}
) {
  const map = L.map(containerId, { zoomControl: showDefaultZoom }).setView(initialCenter, initialZoom);

  L.tileLayer(OSM_TILES, {
    maxZoom: 19,
    attribution: TILE_ATTR
  }).addTo(map);

  const pinIcon = L.divIcon({
    className: 'live-pin-wrapper',
    html: '<div class="live-beacon"><span class="live-beacon-ring"></span><span class="live-beacon-dot"></span></div>',
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });

  let marker = null;
  let accuracyCircle = null;
  let trailLine = null;
  let viewerMarker = null;
  let viewerAccuracy = null;
  let hasCenteredOnce = false;

  const viewerIcon = L.divIcon({
    className: 'viewer-pin-wrapper',
    html: '<div class="viewer-beacon" title="Your location"><span class="viewer-beacon-halo"></span><span class="viewer-beacon-dot"></span></div>',
    iconSize: [20, 20],
    iconAnchor: [10, 10]
  });

  function getLiveColor() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? '#62DF7D' : '#006E2D';
  }

  function updateLocation(loc, { follow = true, trail = null } = {}) {
    if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return;
    const latLng = [loc.lat, loc.lng];
    const color = getLiveColor();

    if (!marker) {
      marker = L.marker(latLng, { icon: pinIcon }).addTo(map);
    } else {
      marker.setLatLng(latLng);
    }

    if (typeof loc.accuracy === 'number' && loc.accuracy > 0) {
      if (!accuracyCircle) {
        accuracyCircle = L.circle(latLng, {
          radius: loc.accuracy,
          color,
          fillColor: color,
          fillOpacity: 0.11,
          weight: 1.4
        }).addTo(map);
      } else {
        accuracyCircle.setLatLng(latLng);
        accuracyCircle.setRadius(loc.accuracy);
        accuracyCircle.setStyle({ color, fillColor: color });
      }
    }

    if (Array.isArray(trail) && trail.length > 0) {
      if (!trailLine) {
        trailLine = L.polyline(trail, {
          color,
          weight: 3.5,
          opacity: 0.55,
          dashArray: '6 7'
        }).addTo(map);
      } else {
        trailLine.setLatLngs(trail);
        trailLine.setStyle({ color });
      }
    }

    if (!hasCenteredOnce) {
      map.setView(latLng, 16);
      hasCenteredOnce = true;
    } else if (follow) {
      map.panTo(latLng, { animate: true });
    }
  }

  function updateViewerLocation(loc) {
    if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return;
    const latLng = [loc.lat, loc.lng];

    if (!viewerMarker) {
      viewerMarker = L.marker(latLng, { icon: viewerIcon, zIndexOffset: -50 }).addTo(map);
      viewerMarker.bindTooltip('You', { direction: 'top', offset: [0, -10] });
    } else {
      viewerMarker.setLatLng(latLng);
    }

    if (typeof loc.accuracy === 'number' && loc.accuracy > 0) {
      if (!viewerAccuracy) {
        viewerAccuracy = L.circle(latLng, {
          radius: loc.accuracy,
          color: '#2563EB',
          fillColor: '#2563EB',
          fillOpacity: 0.08,
          weight: 1
        }).addTo(map);
      } else {
        viewerAccuracy.setLatLng(latLng);
        viewerAccuracy.setRadius(loc.accuracy);
      }
    }
  }

  function fitBoth() {
    if (!marker || !viewerMarker) return false;
    const bounds = L.latLngBounds([marker.getLatLng(), viewerMarker.getLatLng()]);
    map.fitBounds(bounds, { padding: [70, 70], maxZoom: 16, animate: true });
    return true;
  }

  function syncThemeColors() {
    const color = getLiveColor();
    if (accuracyCircle) accuracyCircle.setStyle({ color, fillColor: color });
    if (trailLine) trailLine.setStyle({ color });
  }

  function resetView() {
    hasCenteredOnce = false;
  }

  return { map, updateLocation, updateViewerLocation, fitBoth, syncThemeColors, resetView };
}

export function formatCountdown(expiresAt) {
  const diff = Math.max(0, expiresAt - Date.now());
  const totalSec = Math.floor(diff / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCoords(lat, lng) {
  if (typeof lat !== 'number' || typeof lng !== 'number') return 'Waiting for fix';
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lng).toFixed(4)}° ${lngDir}`;
}

export function distanceMeters(a, b) {
  if (!a || !b || typeof a.lat !== 'number' || typeof b.lat !== 'number') return null;
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatDistance(meters) {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} m away`;
  return `${(meters / 1000).toFixed(1)} km away`;
}
