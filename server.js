import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

const ALLOWED_DURATIONS_MIN = new Set([15, 60, 480]);
const MAX_TRAIL_POINTS = 30;
const CLEANUP_INTERVAL_MS = 30_000;

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isValidCoord(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function createLiveLocationServer({ cleanupIntervalMs = CLEANUP_INTERVAL_MS } = {}) {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  const sessions = new Map();

  app.use(express.json());
  app.use(express.static(PUBLIC_DIR));

  function getActiveSession(token) {
    const session = sessions.get(token);
    if (!session) return null;
    if (Date.now() >= session.expiresAt) {
      terminateSession(token, 'expired');
      return null;
    }
    return session;
  }

  function terminateSession(token, reason) {
    const session = sessions.get(token);
    if (!session) return;
    for (const viewer of session.viewers) {
      sendJson(viewer, { type: 'ended', reason });
      viewer.close(1000, reason);
    }
    sessions.delete(token);
  }

  app.post('/api/sessions', (req, res) => {
    const rawDuration = Number(req.body?.durationMinutes);
    const durationMinutes = ALLOWED_DURATIONS_MIN.has(rawDuration) ? rawDuration : 60;
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const name = rawName ? rawName.slice(0, 40) : 'Someone';

    const token = crypto.randomBytes(16).toString('base64url');
    const secret = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    const expiresAt = now + durationMinutes * 60_000;

    sessions.set(token, {
      token,
      secret,
      name,
      createdAt: now,
      expiresAt,
      latest: null,
      trail: [],
      viewers: new Set()
    });

    res.status(201).json({ token, secret, name, expiresAt });
  });

  app.get('/api/sessions/:token', (req, res) => {
    const session = getActiveSession(req.params.token);
    if (!session) {
      return res.status(404).json({ error: 'Session not found or expired' });
    }
    return res.json({
      token: session.token,
      name: session.name,
      expiresAt: session.expiresAt,
      latest: session.latest,
      trail: session.trail
    });
  });

  app.delete('/api/sessions/:token', (req, res) => {
    const session = getActiveSession(req.params.token);
    if (!session) {
      return res.status(404).json({ error: 'Session not found or expired' });
    }
    const secret = req.get('x-share-secret') || req.body?.secret;
    if (!safeEqual(secret, session.secret)) {
      return res.status(403).json({ error: 'Invalid share secret' });
    }
    terminateSession(session.token, 'stopped');
    return res.json({ ok: true });
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, activeSessions: sessions.size });
  });

  app.get('/s/:token', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'viewer.html'));
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const role = url.searchParams.get('role');
    const token = url.searchParams.get('token');
    const secret = url.searchParams.get('secret');

    const session = token ? getActiveSession(token) : null;
    if (!session) {
      sendJson(ws, { type: 'ended', reason: 'expired' });
      ws.close(1000, 'Session not found or expired');
      return;
    }

    if (role === 'sender') {
      if (!safeEqual(secret, session.secret)) {
        ws.close(4003, 'Invalid share secret');
        return;
      }

      ws.on('message', (raw) => {
        const active = getActiveSession(token);
        if (!active) {
          sendJson(ws, { type: 'ended', reason: 'expired' });
          ws.close(1000, 'expired');
          return;
        }

        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }

        if (msg?.type !== 'update' || !isValidCoord(msg.lat, msg.lng)) return;

        const location = {
          lat: msg.lat,
          lng: msg.lng,
          accuracy: typeof msg.accuracy === 'number' && Number.isFinite(msg.accuracy) ? msg.accuracy : null,
          speed: typeof msg.speed === 'number' && Number.isFinite(msg.speed) ? msg.speed : null,
          heading: typeof msg.heading === 'number' && Number.isFinite(msg.heading) ? msg.heading : null,
          updatedAt: Date.now()
        };

        active.latest = location;
        active.trail.push([location.lat, location.lng]);
        if (active.trail.length > MAX_TRAIL_POINTS) {
          active.trail.shift();
        }

        for (const viewer of active.viewers) {
          sendJson(viewer, { type: 'location', location });
        }
      });
      return;
    }

    if (role === 'viewer') {
      session.viewers.add(ws);
      sendJson(ws, {
        type: 'init',
        name: session.name,
        expiresAt: session.expiresAt,
        location: session.latest,
        trail: session.trail
      });

      ws.on('close', () => {
        session.viewers.delete(ws);
      });
      return;
    }

    ws.close(4000, 'Invalid role');
  });

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [token, session] of sessions.entries()) {
      if (now >= session.expiresAt) {
        terminateSession(token, 'expired');
      }
    }
  }, cleanupIntervalMs);
  cleanupTimer.unref();

  return {
    app,
    server,
    wss,
    sessions,
    close: () =>
      new Promise((resolve) => {
        clearInterval(cleanupTimer);
        wss.close(() => server.close(resolve));
      })
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const { server } = createLiveLocationServer();
  server.listen(port, () => {
    console.log(`Live Location server running at http://localhost:${port}`);
  });
}
