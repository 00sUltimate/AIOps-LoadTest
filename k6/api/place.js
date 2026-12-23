import { expectJson, request } from './client.js';

export function searchPlaces(keyword = '') {
  return request('GET', `/places?areaCode=11&page=0&size=1&keyword=${encodeURIComponent(keyword)}`);
}

export function placeDetail(placeId) {
  return expectJson(request('GET', `/places/${placeId}`), 'selected place detail', 200,
    data => data.placeId === placeId && typeof data.title === 'string');
}

export function placeReviews(placeId) {
  return expectJson(request('GET', `/places/${placeId}/reviews?page=0&size=10`),
    'place reviews page', 200, data => Array.isArray(data.items) && Number.isInteger(data.totalCount));
}
