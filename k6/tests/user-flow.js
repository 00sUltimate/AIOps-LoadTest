import { group, sleep } from 'k6';
import { requireWrites } from '../config/accounts.js';
import { workload } from '../config/workload.js';
import { withSession } from '../scenarios/login.js';
import { planTrip, readPlans } from '../scenarios/plan.js';
import { browse } from '../scenarios/search.js';

requireWrites();
export const options = workload('user_flow', 10);

// Each full cycle has six guest sessions, three member reads and one plan write.
export default function () {
  const step = (__VU - 1 + __ITER) % 10;
  if (step === 0) group('plan', () => withSession(planTrip));
  else if (step % 3 === 0) group('member', () => withSession(readPlans));
  else group('guest', browse);
  sleep(1 + Math.random() * 2);
}
