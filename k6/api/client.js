import { check } from 'k6';
import http from 'k6/http';
import { baseUrl } from '../config/env.js';

export function request(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  // Keep IDs and query strings out of the endpoint name used for aggregation.
  const route = path.split('?')[0].replace(/\/\d+(?=\/|$)/g, '/:id');
  return http.request(method, `${baseUrl}/api/v1${path}`, body ? JSON.stringify(body) : null, {
    headers, timeout: '10s', redirects: 0, tags: { name: `${method} /api/v1${route}` },
  });
}

export function expectJson(response, name, status, valid) {
  let data;
  try {
    data = response.json();
  } catch {
    // Invalid JSON must fail a check without logging response bodies or tokens.
  }
  const ok = check(response, {
    [name]: (res) => res.status === status && data != null && valid(data),
  });
  return ok ? data : null;
}

export const validId = (value) => Number.isSafeInteger(value) && value > 0;
