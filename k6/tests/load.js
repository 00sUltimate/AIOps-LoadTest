import { searchTraffic, traffic } from '../scenarios/search-traffic.js';

export const options = traffic('search', [
  { duration: '15s', target: 5 },
  { duration: '30s', target: 5 },
  { duration: '15s', target: 0 },
]);

export default searchTraffic;
