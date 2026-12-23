export const baseUrl = (__ENV.BASE_URL || '').replace(/\/+$/, '');
if (!/^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(baseUrl)) {
  throw new Error('Set BASE_URL to the test origin, e.g. http://127.0.0.1:8080');
}
