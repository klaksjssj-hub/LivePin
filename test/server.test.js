import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createLiveLocationServer } from '../server.js';

function startTestServer() {
  const ctx = createLiveLocationServer({ cleanupIntervalMs: 60_000 });
  return new Promise((resolve) => {
    ctx.server.listen(0, '127.0.0.1', () => {
      const { port } = ctx.server.address();
      resolve({ ...ctx, baseUrl: `http://127.0.0.1:${port}`, wsUrl: `ws://127.0.0.1:${port}` });
    });
  });
}

function waitForMessage(ws) {
  return new Promise((resolve, reject) => {
    ws.once('message', (data) => resolve(JSON.parse(data.toString())));
    ws.once('error', reject);
  });
}

test('session lifecycle: create, broadcast location, reject wrong secret, and stop', async () => {
  const srv = await startTestServer();
  try {
    const createRes = await fetch(`${srv.baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Akshit', durationMinutes: 15 })
    });
    assert.equal(createRes.status, 201);
    const { token, secret, name } = await createRes.json();
    assert.equal(name, 'Akshit');
    assert.ok(token && secret);

    const viewerWs = new WebSocket(`${srv.wsUrl}/ws?role=viewer&token=${token}`);
    const initMsg = await waitForMessage(viewerWs);
    assert.equal(initMsg.type, 'init');
    assert.equal(initMsg.name, 'Akshit');
    assert.equal(initMsg.location, null);

    const senderWs = new WebSocket(`${srv.wsUrl}/ws?role=sender&token=${token}&secret=${secret}`);
    await new Promise((r) => senderWs.once('open', r));

    const nextViewerMsg = waitForMessage(viewerWs);
    senderWs.send(JSON.stringify({ type: 'update', lat: 28.6139, lng: 77.209, accuracy: 12, speed: 5 }));
    const locMsg = await nextViewerMsg;
    assert.equal(locMsg.type, 'location');
    assert.equal(locMsg.location.lat, 28.6139);
    assert.equal(locMsg.location.lng, 77.209);
    assert.equal(locMsg.location.accuracy, 12);

    const badDelete = await fetch(`${srv.baseUrl}/api/sessions/${token}`, {
      method: 'DELETE',
      headers: { 'x-share-secret': 'wrong-secret' }
    });
    assert.equal(badDelete.status, 403);

    const endedPromise = waitForMessage(viewerWs);
    const okDelete = await fetch(`${srv.baseUrl}/api/sessions/${token}`, {
      method: 'DELETE',
      headers: { 'x-share-secret': secret }
    });
    assert.equal(okDelete.status, 200);
    const endedMsg = await endedPromise;
    assert.equal(endedMsg.type, 'ended');
    assert.equal(endedMsg.reason, 'stopped');

    const afterGet = await fetch(`${srv.baseUrl}/api/sessions/${token}`);
    assert.equal(afterGet.status, 404);

    senderWs.close();
    viewerWs.close();
  } finally {
    await srv.close();
  }
});

test('expired session returns 404', async () => {
  const srv = await startTestServer();
  try {
    const createRes = await fetch(`${srv.baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationMinutes: 15 })
    });
    const { token } = await createRes.json();
    srv.sessions.get(token).expiresAt = Date.now() - 1000;

    const getRes = await fetch(`${srv.baseUrl}/api/sessions/${token}`);
    assert.equal(getRes.status, 404);
  } finally {
    await srv.close();
  }
});
