import { check } from 'k6';
import { searchPlaces } from '../api/place.js';

export function search(keyword = '') {
  const response = searchPlaces(keyword);
  let page;
  try {
    page = response.json();
  } catch {
    // HTML 오류 페이지도 검사 실패로 기록한다.
  }
  check(response, {
    'HTTP 200': (res) => res.status === 200,
    'PlacePage response': () => Array.isArray(page?.items) && typeof page.totalCount === 'number',
  });
}
