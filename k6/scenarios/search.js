import { check } from 'k6';
import { validId } from '../api/client.js';
import { placeDetail, placeReviews, searchPlaces } from '../api/place.js';

export function search(keyword = '') {
  const response = searchPlaces(keyword);
  let page;
  try {
    page = response.json();
  } catch {
    // HTML 오류 페이지도 검사 실패로 기록한다.
  }
  const ok = check(response, {
    'HTTP 200': (res) => res.status === 200,
    'PlacePage response': () => Array.isArray(page?.items) && typeof page.totalCount === 'number',
  });
  return ok ? page.items : null;
}

export function browse() {
  const results = search();
  if (!results) return null;
  const placeId = results[0]?.placeId;
  if (!check(placeId, { 'search found a public place': validId })) return null;
  if (!placeDetail(placeId) || !placeReviews(placeId)) return null;
  return placeId;
}
