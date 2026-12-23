import exec from 'k6/execution';
import { Gauge } from 'k6/metrics';

function positiveInt(name, fallback) {
  const value = Number(__ENV[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`);
  return value;
}

// Each row is [phase, seconds, target as a fraction of peak VUs].
// A repeated target is a stable window for comparing latency and throughput.
function sustainedSpike(peak) {
  return {
    peak, maxVus: peak, maxSeconds: 630, abortDelay: '5s',
    stages: [
      ['up', 1, 1], ['peak', 600, 1], ['down', 4, 0.1], ['recovery', 25, 0.1],
    ],
  };
}

const profiles = {
  'spike-1000': sustainedSpike(1000),
  'spike-3000': sustainedSpike(3000),
  'capacity-1000': {
    peak: 1000, maxVus: 1000, maxSeconds: 65, abortDelay: '5s',
    stages: [
      ...[0.1, 0.25, 0.5, 0.75, 1].flatMap((ratio, i) => [
        [`ramp${i + 1}`, 2, ratio], [`level${i + 1}`, 10, ratio],
      ]),
      ['down', 5, 0],
    ],
  },
  capacity: {
    peak: 50,
    stages: [
      ...[0.2, 0.4, 0.6, 0.8, 1].flatMap((ratio, i) => [
        [`ramp${i + 1}`, 12, ratio], [`level${i + 1}`, 45, ratio],
      ]),
      ['down', 15, 0],
    ],
  },
  autoscaling: {
    peak: 60,
    stages: [
      ['warmup', 30, 1 / 6], ['baseline', 90, 1 / 6], ['up', 60, 1],
      ['peak', 360, 1], ['down', 30, 1 / 6], ['recovery', 330, 1 / 6],
    ],
  },
  'spike-large': {
    peak: 100,
    stages: [
      ['warmup', 15, 0.1], ['baseline', 30, 0.1], ['up', 5, 1],
      ['peak', 30, 1], ['down', 5, 0.1], ['recovery', 95, 0.1],
    ],
  },
  'mixed-load': {
    peak: 5, maxVus: 10,
    stages: [['warmup', 30, 1], ['peak', 240, 1], ['down', 30, 0]],
  },
  soak: {
    peak: 15,
    stages: [
      ['warmup', 75, 1],
      ...Array.from({ length: 5 }, (_, i) => [`window${i + 1}`, 150, 1]),
      ['down', 75, 0],
    ],
  },
};

const profile = __ENV.LOAD_PROFILE;
const spec = Object.hasOwn(profiles, profile) ? profiles[profile] : null;
export const vus = positiveInt('VUS', 1);

export function workload(name, defaultRounds = 1) {
  const iterations = positiveInt('ROUNDS', defaultRounds);
  return {
    scenarios: {
      [name]: {
        executor: 'per-vu-iterations', vus, iterations,
        maxDuration: '30m', gracefulStop: '90s',
      },
    },
    thresholds: {
      checks: ['rate==1'],
      http_req_failed: ['rate==0'],
      iterations: [`count==${vus * iterations}`],
    },
  };
}

export function largeWorkload(mixed) {
  if (!spec || mixed !== (profile === 'mixed-load')) throw new Error('Invalid LOAD_PROFILE for this script');
  if (__ENV.ALLOW_LARGE_LOAD !== 'true') throw new Error('Set ALLOW_LARGE_LOAD=true for a large load test');
  const peak = positiveInt('VUS', spec.peak);
  const maxVus = spec.maxVus ?? 100;
  if (peak > maxVus) throw new Error(`VUS must be at most ${maxVus} for ${profile}`);
  const mode = __ENV.AIOPS_MODE ?? 'UNSPECIFIED';
  const runId = __ENV.RUN_ID ?? 'local';
  if (!['OFF', 'DRY_RUN', 'AUTO', 'UNSPECIFIED'].includes(mode)) throw new Error('Invalid AIOPS_MODE');
  if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(runId)) throw new Error('Invalid RUN_ID');
  const p95 = positiveInt('P95_MS', 1000);
  const total = spec.stages.reduce((sum, [, seconds]) => sum + seconds, 0);
  const seconds = positiveInt('DURATION_SECONDS', total);
  const maxSeconds = spec.maxSeconds ?? 900;
  if (seconds < 10 || seconds > maxSeconds) throw new Error(`DURATION_SECONDS must be 10..${maxSeconds}`);
  const stop = threshold => ({ threshold, abortOnFail: true, delayAbortEval: spec.abortDelay ?? '30s' });
  const thresholds = {
    checks: ['rate>=0.99', stop('rate>=0.95')],
    http_req_failed: ['rate<0.01', stop('rate<0.05')],
    http_req_duration: [`p(95)<${p95}`],
  };
  let elapsed = 0;
  let endMs = 0;
  const windows = [];
  const phases = spec.stages.map(([name, duration, ratio], i) => {
    const startMs = endMs;
    elapsed += duration;
    endMs = Math.round(elapsed * seconds * 1000 / total);
    const target = Math.ceil(peak * ratio);
    if (i && ratio === spec.stages[i - 1][2]) {
      windows.push({ name, target, startMs, endMs });
      thresholds[`http_reqs{phase:${name}}`] = ['count>0'];
      thresholds[`http_req_duration{phase:${name}}`] = [`p(95)<${p95}`];
      thresholds[`http_req_failed{phase:${name}}`] = ['rate<0.01'];
    }
    return { name, endMs, target, duration: `${endMs - startMs}ms` };
  });
  const grace = mixed ? '120s' : '15s';
  const started = new Gauge('scenario_start_ms');
  return {
    peak,
    options: {
      scenarios: {
        large: {
          executor: 'ramping-vus', startVUs: 1,
          stages: phases.map(({ duration, target }) => ({ duration, target })),
          gracefulRampDown: grace, gracefulStop: grace,
          tags: { profile, aiops_mode: mode, run_id: runId },
        },
      },
      thresholds,
    },
    tagPhase() {
      if (exec.vu.iterationInScenario === 0) started.add(exec.scenario.startTime);
      const ms = Date.now() - exec.scenario.startTime;
      exec.vu.metrics.tags.phase = phases.find(p => ms < p.endMs)?.name ?? 'drain';
    },
    summary(data) {
      const { metrics, state } = data;
      const rows = windows.map(window => {
        const values = metric => metrics[`${metric}{phase:${window.name}}`]?.values;
        const requests = values('http_reqs')?.count ?? 0;
        return {
          ...window, requests,
          rps: requests * 1000 / (window.endMs - window.startMs),
          p95Ms: values('http_req_duration')?.['p(95)'] ?? null,
          failureRate: values('http_req_failed')?.rate ?? null,
        };
      });
      const failed = Object.entries(metrics).flatMap(([metric, result]) =>
        Object.entries(result.thresholds ?? {}).filter(([, t]) => !t.ok).map(([rule]) => `${metric} ${rule}`));
      const startMs = metrics.scenario_start_ms?.values.value;
      const report = {
        profile, mode, runId, vus: peak, seconds, p95LimitMs: p95,
        observedPeakVus: metrics.vus?.values.max ?? null,
        startedAt: startMs ? new Date(startMs).toISOString() : null,
        finishedAt: new Date().toISOString(), durationMs: state.testRunDurationMs,
        requests: metrics.http_reqs?.values.count ?? 0,
        rps: metrics.http_reqs?.values.rate ?? 0,
        p95Ms: metrics.http_req_duration?.values['p(95)'] ?? null,
        failureRate: metrics.http_req_failed?.values.rate ?? null,
        checkRate: metrics.checks?.values.rate ?? null,
        failed, windows: rows,
      };
      const json = JSON.stringify(report, null, 2) + '\n';
      return __ENV.REPORT_PATH ? { stdout: json, [__ENV.REPORT_PATH]: json } : { stdout: json };
    },
  };
}
