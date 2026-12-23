import { sleep } from 'k6';
import { search } from './search.js';

const keywords = JSON.parse(open('../../data/keywords.json'));
if (!Array.isArray(keywords) || !keywords.length ||
    !keywords.every(word => typeof word === 'string' && word.trim())) {
  throw new Error('Expected a non-empty list of keywords');
}

export function traffic(name, stages) {
  return {
    scenarios: {
      [name]: {
        executor: 'ramping-vus',
        startVUs: 1,
        stages,
        gracefulRampDown: '5s',
        gracefulStop: '5s',
      },
    },
    thresholds: {
      checks: [{ threshold: 'rate>=0.99', abortOnFail: true, delayAbortEval: '10s' }],
      http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: '10s' }],
    },
  };
}

export function searchTraffic() {
  search(keywords[(__VU - 1 + __ITER) % keywords.length]);
  sleep(1 + Math.random() * 2);
}
