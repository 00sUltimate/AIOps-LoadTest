import { searchTraffic, traffic } from '../scenarios/search-traffic.js';

export const options = traffic('stress', [
  { duration: '20s', target: 5 },
  { duration: '20s', target: 10 },
  { duration: '20s', target: 15 },
  { duration: '20s', target: 20 },
  { duration: '20s', target: 20 },
  { duration: '20s', target: 0 },
]);

export default searchTraffic;
