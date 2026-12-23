function positiveInt(name, fallback) {
  const value = Number(__ENV[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`);
  return value;
}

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
