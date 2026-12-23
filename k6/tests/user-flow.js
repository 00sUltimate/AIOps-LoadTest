import { group, sleep } from 'k6';
import { requireWrites } from '../config/accounts.js';
import { largeWorkload, workload } from '../config/workload.js';
import { withSession } from '../scenarios/login.js';
import { planTrip, readPlans } from '../scenarios/plan.js';
import { browse } from '../scenarios/search.js';

const large = __ENV.LOAD_PROFILE ? largeWorkload(true) : null;
requireWrites(large?.peak);
export const options = large?.options ?? workload('user_flow', 10);
export const handleSummary = large?.summary;

// Each full cycle has six guest sessions, three member reads and one plan write.
export default function () {
  large?.tagPhase();
  const step = (__VU - 1 + __ITER) % 10;
  if (step === 0) group('plan', () => withSession(planTrip));
  else if (step % 3 === 0) group('member', () => withSession(readPlans));
  else group('guest', browse);
  sleep(1 + Math.random() * 2);
}
