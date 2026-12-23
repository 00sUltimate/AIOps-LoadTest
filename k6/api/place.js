import http from 'k6/http';
import { baseUrl } from '../config/env.js';

export function searchPlaces(keyword = '') {
  return http.get(
    `${baseUrl}/api/v1/places?areaCode=11&page=0&size=1&keyword=${encodeURIComponent(keyword)}`,
    { timeout: '10s', redirects: 0, tags: { name: 'GET /api/v1/places' } },
  );
}
