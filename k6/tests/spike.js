import { searchTraffic, traffic } from '../scenarios/search-traffic.js';

export const options = traffic('spike', [
  { duration: '10s', target: 2 },
  { duration: '2s', target: 20 },
  { duration: '10s', target: 20 },
  { duration: '2s', target: 2 },
  { duration: '26s', target: 2 },
  { duration: '10s', target: 0 },
]);

export default searchTraffic;
