import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';

// Set storage before importing any application modules. This also leaves real
// user data completely untouched when running the suite locally.
const storage = await mkdtemp(path.join(tmpdir(), 'bokebox-auth-'));
process.env.STORAGE_DIR = storage;
const { apiRoutes } = await import('../src/routes/api.js');
const { mcpProtocolRoutes } = await import('../src/routes/mcp.js');
const { initDatabase } = await import('../src/db/sqlite.js');
const { markSetupCompleted, setAiConfig, setAuthAccount, setGuestHomePublic } =
  await import('../src/services/settings/index.js');
const { hashPassword } = await import('../src/services/auth/authService.js');

test('API authentication is scoped to matched routes and preserves public flows', async (t) => {
  const db = initDatabase();
  const app = Fastify();
  // Simulate a divergence between request metadata and the selected handler
  // without constructing a network request or using a privileged endpoint.
  app.addHook('onRequest', async (req) => {
    if (req.headers['x-test-route-metadata'] === 'fixture') req.raw.url = '/fixture';
  });
  await app.register(cors, { origin: true });
  await app.register(multipart);
  app.get('/', async () => ({ ok: true }));
  await app.register(apiRoutes, { prefix: '/api' });
  await app.register(mcpProtocolRoutes);
  t.after(async () => {
    await app.close();
    db.close();
    await rm(storage, { recursive: true, force: true });
  });
  await app.ready();

  await t.test('before initialization: only intended setup routes are public', async () => {
    assert.equal((await app.inject('/')).statusCode, 200);
    assert.equal((await app.inject('/api/setup/status')).statusCode, 200);
    assert.equal((await app.inject('/api/asr-plugins')).statusCode, 200);
    assert.equal((await app.inject('/api/tts-plugins')).statusCode, 200);
    assert.equal((await app.inject('/api/jobs')).statusCode, 503);
  });

  markSetupCompleted();
  setAiConfig({ ttsProvider: 'edge' });
  const now = new Date().toISOString();
  setAuthAccount({ username: 'fixture-user', passwordHash: hashPassword('fixture-password'), createdAt: now, updatedAt: now });
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'fixture-user', password: 'fixture-password' } });
  assert.equal(login.statusCode, 200, login.body);
  const token: string = login.json().token;
  assert.ok(token);
  const headers = { authorization: `Bearer ${token}` };
  await t.test('private browsing: protected routes require a session', async () => {
    assert.equal((await app.inject('/api/jobs')).statusCode, 401);
    assert.equal((await app.inject({ url: '/api/jobs', headers: { 'x-test-route-metadata': 'fixture' } })).statusCode, 401);
    assert.equal((await app.inject('/api/listen/library')).statusCode, 401);
    assert.equal((await app.inject('/api/settings/access')).statusCode, 401);
    assert.equal((await app.inject('/api/source-plugins')).statusCode, 401);
    assert.equal((await app.inject('/api/setup/status')).statusCode, 200);
    const health = await app.inject('/api/health');
    assert.equal(health.statusCode, 200, health.body);
    assert.equal((await app.inject({ method: 'POST', url: '/api/auth/logout' })).statusCode, 200);
    assert.equal((await app.inject({ url: '/api/jobs', headers })).statusCode, 200);
    assert.equal((await app.inject({ url: '/api/jobs', headers: { cookie: `pb_session=${token}` } })).statusCode, 200);
    assert.equal((await app.inject('/mcp')).statusCode, 401);
    assert.equal((await app.inject({ method: 'OPTIONS', url: '/api/jobs', headers: { origin: 'https://example.test', 'access-control-request-method': 'GET' } })).statusCode, 204);
    assert.equal((await app.inject('/')).statusCode, 200);
  });

  setGuestHomePublic(true);
  await t.test('guest mode: public reads only, management remains protected', async () => {
    assert.equal((await app.inject('/api/listen/library?limit=1')).statusCode, 200);
    assert.equal((await app.inject('/api/listen/albums')).statusCode, 200);
    assert.equal((await app.inject({ method: 'HEAD', url: '/api/listen/library' })).statusCode, 200);
    assert.equal((await app.inject('/api/listen/fixture')).statusCode, 404);
    assert.equal((await app.inject('/api/jobs/fixture/audio')).statusCode, 404);
    assert.equal((await app.inject('/api/listen/history')).statusCode, 401);
    assert.equal((await app.inject('/api/listen/progress')).statusCode, 401);
    assert.equal((await app.inject('/api/jobs')).statusCode, 401);
    assert.equal((await app.inject({ method: 'POST', url: '/api/listen/fixture/progress' })).statusCode, 401);
    assert.equal((await app.inject({ url: '/api/jobs', headers })).statusCode, 200);
  });
});
