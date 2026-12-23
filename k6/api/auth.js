import { check } from 'k6';
import { expectJson, request, validId } from './client.js';

function validTokens(data) {
  return [data.accessToken, data.refreshToken].every(t => typeof t === 'string' && t.length > 0);
}

export function login({ email, password }) {
  return expectJson(request('POST', '/auth/login', null, { email, password }),
    'login issued token pair', 200, validTokens);
}

export function refresh({ refreshToken }) {
  return expectJson(request('POST', '/auth/refresh', null, { refreshToken }),
    'refresh rotated token', 200, data => validTokens(data) && data.refreshToken !== refreshToken);
}

export function profile(token, email) {
  return expectJson(request('GET', '/members/me', token), 'JWT matches test member', 200,
    data => validId(data.memberId) && data.email === email.trim().toLowerCase());
}

export function logout({ accessToken, refreshToken }) {
  const response = request('POST', '/auth/logout', accessToken, { refreshToken });
  return check(response, { 'logout returned 204': res => res.status === 204 });
}
