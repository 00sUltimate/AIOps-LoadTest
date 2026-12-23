import { check } from 'k6';
import { expectJson, request, validId } from './client.js';

export function listPlans(token) {
  return expectJson(request('GET', '/plans', token), 'plan list returned', 200,
    data => Array.isArray(data.items));
}

export function createPlan(token, title) {
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const body = { title, startDate: date, endDate: date, days: [{ dayNo: 1, items: [] }] };
  return expectJson(request('POST', '/plans', token, body), 'created this test plan', 201,
    data => validId(data.planId) && data.title === title);
}

export function addPlace(token, planId, placeId) {
  return expectJson(request('POST', `/plans/${planId}/items`, token, { dayNo: 1, placeId }),
    'added selected place on day 1', 201, data =>
      validId(data.itemId) && data.placeId === placeId && data.dayNo === 1 && data.seq === 1);
}

export function verifyPlan(token, plan, item) {
  return expectJson(request('GET', `/plans/${plan.planId}`, token), 'plan contains the new item', 200,
    data => data.planId === plan.planId && data.title === plan.title &&
      Array.isArray(data.days) && data.days.some(day =>
        day?.dayNo === 1 && Array.isArray(day.items) && day.items.some(entry =>
          entry?.itemId === item.itemId && entry.placeId === item.placeId)));
}

export function deletePlan(token, planId) {
  const response = request('DELETE', `/plans/${planId}`, token);
  return check(response, { 'test plan deleted': res => res.status === 204 });
}
