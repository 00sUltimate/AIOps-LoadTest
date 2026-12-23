import { addPlace, createPlan, deletePlan, listPlans, verifyPlan } from '../api/plan.js';
import { browse } from './search.js';

export function readPlans(token) {
  if (browse()) listPlans(token);
}

export function planTrip(token) {
  const placeId = browse();
  if (!placeId || !listPlans(token)) return;

  const title = `k6-${Date.now()}-${__VU}-${__ITER}`;
  const plan = createPlan(token, title);
  if (!plan) {
    console.warn(`Could not confirm plan creation. Check for a leftover plan titled ${title}`);
    return;
  }
  try {
    const item = addPlace(token, plan.planId, placeId);
    if (item) verifyPlan(token, plan, item);
  } finally {
    // Only the ID and matching title from this iteration's 201 response authorize cleanup.
    if (!deletePlan(token, plan.planId)) {
      console.warn(`Cleanup failed for test plan ${plan.planId} (${title})`);
    }
  }
}
