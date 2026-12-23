import { sleep } from 'k6';
import { search } from '../scenarios/search.js';

const keywords = JSON.parse(open('../../data/keywords.json'));
if (!Array.isArray(keywords) || !keywords.length ||
    !keywords.every((word) => typeof word === 'string' && word.trim())) {
  throw new Error('Expected a non-empty list of keywords');
}

export const options = {
  scenarios: {
    search: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '15s', target: 5 },
        { duration: '30s', target: 5 },
        { duration: '15s', target: 0 },
      ],
      gracefulRampDown: '5s',
      gracefulStop: '5s',
    },
  },
  thresholds: {
    checks: ['rate>=0.99'],
    http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: '10s' }],
  },
};

export default function () {
  search(keywords[(__VU - 1 + __ITER) % keywords.length]);
  sleep(1 + Math.random() * 2);
}
