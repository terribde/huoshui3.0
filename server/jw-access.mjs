import { randomBytes } from 'node:crypto';
import express from 'express';

const ENTRY_PATHS = new Map([['dashboard', '/dashboard'], ['selection', '/selection']]);
const ACCESS_COOKIE = '__Host-huoshui_jw';
const COOKIE_OPTIONS = { path: '/', httpOnly: true, secure: true, sameSite: 'lax' };
const PRICE = 200;
const TICKET_TTL = 60_000;
const ACCESS_TTL = 60 * 60_000;
const MAX_GRANTS = 4096;

function httpsOrigin(value) {
  if (!value) return undefined;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value) throw new Error('Expected an HTTPS origin without a path');
  return url;
}

function readAccessCookie(req) {
  return req.get('cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(`${ACCESS_COOKIE}=`))?.slice(ACCESS_COOKIE.length + 1);
}

// Read the session claim only after Supabase Auth has verified the bearer token.
function authSession(req) {
  try {
    const claims = JSON.parse(Buffer.from(req.get('authorization').split('.')[1], 'base64url'));
    if (claims.sub === req.user.id && typeof claims.session_id === 'string'
      && Number.isSafeInteger(claims.exp) && claims.exp * 1000 > Date.now()) {
      return { userId: req.user.id, sessionId: claims.session_id, tokenExpiresAt: claims.exp * 1000 };
    }
  } catch { /* Missing or invalid claims are handled as an expired login. */ }
  return null;
}

export function createJwAccess({ site, gateway, upstream }) {
  if (!site || !gateway || !upstream) return undefined;
  return { site: httpsOrigin(site), gateway: httpsOrigin(gateway), upstream: new URL(upstream) };
}

export function mountJwAccess(app, config, { authenticate, asyncRoute, fetcher = fetch }) {
  const tickets = new Map();
  const sessions = new Map();
  const unavailable = res => res.status(503).json({ message: '教务助手暂不可用，请稍后重试。' });
  const isGateway = req => config && req.get('host') === config.gateway.host;
  const entryPage = target => new URL(`/?jw=${target}`, config.site).href;
  const token = () => randomBytes(32).toString('base64url');

  async function responds(url, status) {
    try {
      const response = await fetcher(url, {
        redirect: 'manual', signal: AbortSignal.timeout(2500), cache: 'no-store',
      });
      await response.body?.cancel();
      return response.status === status;
    } catch { return false; }
  }

  app.post('/api/jw/entry', asyncRoute(async (req, res) => {
    if (!config) return unavailable(res);
    if (req.get('origin') !== config.site.origin) return res.sendStatus(403);
    const { target, unlock } = req.body;
    if (!ENTRY_PATHS.has(target) || typeof unlock !== 'boolean') return res.sendStatus(400);
    await authenticate(req);
    const identity = authSession(req);
    if (!identity) return res.sendStatus(401);

    const profile = await req.db.from('user_profiles').select('points,jw_assistant_unlocked_at')
      .eq('id', req.user.id).maybeSingle();
    if (profile.error || !Number.isSafeInteger(profile.data?.points)) return unavailable(res);
    let { points, jw_assistant_unlocked_at: unlockedAt } = profile.data;
    const locked = () => res.json({ data: { status: 'locked', points, price: PRICE } });
    if (!unlockedAt && (!unlock || points < PRICE)) return locked();

    if (!await responds(new URL('/_huoshui/ready', config.gateway), 204)) return unavailable(res);
    const now = Date.now();
    for (const grants of [tickets, sessions]) {
      for (const [key, grant] of grants) {
        if (grant.expires <= now) grants.delete(key);
      }
    }
    if (tickets.size + sessions.size >= MAX_GRANTS) return unavailable(res);

    if (!unlockedAt) {
      const rule = await req.db.from('point_rules').select('points_delta,is_active')
        .eq('action_code', 'jw_assistant_unlock').maybeSingle();
      if (rule.error || !rule.data?.is_active || rule.data.points_delta !== -PRICE) return unavailable(res);
      const result = await req.db.rpc('unlock_jw_assistant');
      if (result.error?.message?.includes('insufficient points')) {
        const latest = await req.db.from('user_profiles').select('points').eq('id', req.user.id).maybeSingle();
        if (latest.error || !Number.isSafeInteger(latest.data?.points)) return unavailable(res);
        points = latest.data.points;
        return locked();
      }
      if (result.error || !result.data?.unlocked_at || !Number.isSafeInteger(result.data.points)) return unavailable(res);
      points = result.data.points;
    }

    const ticket = token();
    tickets.set(ticket, { ...identity, target, expires: Math.min(Date.now() + TICKET_TTL, identity.tokenExpiresAt) });
    res.json({ data: { status: 'ready', points, ticket, action: new URL('/_huoshui/entry', config.gateway).href } });
  }));

  app.post('/api/jw/logout', asyncRoute(async (req, res) => {
    if (!config) return res.sendStatus(204);
    if (req.get('origin') !== config.site.origin) return res.sendStatus(403);
    await authenticate(req);
    const identity = authSession(req);
    if (identity) {
      for (const grants of [tickets, sessions]) {
        for (const [key, grant] of grants) {
          if (grant.userId === identity.userId && grant.sessionId === identity.sessionId) grants.delete(key);
        }
      }
    }
    res.sendStatus(204);
  }));

  app.get('/api/jw/gateway/ready', asyncRoute(async (req, res) => {
    if (!isGateway(req)) return res.sendStatus(404);
    const ready = await responds(new URL('/login', config.upstream), 200);
    return res.sendStatus(ready ? 204 : 503);
  }));

  app.post('/api/jw/gateway/entry', express.urlencoded({ extended: false }), (req, res) => {
    if (!isGateway(req) || req.get('origin') !== config.site.origin) return res.sendStatus(403);
    const ticket = req.body.ticket;
    const grant = tickets.get(ticket);
    tickets.delete(ticket);
    const now = Date.now();
    if (!grant || grant.expires <= now) return res.redirect(303, entryPage(grant?.target ?? 'dashboard'));

    const previousKey = readAccessCookie(req);
    const previous = sessions.get(previousKey);
    // A new account must start a new school login on a shared browser.
    if (previous?.userId !== grant.userId || previous.expires <= now) {
      for (const name of ['swjtu_session', 'swjtu_cas', 'swjtu_wechat']) res.clearCookie(name, COOKIE_OPTIONS);
    }
    sessions.delete(previousKey);
    const key = token();
    const expires = Math.min(now + ACCESS_TTL, grant.tokenExpiresAt);
    sessions.set(key, { userId: grant.userId, sessionId: grant.sessionId, expires });
    res.cookie(ACCESS_COOKIE, key, { ...COOKIE_OPTIONS, maxAge: expires - now });
    res.redirect(303, ENTRY_PATHS.get(grant.target));
  });

  app.get('/api/jw/gateway/auth', (req, res) => {
    if (!isGateway(req)) return res.sendStatus(403);
    const origin = req.get('origin');
    if (origin && origin !== config.gateway.origin) return res.sendStatus(403);
    const key = readAccessCookie(req);
    const session = sessions.get(key);
    if (session?.expires > Date.now()) return res.sendStatus(204);
    sessions.delete(key);
    res.sendStatus(401);
  });
}
