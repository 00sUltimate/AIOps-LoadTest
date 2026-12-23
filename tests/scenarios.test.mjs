// Only use an ephemeral loopback server and synthetic credentials in a new directory.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const local = join(root, '.tools/k6-v2.4.0-windows-amd64/k6.exe');
const k6 = process.env.K6_BIN || (existsSync(local) ? local : 'k6');
const users = [1, 2].map(id => ({ email: `vu${id}@example.invalid`, password: `fixture-${id}` }));

async function simulate(t, script, { fault, vus = 1, writes = false, accounts = users, target, load = {} } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'aiops-k6-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(join(root, 'k6'), join(cwd, 'k6'), { recursive: true });
  mkdirSync(join(cwd, 'data'));
  copyFileSync(join(root, 'data/keywords.json'), join(cwd, 'data/keywords.json'));
  writeFileSync(join(cwd, 'data/users.json'), JSON.stringify(accounts));
  const events = [];
  const plans = new Map();
  const sessions = new Map();
  let nextId = 40;
  let healthCount = 0;
  let detailCount = 0;
  const unavailable = n => (fault === 'baseline' && n === 1) || (fault === 'outage' && n === 4)
    || (fault === 'unstable' && (n === 4 || n === 6));
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (script === 'recovery' && url.pathname === '/healthz' && req.method === 'GET') {
      events.push({ route: 'GET /healthz' });
      const down = unavailable(++healthCount) && target !== 'database';
      return send(down ? 503 : 200, { status: down ? 'DOWN' : 'UP' });
    }
    const path = url.pathname.slice('/api/v1'.length);
    if (!url.pathname.startsWith('/api/v1/')) {
      res.writeHead(404).end();
      return;
    }
    const method = req.method;
    const route = method + ' ' + path;
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const token = req.headers.authorization?.slice(7);
    const email = sessions.get(token);
    events.push({ route, email, title: body.title });
    function send(status, data) {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    }
    function issue(owner, generation) {
      const accessToken = generation + '-' + owner;
      sessions.set(accessToken, owner);
      send(200, { accessToken, refreshToken: 'refresh-' + accessToken });
    }
    if (route === 'GET /places') {
      const items = fault === 'empty' ? [] : [{ placeId: 17 }];
      return send(200, { items, totalCount: items.length });
    }
    if (route === 'GET /places/17') {
      if (script === 'recovery' && unavailable(++detailCount)) return send(503, {});
      return send(200, { placeId: 17, title: 'Park' });
    }
    if (route === 'GET /places/17/reviews') return send(200, { items: [], totalCount: 0 });
    if (route === 'POST /auth/login') {
      const user = users.find(u => u.email === body.email && u.password === body.password);
      if (!user || fault === 'login') return send(401, {});
      return issue(user.email, 1);
    }
    if (route === 'POST /auth/refresh') {
      const previous = body.refreshToken?.slice(8);
      const owner = sessions.get(previous);
      if (!owner) return send(401, {});
      sessions.delete(previous);
      return issue(owner, 2);
    }
    if (!email) return send(401, {});
    if (route === 'GET /members/me') return send(200, { memberId: 1, email });
    if (route === 'POST /auth/logout' && body.refreshToken === 'refresh-' + token) {
      sessions.delete(token);
      return send(204);
    }
    if (route === 'GET /plans') return send(200, { items: [{ planId: 1, title: 'existing' }] });
    if (route === 'POST /plans') {
      if (fault === 'mismatch') return send(201, { planId: 1, title: 'existing' });
      if (!body.title?.startsWith('k6-') || !body.startDate || body.startDate !== body.endDate ||
          body.days?.[0]?.dayNo !== 1 || body.days[0].items.length) return send(400, {});
      const plan = { ...body, planId: ++nextId };
      plans.set(plan.planId, { plan, email });
      return send(201, plan);
    }
    const id = Number(path.split('/')[2]);
    const entry = plans.get(id);
    if (entry?.email !== email) return send(403, {});
    if (route === `POST /plans/${id}/items`) {
      if (fault === 'add' || body.placeId !== 17 || body.dayNo !== 1) return send(400, {});
      const item = { ...body, seq: 1, itemId: 25 };
      entry.plan.days[0].items.push(item);
      return send(201, item);
    }
    if (route === `GET /plans/${id}`) {
      return send(200, fault === 'detail' ? { ...entry.plan, days: [] } : entry.plan);
    }
    if (route === `DELETE /plans/${id}`) {
      if (fault === 'delete') return send(503, {});
      plans.delete(id);
      return send(204);
    }
    send(404, {});
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const reportPath = join(cwd, 'report.json');
  const env = { ...process.env, LOAD_PROFILE: '', ALLOW_LARGE_LOAD: 'false', ...load,
    REPORT_PATH: reportPath, K6_USERS_FILE: join(cwd, 'data/users.json'),
    BASE_URL: `http://127.0.0.1:${server.address().port}`,
    FAULT_TARGET: target ?? '', PROBES: '7',
    VUS: String(vus), ALLOW_PLAN_WRITES: String(writes), ROUNDS: script === 'user-flow' ? '10' : '1' };
  let result;
  try {
    result = await promisify(execFile)(k6, ['run', '--no-usage-report', '--quiet', `k6/tests/${script}.js`],
      { cwd, env, timeout: 120000 });
  } catch (error) {
    if (typeof error.code !== 'number') throw error;
    result = error;
  }
  const output = result.stdout + result.stderr;
  assert.doesNotMatch(output, /fixture-[12]|refresh-[12]-|vu[12]@example/);
  const report = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) : null;
  return { events, plans, sessions, code: result.code ?? 0, output, report,
    count: route => events.filter(event => event.route === route).length };
}

