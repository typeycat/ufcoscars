import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from './app.mjs';

const ballot = {
  name: 'Test Cat',
  email: 'cat@example.org',
  picks: [{ cat: 'Sound', pick: 'Frankenstein', bet: 10 }],
};
async function start(dir) {
  const app = createApp({
    dataDir: path.join(dir, 'private'),
    staticDir: path.join(dir, 'public'),
  });
  await app.initialize();
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { ...app, base: `http://127.0.0.1:${app.server.address().port}` };
}
async function request(
  base,
  route,
  { method = 'GET', body, cookies = '', eventId = 'default' } = {},
) {
  return fetch(base + route, {
    method,
    headers: {
      Origin: base,
      'X-Event-Id': eventId,
      ...(cookies ? { Cookie: cookies } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
function cookie(response) {
  return response.headers.get('set-cookie').split(';')[0];
}

test('persists concurrent guests, restricts staff data and preserves independent receipt states across restart', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ufc-ballots-'));
  let app;
  try {
    app = await start(dir);
    const guest1 = cookie(await request(app.base, '/api/session'));
    const guest2 = cookie(await request(app.base, '/api/session'));
    const [one, two] = await Promise.all([
      request(app.base, '/api/ballot', { method: 'PUT', body: ballot, cookies: guest1 }),
      request(app.base, '/api/ballot', {
        method: 'PUT',
        body: { ...ballot, name: 'Second Cat' },
        cookies: guest2,
      }),
    ]);
    assert.equal(one.status, 200);
    assert.equal(two.status, 200);
    const first = await one.json(),
      second = await two.json();
    assert.notEqual(first.code, second.code);
    const publicState = await (await request(app.base, '/api/session', { cookies: guest1 })).json();
    assert.equal(publicState.mine.name, 'Test Cat');
    assert.equal(publicState.staff, false);
    assert.equal(publicState.ballots, undefined);
    assert.equal(
      (await request(app.base, '/api/config', { method: 'PUT', body: {}, cookies: guest1 })).status,
      403,
    );
    const staff = cookie(
      await request(app.base, '/api/staff/test-login', { method: 'POST', body: { ufc: 'mrb' } }),
    );
    const staffCookies = `${guest1}; ${staff}`;
    const staffState = await (
      await request(app.base, '/api/session', { cookies: staffCookies })
    ).json();
    assert.equal(staffState.ballots.length, 2);
    const id = staffState.ballots.find((b) => b.code === first.code).id;
    const config = { winners: { Sound: 'F1' }, locked: false, show: 'Test event' };
    assert.equal(
      (
        await request(app.base, '/api/config', {
          method: 'PUT',
          body: config,
          cookies: staffCookies,
        })
      ).status,
      200,
    );
    const [winner1, winner2] = await Promise.all([
      request(app.base, '/api/winner', {
        method: 'PUT',
        body: { category: 'Actor', winner: 'Michael B. Jordan' },
        cookies: staffCookies,
      }),
      request(app.base, '/api/winner', {
        method: 'PUT',
        body: { category: 'Director', winner: 'Sinners' },
        cookies: staffCookies,
      }),
    ]);
    assert.equal(winner1.status, 200);
    assert.equal(winner2.status, 200);
    const afterWinners = await (
      await request(app.base, '/api/session', { cookies: staffCookies })
    ).json();
    assert.equal(afterWinners.config.winners.Actor, 'Michael B. Jordan');
    assert.equal(afterWinners.config.winners.Director, 'Sinners');
    const [donation, tickets] = await Promise.all([
      request(app.base, `/api/redemptions/${id}/donation`, {
        method: 'POST',
        cookies: staffCookies,
      }),
      request(app.base, `/api/redemptions/${id}/tickets`, {
        method: 'POST',
        cookies: staffCookies,
      }),
    ]);
    assert.equal(donation.status, 200);
    assert.equal(tickets.status, 200);
    const disk = JSON.parse(await readFile(path.join(dir, 'private', 'event.json'), 'utf8'));
    assert.deepEqual(Object.keys(disk.events.default.ballots).length, 2);
    assert.equal(disk.events.default.redeemed[id].paidAmount, 10);
    assert.equal(disk.events.default.redeemed[id].tickets, 0);
    assert.equal(
      (
        await request(app.base, `/api/redemptions/${id}/tickets`, {
          method: 'POST',
          cookies: staffCookies,
        })
      ).status,
      200,
    );
    const undone = JSON.parse(await readFile(path.join(dir, 'private', 'event.json'), 'utf8'));
    assert.equal(undone.events.default.redeemed[id].at, undefined);
    await request(app.base, `/api/redemptions/${id}/tickets`, {
      method: 'POST',
      cookies: staffCookies,
    });
    assert.equal(
      (
        await request(app.base, '/api/config', {
          method: 'PUT',
          body: { ...config, locked: true },
          cookies: staffCookies,
        })
      ).status,
      200,
    );
    assert.equal(
      (await request(app.base, '/api/ballot', { method: 'PUT', body: ballot, cookies: guest2 }))
        .status,
      409,
    );
    await new Promise((resolve) => app.server.close(resolve));
    app = undefined;
    app = await start(dir);
    const restored = await (await request(app.base, '/api/session', { cookies: guest1 })).json();
    assert.equal(restored.mine.code, first.code);
    assert.equal(restored.mineRedemption.paidAmount, 10);
    assert.equal(restored.config.locked, true);
    assert.equal(
      (
        await request(app.base, '/api/config', {
          method: 'PUT',
          body: config,
          cookies: staffCookies,
        })
      ).status,
      403,
    );
  } finally {
    if (app) await new Promise((resolve) => app.server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('migrates legacy data with a backup and rejects unknown versions', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ufc-ballots-'));
  let app;
  try {
    const privateDir = path.join(dir, 'private');
    await mkdir(privateDir);
    const legacy = {
      config: { show: 'Old event', locked: true, winners: { Sound: 'F1' } },
      ballots: { abc: { ...ballot, code: '123456' } },
      redeemed: { abc: { at: '2026', tickets: 2 } },
    };
    const original = JSON.stringify(legacy);
    await writeFile(path.join(privateDir, 'event.json'), original);
    await writeFile(path.join(privateDir, 'event.legacy.json'), 'different backup');
    await assert.rejects(start(dir));
    assert.equal(await readFile(path.join(privateDir, 'event.json'), 'utf8'), original);
    await writeFile(path.join(privateDir, 'event.legacy.json'), original);
    app = await start(dir);
    assert.equal(await readFile(path.join(privateDir, 'event.legacy.json'), 'utf8'), original);
    const migrated = JSON.parse(await readFile(path.join(privateDir, 'event.json'), 'utf8'));
    assert.equal(migrated.version, 1);
    assert.deepEqual(migrated.events.default, legacy);
    await new Promise((resolve) => app.server.close(resolve));
    app = undefined;
    const future = JSON.stringify({ version: 99 });
    await writeFile(path.join(privateDir, 'event.json'), future);
    await assert.rejects(start(dir), /Unsupported or invalid/);
    assert.equal(await readFile(path.join(privateDir, 'event.json'), 'utf8'), future);
  } finally {
    if (app) await new Promise((resolve) => app.server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('isolates ceremony data, enforces staff management and protects nonempty events', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ufc-ballots-'));
  let app;
  try {
    app = await start(dir);
    const guest = cookie(await request(app.base, '/api/session'));
    assert.equal(
      (
        await request(app.base, '/api/events', {
          method: 'POST',
          body: { name: 'New' },
          cookies: guest,
        })
      ).status,
      403,
    );
    const staff = cookie(
      await request(app.base, '/api/staff/test-login', { method: 'POST', body: { ufc: 'mrb' } }),
    );
    const cookies = `${guest}; ${staff}`;
    const created = await request(app.base, '/api/events', {
      method: 'POST',
      body: { name: 'Second' },
      cookies,
    });
    assert.equal(created.status, 201);
    const eventId = (await created.json()).id;
    assert.equal(
      (
        await request(app.base, `/api/events/${eventId}`, {
          method: 'PUT',
          body: { name: 'Renamed' },
          cookies,
        })
      ).status,
      200,
    );
    assert.equal(
      (await request(app.base, '/api/ballot', { method: 'PUT', body: ballot, cookies, eventId }))
        .status,
      200,
    );
    const second = await (await request(app.base, '/api/session', { cookies, eventId })).json();
    assert.equal(second.config.show, 'Renamed');
    assert.equal(second.mine.name, ballot.name);
    const first = await (await request(app.base, '/api/session', { cookies })).json();
    assert.equal(first.mine, null);
    const ballotId = second.ballots[0].id;
    assert.equal(
      (await request(app.base, `/api/redemptions/${ballotId}/tickets`, { method: 'POST', cookies }))
        .status,
      404,
    );
    assert.equal(
      (
        await request(app.base, `/api/redemptions/${ballotId}/tickets`, {
          method: 'POST',
          cookies,
          eventId,
        })
      ).status,
      200,
    );
    assert.equal(
      (await (await request(app.base, '/api/session', { cookies })).json()).mineRedemption.at,
      undefined,
    );
    assert.equal(
      (await request(app.base, `/api/events/${eventId}`, { method: 'DELETE', cookies })).status,
      409,
    );
    assert.equal(
      (
        await request(app.base, '/api/config', {
          method: 'PUT',
          body: { locked: true },
          cookies,
          eventId,
        })
      ).status,
      200,
    );
    assert.equal(
      (await request(app.base, '/api/ballot', { method: 'PUT', body: ballot, cookies, eventId }))
        .status,
      409,
    );
    assert.equal(
      (await request(app.base, '/api/ballot', { method: 'PUT', body: ballot, cookies })).status,
      200,
    );
    assert.equal(
      (
        await request(app.base, '/api/ballot', {
          method: 'PUT',
          body: ballot,
          cookies,
          eventId: 'missing',
        })
      ).status,
      404,
    );
    const empty = await (
      await request(app.base, '/api/events', { method: 'POST', body: { name: 'Empty' }, cookies })
    ).json();
    assert.equal(
      (await request(app.base, `/api/events/${empty.id}`, { method: 'DELETE', cookies })).status,
      200,
    );
    assert.equal(
      (await (await request(app.base, '/api/session', { cookies, eventId: empty.id })).json())
        .eventId,
      'default',
    );
  } finally {
    if (app) await new Promise((resolve) => app.server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('temporary staff login creates a revocable staff session without a password', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ufc-ballots-'));
  let app;
  try {
    app = await start(dir);
    const testLogin = () =>
      request(app.base, '/api/staff/test-login', { method: 'POST', body: { ufc: 'mrb' } });
    assert.equal(
      (
        await request(app.base, '/api/staff/login', {
          method: 'POST',
          body: { password: 'anything' },
        })
      ).status,
      404,
    );
    assert.equal(
      (await request(app.base, '/api/staff/test-login', { method: 'POST', body: { ufc: 'wrong' } }))
        .status,
      403,
    );
    const crossOrigin = await fetch(app.base + '/api/staff/test-login', {
      method: 'POST',
      headers: { Origin: 'https://other.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ufc: 'mrb' }),
    });
    assert.equal(crossOrigin.status, 403);
    const login = await testLogin();
    assert.equal(login.status, 200);
    const staffCookie = cookie(login);
    const session = await (
      await request(app.base, '/api/session', { cookies: staffCookie })
    ).json();
    assert.equal(session.staff, true);
    assert.ok(Array.isArray(session.ballots));
    assert.equal(
      (await request(app.base, '/api/staff/logout', { method: 'POST', cookies: staffCookie }))
        .status,
      200,
    );
    assert.equal(
      (await (await request(app.base, '/api/session', { cookies: staffCookie })).json()).staff,
      false,
    );
  } finally {
    if (app) await new Promise((resolve) => app.server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('rejects cross-origin mutations and invalid ballot inputs', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ufc-ballots-'));
  let app;
  try {
    app = await start(dir);
    const guest = cookie(await request(app.base, '/api/session'));
    const csrf = await fetch(app.base + '/api/ballot', {
      method: 'PUT',
      headers: {
        Origin: 'https://other.example',
        Cookie: guest,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(ballot),
    });
    assert.equal(csrf.status, 403);
    const invalid = await request(app.base, '/api/ballot', {
      method: 'PUT',
      body: { ...ballot, picks: [{ cat: 'Sound', pick: 'F1', bet: -1 }] },
      cookies: guest,
    });
    assert.equal(invalid.status, 400);
    const fakeNominee = await request(app.base, '/api/ballot', {
      method: 'PUT',
      body: { ...ballot, picks: [{ cat: 'Sound', pick: 'Not a nominee', bet: 5 }] },
      cookies: guest,
    });
    assert.equal(fakeNominee.status, 400);
    const state = await (await request(app.base, '/api/session', { cookies: guest })).json();
    assert.equal(state.mine, null);
  } finally {
    if (app) await new Promise((resolve) => app.server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test(
  'retains 500 guest ballots with 50 concurrent submissions and unique pickup codes',
  { timeout: 120000 },
  async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ufc-ballots-'));
    let app;
    try {
      app = await start(dir);
      const saved = [];
      for (let batch = 0; batch < 10; batch++) {
        const guests = await Promise.all(
          Array.from({ length: 50 }, async () => cookie(await request(app.base, '/api/session'))),
        );
        const results = await Promise.all(
          guests.map((guest, index) =>
            request(app.base, '/api/ballot', {
              method: 'PUT',
              body: { ...ballot, name: `Guest ${batch * 50 + index}` },
              cookies: guest,
            }),
          ),
        );
        assert.ok(results.every((response) => response.status === 200));
        saved.push(...(await Promise.all(results.map((response) => response.json()))));
      }
      assert.equal(new Set(saved.map((item) => item.code)).size, 500);
      const data = JSON.parse(await readFile(path.join(dir, 'private', 'event.json'), 'utf8'));
      assert.equal(Object.keys(data.events.default.ballots).length, 500);
    } finally {
      if (app) await new Promise((resolve) => app.server.close(resolve));
      await rm(dir, { recursive: true, force: true });
    }
  },
);
