import { createServer } from 'node:http';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { CATEGORIES as categories, NOMINEES } from '../src/app/ballot-data.ts';
const initial = () => ({
  config: { winners: {}, locked: false, show: '99th Academy Awards (2027)' },
  ballots: {},
  redeemed: {},
});
const newState = () => ({ version: 1, defaultEventId: 'default', events: { default: initial() } });
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const normalize = (value) =>
  ` ${value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
const cookieValue = (req, name) =>
  (req.headers.cookie || '')
    .split('; ')
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
const fail = (status, message) => Object.assign(new Error(message), { status });

export function createApp({ dataDir, staticDir, secureCookies = false }) {
  const relativeData = path.relative(path.resolve(staticDir), path.resolve(dataDir));
  if (
    !relativeData ||
    (!relativeData.startsWith('..' + path.sep) &&
      relativeData !== '..' &&
      !path.isAbsolute(relativeData))
  )
    throw new Error('DATA_DIR must be outside the public directory.');
  const file = path.join(dataDir, 'event.json');
  const sessions = new Map();
  let queue = Promise.resolve();
  let state;
  const initialize = async () => {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    let contents;
    try {
      contents = await readFile(file, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      state = newState();
      await persist(state);
      return;
    }
    const parsed = JSON.parse(contents);
    if (!object(parsed)) throw new Error('Invalid event data structure.');
    if (parsed.version === undefined) {
      if (!object(parsed.config) || !object(parsed.ballots) || !object(parsed.redeemed))
        throw new Error('Invalid legacy event data structure.');
      const backup = path.join(dataDir, 'event.legacy.json');
      try {
        await writeFile(backup, contents, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST' || (await readFile(backup, 'utf8')) !== contents) throw error;
      }
      state = { version: 1, defaultEventId: 'default', events: { default: parsed } };
      await persist(state);
    } else {
      if (
        parsed.version !== 1 ||
        !object(parsed.events) ||
        typeof parsed.defaultEventId !== 'string' ||
        !Object.hasOwn(parsed.events, parsed.defaultEventId) ||
        Object.entries(parsed.events).some(
          ([id, event]) =>
            !/^(default|[a-f0-9]{32})$/.test(id) ||
            !object(event) ||
            !object(event.config) ||
            !object(event.ballots) ||
            !object(event.redeemed),
        )
      )
        throw new Error('Unsupported or invalid event data structure.');
      state = parsed;
    }
  };
  const persist = async (next) => {
    const temp = path.join(dataDir, `.event-${randomBytes(12).toString('hex')}.tmp`);
    try {
      await writeFile(temp, JSON.stringify(next, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
        flag: 'wx',
      });
      for (let attempt = 0; ; attempt++) {
        try {
          await rename(temp, file);
          break;
        } catch (error) {
          if (
            process.platform !== 'win32' ||
            !['EPERM', 'EBUSY', 'EACCES'].includes(error.code) ||
            attempt >= 7
          )
            throw error;
          await delay(Math.min(25 * 2 ** attempt, 400));
        }
      }
    } finally {
      await rm(temp, { force: true });
    }
  };
  const mutate = (operation) => {
    const task = queue.then(async () => {
      const next = structuredClone(state);
      const result = operation(next);
      await persist(next);
      state = next;
      return result;
    });
    queue = task.catch(() => {});
    return task;
  };
  const authenticated = (req) => {
    const token = cookieValue(req, 'staff');
    const expires = token && sessions.get(hash(token));
    if (!expires || expires < Date.now()) {
      if (token) sessions.delete(hash(token));
      return false;
    }
    return true;
  };
  const guestId = (req) => {
    const token = cookieValue(req, 'guest');
    if (!token || !/^[a-f0-9]{64}$/.test(token))
      throw fail(401, 'Guest session is missing. Reload the page.');
    return hash(token);
  };
  const cookie = (name, value, maxAge) =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;
  const response = (res, status, data, headers = {}) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    });
    res.end(JSON.stringify(data));
  };
  const body = async (req) => {
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
      throw fail(415, 'Expected JSON.');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 65536) throw fail(413, 'Request too large.');
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw fail(400, 'Invalid JSON.');
    }
  };
  const validOrigin = (req) => {
    const origin = req.headers.origin;
    if (!origin) return false;
    try {
      return new URL(origin).host === req.headers.host;
    } catch {
      return false;
    }
  };
  const staffOnly = (req) => {
    if (!authenticated(req)) throw fail(403, 'Staff sign-in required.');
  };
  const getEvent = (data, id) => {
    if (typeof id !== 'string' || !Object.hasOwn(data.events, id))
      throw fail(404, 'Ceremony not found.');
    return data.events[id];
  };
  const eventList = (data) =>
    Object.entries(data.events).map(([id, event]) => ({
      id,
      name: event.config.show,
    }));
  const eventName = (value) => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 200)
      throw fail(400, 'Enter a ceremony name of up to 200 characters.');
    return value.trim();
  };
  const checkConfig = (value) => {
    if (
      !value ||
      typeof value !== 'object' ||
      typeof value.locked !== 'boolean' ||
      typeof value.show !== 'string' ||
      !value.show.trim() ||
      value.show.trim().length > 200 ||
      !value.winners ||
      typeof value.winners !== 'object' ||
      Array.isArray(value.winners) ||
      Object.entries(value.winners).some(
        ([cat, winner]) =>
          !categories.includes(cat) || typeof winner !== 'string' || winner.length > 300,
      )
    )
      throw fail(400, 'Invalid event settings.');
    return { locked: value.locked, show: value.show.trim(), winners: value.winners };
  };
  const checkBallot = (value) => {
    if (
      !value ||
      typeof value.name !== 'string' ||
      !value.name.trim() ||
      value.name.length > 200 ||
      typeof value.email !== 'string' ||
      value.email.length > 254 ||
      !/^\S+@\S+\.\S+$/.test(value.email.trim()) ||
      !Array.isArray(value.picks) ||
      value.picks.length < 1 ||
      value.picks.length > categories.length
    )
      throw fail(400, 'Invalid name, email or picks.');
    const seen = new Set();
    const picks = value.picks.map((p) => {
      if (
        !p ||
        !categories.includes(p.cat) ||
        seen.has(p.cat) ||
        typeof p.pick !== 'string' ||
        !NOMINEES[p.cat].includes(p.pick) ||
        !Number.isSafeInteger(p.bet) ||
        p.bet < 1 ||
        p.bet > 100000
      )
        throw fail(400, 'Invalid ballot pick or bet.');
      seen.add(p.cat);
      return { cat: p.cat, pick: p.pick, bet: p.bet };
    });
    return { name: value.name.trim(), email: value.email.trim(), picks };
  };
  const totals = (ballot, winners) => {
    let donate = 0,
      won = 0;
    for (const p of ballot.picks) {
      const w = winners[p.cat];
      if (!w) continue;
      if (
        w
          .split('/')
          .some((part) => normalize(part).trim() && normalize(p.pick).includes(normalize(part)))
      )
        won += p.bet;
      else donate += p.bet;
    }
    return { donate, tickets: Math.floor(won / 5) };
  };
  const startStaffSession = (res) => {
    for (const [id, expiry] of sessions) if (expiry < Date.now()) sessions.delete(id);
    const token = randomBytes(32).toString('hex');
    sessions.set(hash(token), Date.now() + 8 * 60 * 60 * 1000);
    return response(res, 200, { ok: true }, { 'Set-Cookie': cookie('staff', token, 8 * 60 * 60) });
  };
  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw fail(405, 'Method not allowed.');
      const relative =
        url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
      const target = path.resolve(staticDir, relative);
      if (!target.startsWith(path.resolve(staticDir) + path.sep)) throw fail(404, 'Not found.');
      const types = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.woff2': 'font/woff2',
        '.woff': 'font/woff',
        '.ico': 'image/x-icon',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
      };
      const contentType = types[path.extname(target)];
      if (!contentType) throw fail(404, 'Not found.');
      try {
        const data = await readFile(target);
        res.writeHead(200, { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff' });
        res.end(req.method === 'HEAD' ? undefined : data);
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'EISDIR') throw fail(404, 'Not found.');
        throw error;
      }
      return;
    }
    if (req.method !== 'GET' && !validOrigin(req)) throw fail(403, 'Invalid request origin.');
    if (req.method === 'GET' && url.pathname === '/api/session') {
      let token = cookieValue(req, 'guest');
      const headers = {};
      if (!token || !/^[a-f0-9]{64}$/.test(token)) {
        token = randomBytes(32).toString('hex');
        headers['Set-Cookie'] = cookie('guest', token, 60 * 60 * 24 * 365);
      }
      const id = hash(token);
      const staff = authenticated(req);
      const requested = req.headers['x-event-id'];
      const eventId =
        typeof requested === 'string' && Object.hasOwn(state.events, requested)
          ? requested
          : state.defaultEventId;
      const event = getEvent(state, eventId);
      return response(
        res,
        200,
        {
          eventId,
          events: eventList(state),
          config: event.config,
          mine: event.ballots[id] || null,
          mineRedemption: event.redeemed[id] || {},
          staff,
          ...(staff
            ? {
                ballots: Object.entries(event.ballots).map(([id, ballot]) => ({ ...ballot, id })),
                redeemed: event.redeemed,
              }
            : {}),
        },
        headers,
      );
    }
    // TEMPORARY: this public test key is not authentication; do not expose this server publicly.
    if (req.method === 'POST' && url.pathname === '/api/staff/test-login') {
      const value = await body(req);
      if (value?.ufc !== 'mrb') throw fail(403, 'Invalid test login.');
      return startStaffSession(res);
    }
    if (req.method === 'POST' && url.pathname === '/api/staff/logout') {
      const token = cookieValue(req, 'staff');
      if (token) sessions.delete(hash(token));
      return response(res, 200, { ok: true }, { 'Set-Cookie': cookie('staff', '', 0) });
    }
    if (req.method === 'POST' && url.pathname === '/api/events') {
      staffOnly(req);
      const name = eventName((await body(req))?.name);
      const result = await mutate((next) => {
        const id = randomBytes(16).toString('hex');
        const event = initial();
        event.config.show = name;
        next.events[id] = event;
        return { id, name };
      });
      return response(res, 201, result);
    }
    const eventRoute = url.pathname.match(/^\/api\/events\/(default|[a-f0-9]{32})$/);
    if (eventRoute && (req.method === 'PUT' || req.method === 'DELETE')) {
      staffOnly(req);
      const id = eventRoute[1];
      const name = req.method === 'PUT' ? eventName((await body(req))?.name) : undefined;
      const result = await mutate((next) => {
        const event = getEvent(next, id);
        if (name !== undefined) event.config.show = name;
        else {
          if (Object.keys(next.events).length === 1) throw fail(409, 'Keep at least one ceremony.');
          if (Object.keys(event.ballots).length || Object.keys(event.redeemed).length)
            throw fail(409, 'Only ceremonies without ballots or pickup records can be removed.');
          delete next.events[id];
          if (next.defaultEventId === id) next.defaultEventId = Object.keys(next.events)[0];
        }
        return { events: eventList(next), defaultEventId: next.defaultEventId };
      });
      return response(res, 200, result);
    }
    const eventId = req.headers['x-event-id'];
    if (req.method === 'PUT' && url.pathname === '/api/ballot') {
      const id = guestId(req);
      const input = checkBallot(await body(req));
      const ballot = await mutate((next) => {
        const event = getEvent(next, eventId);
        if (event.config.locked) throw fail(409, 'Ballots are locked.');
        let code = event.ballots[id]?.code;
        if (!code) {
          const used = new Set(Object.values(event.ballots).map((b) => b.code));
          do {
            code = String(randomInt(100000, 1000000));
          } while (used.has(code));
        }
        return (event.ballots[id] = { ...input, code, at: new Date().toISOString() });
      });
      return response(res, 200, ballot);
    }
    if (req.method === 'PUT' && url.pathname === '/api/config') {
      staffOnly(req);
      const patch = await body(req);
      if (
        !patch ||
        typeof patch !== 'object' ||
        Array.isArray(patch) ||
        Object.keys(patch).some((key) => !['show', 'locked', 'winners'].includes(key))
      )
        throw fail(400, 'Invalid event settings.');
      const config = await mutate((next) => {
        const event = getEvent(next, eventId);
        event.config = checkConfig({ ...event.config, ...patch });
        return event.config;
      });
      return response(res, 200, config);
    }
    if (req.method === 'PUT' && url.pathname === '/api/winner') {
      staffOnly(req);
      const input = await body(req);
      if (
        !input ||
        !categories.includes(input.category) ||
        typeof input.winner !== 'string' ||
        input.winner.length > 300
      )
        throw fail(400, 'Invalid winner.');
      const config = await mutate((next) => {
        const event = getEvent(next, eventId);
        event.config.winners[input.category] = input.winner.trim();
        return event.config;
      });
      return response(res, 200, config);
    }
    const match = url.pathname.match(/^\/api\/redemptions\/([a-f0-9]{64})\/(tickets|donation)$/);
    if (req.method === 'POST' && match) {
      staffOnly(req);
      const redemption = await mutate((next) => {
        const event = getEvent(next, eventId);
        const ballot = event.ballots[match[1]];
        if (!ballot) throw fail(404, 'Ballot not found.');
        const existing = event.redeemed[match[1]] || {};
        const sum = totals(ballot, event.config.winners);
        if (match[2] === 'tickets') {
          if (existing.at) {
            delete existing.at;
            delete existing.tickets;
          } else Object.assign(existing, { at: new Date().toISOString(), tickets: sum.tickets });
        } else if (existing.paid)
          Object.assign(existing, { paid: false, paidAmount: 0, paidAt: '' });
        else {
          if (!sum.donate) throw fail(409, 'No donation is currently owed.');
          Object.assign(existing, {
            paid: true,
            paidAmount: sum.donate,
            paidAt: new Date().toISOString(),
          });
        }
        event.redeemed[match[1]] = existing;
        return existing;
      });
      return response(res, 200, redemption);
    }
    throw fail(404, 'Not found.');
  };
  const server = createServer((req, res) => {
    void handler(req, res).catch((error) => {
      if (!error.status) console.error('Request failed:', error);
      if (!res.headersSent)
        response(res, error.status || 500, {
          error: error.status ? error.message : 'Server error. Check server logs.',
        });
      else res.destroy();
    });
  });
  return { initialize, server };
}