test('recovery observes both paths throughout a drill', { concurrency: 4 }, async t => {
  const cases = [
    ['ecs', 'outage', 0], ['database', 'outage', 0],
    ['ec2', 'unstable', 99], ['ecs', 'healthy', 0],
  ];
  await Promise.all(cases.map(([target, fault, expected]) => t.test(target + ' ' + fault, async sub => {
    const run = await simulate(sub, 'recovery', { target, fault });
    assert.equal(run.code, expected, run.output);
    assert.equal(run.count('GET /healthz'), 7);
    assert.equal(run.count('GET /places/17'), 7);
    assert.ok(run.events.every(event => event.route.startsWith('GET ')));
    assert.match(run.output, /baseline_ready/);
    if (fault === 'outage') {
      assert.match(run.output, /elapsedMs/);
      if (target === 'database') assert.match(run.output, /healthOk.{1,5}true/);
    } else {
      assert.doesNotMatch(run.output, /elapsedMs/);
    }
  })));
});

test('recovery refuses invalid targets and a broken baseline', async t => {
  const invalid = await simulate(t, 'recovery', { target: 'other' });
  assert.notEqual(invalid.code, 0);
  assert.equal(invalid.events.length, 0);
  const failed = await simulate(t, 'recovery', { target: 'database', fault: 'baseline' });
  assert.notEqual(failed.code, 0);
  assert.equal(failed.count('GET /healthz'), 1);
  assert.doesNotMatch(failed.output, /baseline_ready/);
});

test('search smoke accepts an empty page and sends one request', async t => {
  const run = await simulate(t, 'smoke', { fault: 'empty' });
  assert.equal(run.code, 0, run.output);
  assert.equal(run.events.length, 1);
  assert.equal(run.count('GET /places'), 1);
});

test('anonymous browse checks a search result and its reviews', async t => {
  const run = await simulate(t, 'browse');
  assert.equal(run.code, 0, run.output);
  assert.equal(run.count('GET /places/17/reviews'), 1);
});

test('two independent logins rotate tokens and log out', async t => {
  const run = await simulate(t, 'login', { vus: 2 });
  assert.equal(run.code, 0, run.output);
  assert.equal(run.count('POST /auth/refresh'), 2);
  assert.equal(run.count('GET /members/me'), 4);
  assert.equal(run.sessions.size, 0);
  assert.equal(new Set(run.events.filter(e => e.route === 'POST /auth/logout').map(e => e.email)).size, 2);
});

test('concurrent users add, verify and remove only their own plans', async t => {
  const run = await simulate(t, 'plan', { writes: true, vus: 2 });
  assert.equal(run.code, 0, run.output);
  assert.equal(run.count('POST /plans'), 2);
  for (const id of [41, 42]) {
    assert.equal(run.count(`POST /plans/${id}/items`), 1);
    assert.equal(run.count(`GET /plans/${id}`), 1);
    assert.equal(run.count(`DELETE /plans/${id}`), 1);
  }
  assert.equal(run.plans.size + run.sessions.size, 0);
});

test('mixed cycle has six guests, three member reads and one temporary trip', async t => {
  const run = await simulate(t, 'user-flow', { writes: true });
  assert.equal(run.code, 0, run.output);
  assert.equal(run.count('GET /places'), 10);
  assert.equal(run.count('POST /auth/login'), 4);
  assert.equal(run.count('GET /plans'), 4);
  assert.equal(run.count('POST /plans'), 1);
  assert.equal(run.count('GET /plans/41'), 1);
  assert.equal(run.count('DELETE /plans/41'), 1);
  assert.equal(run.plans.size + run.sessions.size, 0);
});

