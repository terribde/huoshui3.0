import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import test from 'node:test';
import express from 'express';
import { createJwAccess, mountJwAccess } from '../jw-access.mjs';

const site = 'https://huoshui.test';
const gateway = 'https://jw.huoshui.test';
const config = createJwAccess({ site, gateway, upstream: 'http://127.0.0.1:3003' });

async function fixture(t, initialPoints) {
  const profile = { points: initialPoints, jw_assistant_unlocked_at: null };
  const claims = Buffer.from(JSON.stringify({
    sub: 'student', session_id: 'session', exp: Math.floor(Date.now() / 1000) + 600,
  })).toString('base64url');
  const authorization = `Bearer fixture.${claims}.fixture`;
  let charges = 0;
  let ready = true;
  const app = express();
  app.use(express.json());
  mountJwAccess(app, config, {
    asyncRoute: fn => (req, res, next) => fn(req, res).catch(next),
    async authenticate(req) {
      if (req.get('authorization') !== authorization) throw Object.assign(new Error('Sign in'), { status: 401 });
      req.user = { id: 'student' };
      req.db = {
        from(table) {
          const query = { select: () => query, eq: () => query,
            maybeSingle: async () => ({ data: table === 'point_rules' ? { points_delta: -200, is_active: true } : { ...profile } }) };
          return query;
        },
        async rpc(name) {
          assert.equal(name, 'unlock_jw_assistant');
          if (!profile.jw_assistant_unlocked_at) {
            charges++;
            profile.points -= 200;
            profile.jw_assistant_unlocked_at = '2026-12-07T00:00:00Z';
          }
          return { data: { unlocked_at: profile.jw_assistant_unlocked_at, points: profile.points } };
        },
      };
    },
    async fetcher(url) { return { status: ready ? (url.origin === gateway ? 204 : 200) : 503 }; },
  });
  app.use((error, _req, res, _next) => res.sendStatus(error.status ?? 500));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const request = (path, { body, ...init } = {}) => new Promise((resolve, reject) => {
    const req = httpRequest(`http://127.0.0.1:${server.address().port}/api/jw/${path}`, init, res => {
      const headers = new Headers();
      for (const [key, values] of Object.entries(res.headersDistinct)) {
        for (const value of values) headers.append(key, value);
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve(new Response(data || null, { status: res.statusCode, headers })));
    });
    req.on('error', reject);
    req.end(body?.toString());
  });
  return {
    request, authorization, charges: () => charges, stopUpstream: () => { ready = false; },
    enter: (unlock, target = 'selection', auth = authorization) => request('entry', {
      method: 'POST', headers: { origin: site, authorization: auth, 'content-type': 'application/json' },
      body: JSON.stringify({ unlock, target }),
    }),
    gatewayRequest: (path, init) => request(`gateway/${path}`, {
      ...init, headers: { host: config.gateway.host, ...init?.headers },
    }),
  };
}

test('confirmed unlock opens the requested page once and sign-out revokes access', async t => {
  const f = await fixture(t, 200);
  assert.equal((await f.enter(false, 'selection', '')).status, 401);
  assert.equal((await f.enter(true, 'https://other.test')).status, 400);
  assert.equal((await f.gatewayRequest('auth')).status, 401);
  assert.deepEqual((await (await f.enter(false)).json()).data, { status: 'locked', points: 200, price: 200 });
  assert.equal(f.charges(), 0);
  const { data } = await (await f.enter(true)).json();
  assert.equal(data.status, 'ready');
  assert.equal(data.points, 0);
  assert.equal(data.action, gateway + '/_huoshui/entry');
  assert.equal(f.charges(), 1);

  const handoff = () => f.gatewayRequest('entry', {
    method: 'POST', headers: { origin: site, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ticket: data.ticket }),
  });
  const first = await handoff();
  assert.equal(first.status, 303);
  assert.equal(first.headers.get('location'), '/selection');
  const cookies = first.headers.getSetCookie();
  assert.ok(cookies.find(value => value.startsWith('swjtu_session=;')));
  const access = cookies.find(value => value.startsWith('__Host-huoshui_jw='));
  assert.match(access, /HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await handoff()).headers.getSetCookie().length, 0);
  const cookie = access.split(';')[0];
  assert.equal((await f.gatewayRequest('auth', { headers: { cookie } })).status, 204);
  assert.equal((await f.gatewayRequest('auth', { headers: { cookie, origin: site } })).status, 403);
  assert.equal((await f.enter(false, 'dashboard')).status, 200);
  assert.equal(f.charges(), 1);

  assert.equal((await f.request('logout', { method: 'POST', headers: { origin: site, authorization: f.authorization } })).status, 204);
  assert.equal((await f.gatewayRequest('auth', { headers: { cookie } })).status, 401);
});

test('short balance or a stopped gateway cannot charge points', async t => {
  const low = await fixture(t, 199);
  assert.deepEqual((await (await low.enter(true)).json()).data, { status: 'locked', points: 199, price: 200 });
  assert.equal(low.charges(), 0);

  const funded = await fixture(t, 200);
  funded.stopUpstream();
  assert.equal((await funded.enter(true)).status, 503);
  assert.equal(funded.charges(), 0);
  assert.equal((await funded.gatewayRequest('ready')).status, 503);
});
