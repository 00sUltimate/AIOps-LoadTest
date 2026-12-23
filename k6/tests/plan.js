import { requireWrites } from '../config/accounts.js';
import { workload } from '../config/workload.js';
import { withSession } from '../scenarios/login.js';
import { planTrip } from '../scenarios/plan.js';

requireWrites();
export const options = workload('plan');

export default function () {
  withSession(planTrip);
}