for (const fault of ['login', 'empty', 'mismatch', 'add', 'detail', 'delete']) {
  test('plan failure at ' + fault + ' does not affect existing data', async t => {
    const run = await simulate(t, 'plan', { writes: true, fault });
    assert.equal(run.code, 99, run.output);
    assert.equal(run.count('DELETE /plans/1'), 0);
    assert.equal(run.count('DELETE /plans/41'), ['add', 'detail', 'delete'].includes(fault) ? 1 : 0);
    assert.equal(run.sessions.size, 0);
    if (fault === 'delete') assert.match(run.output, /Cleanup failed for test plan 41/);
  });
}

test('missing write permission and invalid account pools prevent all requests', async t => {
  for (const options of [{}, { writes: true, vus: 3 }, { writes: true, accounts: [users[0], users[0]] }]) {
    const run = await simulate(t, 'plan', options);
    assert.notEqual(run.code, 0);
    assert.equal(run.events.length, 0);
  }
});

test('large profiles reject unsafe settings before sending traffic', async t => {
  const load = { LOAD_PROFILE: 'capacity', ALLOW_LARGE_LOAD: 'true', DURATION_SECONDS: '10' };
  for (const override of [
    { ALLOW_LARGE_LOAD: 'false' }, { LOAD_PROFILE: 'mixed-load' }, { LOAD_PROFILE: 'typo' },
    { P95_MS: '0' }, { DURATION_SECONDS: '9' }, { DURATION_SECONDS: '901' }, { AIOPS_MODE: 'typo' },
  ]) {
    const run = await simulate(t, 'load', { load: { ...load, ...override } });
    assert.notEqual(run.code, 0, run.output);
    assert.equal(run.events.length, 0);
  }
  for (const profile of ['spike-1000', 'spike-3000', 'capacity-1000']) {
    const run = await simulate(t, 'load', { load: { ...load, LOAD_PROFILE: profile, ALLOW_LARGE_LOAD: 'false' } });
    assert.notEqual(run.code, 0, run.output);
    assert.equal(run.events.length, 0);
  }
  const mixed = { ...load, LOAD_PROFILE: 'mixed-load' };
  for (const options of [{}, { writes: true, vus: 3 }]) {
    const run = await simulate(t, 'user-flow', { ...options, load: mixed });
    assert.notEqual(run.code, 0, run.output);
    assert.equal(run.events.length, 0);
  }
});

test('inspect the default schedules and VU limits without starting VUs', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'aiops-inspect-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const accounts = join(dir, 'users.json');
  const fixtures = Array.from({ length: 11 }, (_, id) =>
    ({ email: `vu${id}@example.invalid`, password: 'fixture' }));
  writeFileSync(accounts, JSON.stringify(fixtures.slice(0, 5)));
  const cases = [
    ['spike-1000', 630, [1000, 1000, 100, 100], [1, 600, 4, 25]],
    ['spike-3000', 630, [3000, 3000, 300, 300], [1, 600, 4, 25]],
    ['capacity-1000', 65, [100, 100, 250, 250, 500, 500, 750, 750, 1000, 1000, 0],
      [2, 10, 2, 10, 2, 10, 2, 10, 2, 10, 5]],
    ['capacity', 300, [10, 10, 20, 20, 30, 30, 40, 40, 50, 50, 0]],
    ['autoscaling', 900, [10, 10, 60, 60, 10, 10]],
    ['spike-large', 180, [10, 10, 100, 100, 10, 10]],
    ['mixed-load', 300, [5, 5, 0]],
    ['soak', 900, [15, 15, 15, 15, 15, 15, 0]],
  ];
  function inspect(profile, ...extra) {
    const script = profile === 'mixed-load' ? 'user-flow' : 'load';
    return promisify(execFile)(k6, ['inspect', '-e', 'BASE_URL=http://127.0.0.1',
      '-e', 'ALLOW_LARGE_LOAD=true', '-e', 'ALLOW_PLAN_WRITES=true', '-e', `K6_USERS_FILE=${accounts}`,
      '-e', `LOAD_PROFILE=${profile}`, ...extra, `k6/tests/${script}.js`], { cwd: root });
  }
  for (const [profile, seconds, targets, expectedDurations] of cases) {
    const { stdout } = await inspect(profile);
    const { stages } = JSON.parse(stdout).scenarios.large;
    assert.deepEqual(stages.map(s => s.target), targets);
    const durations = stages.map(stage => {
      const [, m, s] = /^(?:(\d+)m)?(\d+)s$/.exec(stage.duration);
      return Number(m ?? 0) * 60 + Number(s);
    });
    assert.equal(durations.reduce((a, b) => a + b, 0), seconds);
    if (expectedDurations) {
      assert.deepEqual(durations, expectedDurations);
      const peak = Math.max(...targets);
      await assert.rejects(inspect(profile, '-e', `VUS=${peak + 1}`), new RegExp(`at most ${peak}`));
      await assert.rejects(inspect(profile, '-e', `DURATION_SECONDS=${seconds + 1}`), /DURATION_SECONDS must be/);
    }
  }
  writeFileSync(accounts, JSON.stringify(fixtures));
  await inspect('mixed-load', '-e', 'VUS=10');
  await assert.rejects(inspect('mixed-load', '-e', 'VUS=11'), /at most 10 for mixed-load/);
  await assert.rejects(inspect('capacity', '-e', 'VUS=101'), /at most 100 for capacity/);
  await assert.rejects(inspect('spike-large', '-e', 'VUS=1000'), /at most 100 for spike-large/);
  await assert.rejects(inspect('autoscaling', '-e', 'VUS=1000'), /at most 100 for autoscaling/);
  writeFileSync(accounts, JSON.stringify(users));
  await assert.rejects(inspect('mixed-load'), /account per peak VU/);
});

