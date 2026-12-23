import { SharedArray } from 'k6/data';
import { baseUrl } from './env.js';
import { vus } from './workload.js';

if (!baseUrl.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(baseUrl)) {
  throw new Error('Use HTTPS for remote login tests');
}

const users = new SharedArray('test members', () => {
  let data;
  try {
    data = JSON.parse(open(__ENV.K6_USERS_FILE || '../../data/users.json'));
  } catch {
    throw new Error('Provide K6_USERS_FILE or data/users.json using data/users.example.json');
  }
  if (!Array.isArray(data) || data.length < vus || data.some(user =>
    typeof user?.email !== 'string' || !user.email.trim() ||
    typeof user.password !== 'string' || !user.password.trim() || user.password === 'REPLACE_LOCALLY')) {
    throw new Error('Provide one valid test account per VU in data/users.json');
  }
  if (new Set(data.map(user => user.email.trim().toLowerCase())).size !== data.length) {
    throw new Error('Use distinct test accounts for each VU');
  }
  return data;
});

export function account() {
  const user = users[__VU - 1];
  if (!user) throw new Error('No account for this VU');
  return user;
}

export function requireWrites(requiredUsers = vus) {
  if (users.length < requiredUsers) throw new Error('Provide one valid test account per peak VU');
  if (__ENV.ALLOW_PLAN_WRITES !== 'true') {
    throw new Error('Set ALLOW_PLAN_WRITES=true to create and remove temporary plans');
  }
}
