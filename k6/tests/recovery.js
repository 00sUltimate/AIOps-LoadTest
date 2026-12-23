import { check, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { Gauge, Rate, Trend } from 'k6/metrics';
import { validId } from '../api/client.js';
import { baseUrl } from '../config/env.js';
import { search } from '../scenarios/search.js';

// The target labels an independently scheduled exercise. This script only reads HTTP endpoints.
const target = __ENV.FAULT_TARGET;
if (!['ecs', 'ec2', 'database'].includes(target)) throw new Error('Invalid FAULT_TARGET');
const probes = Number(__ENV.PROBES ?? 150);
if (!Number.isInteger(probes) || probes < 7 || probes > 1800) {
  throw new Error('PROBES must be an integer from 7 through 1800');
}

const stable = new Gauge('recovery_stable');
const availability = new Rate('probe_availability');
const recoveryTime = new Trend('observed_recovery_ms', true);
export const options = {
  scenarios: {
    observe: {
      executor: 'per-vu-iterations', vus: 1, iterations: probes,
      maxDuration: `${probes * 6}s`, tags: { fault_target: target },
    },
  },
  // A failed request during the exercise must not stop recovery observation.
  thresholds: { recovery_stable: ['value==1'], iterations: [`count==${probes}`] },
};

export function setup() {
  const id = search()?.[0]?.placeId;
  if (!validId(id)) throw new Error('No public place found for the database probe');
  return id;
}

let consecutive = 0;
let firstFailure = null;
let episodes = 0;

function record(event, fields = {}) {
  console.log(JSON.stringify({ event, target, time: new Date().toISOString(), ...fields }));
}

function matches(response, predicate) {
  if (response.status !== 200) return false;
  try {
    return predicate(response.json());
  } catch {
    return false;
  }
}

export default function (placeId) {
  const start = Date.now();
  const params = name => ({ timeout: '3s', redirects: 0, tags: { name } });
  const [health, detail] = http.batch([
    ['GET', `${baseUrl}/healthz`, null, params('GET /healthz')],
    ['GET', `${baseUrl}/api/v1/places/${placeId}`, null, params('GET /api/v1/places/:id')],
  ]);
  const healthOk = check(health, { 'health UP': res => matches(res, data => data.status === 'UP') });
  const detailOk = check(detail, { 'place readable': res => matches(res, data => data.placeId === placeId) });
  const ok = healthOk && detailOk;
  availability.add(ok);
  consecutive = ok ? consecutive + 1 : 0;
  const now = Date.now();
  if (__ITER < 3) {
    if (!ok) exec.test.abort('Baseline failed. Do not start the exercise.');
    if (__ITER === 2) record('baseline_ready');
  } else if (!ok && firstFailure === null) {
    firstFailure = now;
    episodes++;
    record('degraded', { healthOk, detailOk, healthStatus: health.status, detailStatus: detail.status });
  } else if (consecutive === 3 && firstFailure !== null) {
    const elapsedMs = now - firstFailure;
    recoveryTime.add(elapsedMs);
    record('recovered', { elapsedMs });
    firstFailure = null;
  }

  if (__ITER === probes - 1) {
    stable.add(consecutive >= 3 ? 1 : 0);
    record('complete', { episodes, stable: consecutive >= 3 });
  } else {
    sleep(Math.max(0, 2 - (Date.now() - start) / 1000));
  }
}