test('the report records failed checks even when HTTP succeeded', async t => {
  const run = await simulate(t, 'user-flow', { writes: true, fault: 'empty',
    load: { ALLOW_LARGE_LOAD: 'true', LOAD_PROFILE: 'mixed-load', DURATION_SECONDS: '10' } });
  assert.equal(run.code, 99, run.output);
  assert.equal(run.report.failureRate, 0);
  assert.ok(run.report.failed.some(rule => rule.startsWith('checks ')));
  assert.equal(run.plans.size + run.sessions.size, 0);
});

test('compare reports only for complete, matching schedules and distinct modes', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'aiops-compare-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const before = {
    mode: 'OFF', runId: 'a', profile: 'mixed-load', seconds: 10, durationMs: 10100,
    vus: 2, p95LimitMs: 1000, failed: [],
    windows: [{ name: 'peak', target: 2, startMs: 1000, endMs: 9000, requests: 8, rps: 1, p95Ms: 10, failureRate: 0 }],
  };
  writeFileSync(join(cwd, 'a.json'), JSON.stringify(before));
  function compare(changes) {
    writeFileSync(join(cwd, 'b.json'), JSON.stringify({ ...before, mode: 'AUTO', runId: 'b', ...changes }));
    return promisify(execFile)(process.execPath, [join(root, 'scripts/compare.mjs'), 'a.json', 'b.json'], { cwd });
  }
  const result = await compare({ windows: [{ ...before.windows[0], p95Ms: 3 }] });
  assert.match(result.stdout, /-7/);
  for (const changes of [{ mode: 'OFF' }, { vus: 10 }, { durationMs: 8000 }, { windows: [] }]) {
    await assert.rejects(compare(changes), { code: 1 });
  }
});

test('scaled profiles produce per-window summaries on loopback', { concurrency: 8 }, async t => {
  const cases = [
    // Keep the scaled recovery window longer than the 3s maximum think time.
    ['spike-1000', 90, ['peak', 'recovery']],
    ['spike-3000', 90, ['peak', 'recovery']],
    ['capacity-1000', 30, ['level1', 'level2', 'level3', 'level4', 'level5']],
    ['capacity', 26, ['level1', 'level2', 'level3', 'level4', 'level5']],
    ['autoscaling', 40, ['baseline', 'peak', 'recovery']],
    ['spike-large', 25, ['baseline', 'peak', 'recovery']],
    ['mixed-load', 14, ['peak']],
    ['soak', 25, ['window1', 'window2', 'window3', 'window4', 'window5']],
  ];
  await Promise.all(cases.map(([profile, seconds, windows]) => t.test(profile, async sub => {
    const mixed = profile === 'mixed-load';
    const run = await simulate(sub, mixed ? 'user-flow' : 'load', {
      vus: 2, writes: mixed, load: {
        ALLOW_LARGE_LOAD: 'true', LOAD_PROFILE: profile, DURATION_SECONDS: String(seconds),
        RUN_ID: 'loopback', AIOPS_MODE: 'DRY_RUN', P95_MS: '5000',
      },
    });
    assert.equal(run.code, 0, run.output);
    const report = run.report;
    assert.equal(report.profile, profile);
    assert.equal(report.mode, 'DRY_RUN');
    assert.equal(report.runId, 'loopback');
    assert.equal(report.observedPeakVus, 2);
    assert.ok(Number.isFinite(Date.parse(report.startedAt)));
    assert.equal(report.requests, run.events.length);
    assert.equal(report.checkRate, 1);
    assert.deepEqual(report.failed, []);
    assert.deepEqual(report.windows.map(w => w.name), windows);
    for (const row of report.windows) {
      assert.ok(row.requests > 0 && row.rps > 0 && Number.isFinite(row.p95Ms));
      assert.equal(row.failureRate, 0);
    }
    if (mixed) {
      assert.ok(run.count('POST /plans') > 0);
      assert.equal(run.plans.size + run.sessions.size, 0);
    } else assert.equal(run.count('GET /places'), run.events.length);
  })));
});
