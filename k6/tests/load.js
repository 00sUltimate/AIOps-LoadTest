import { searchTraffic, traffic } from '../scenarios/search-traffic.js';
import { largeWorkload } from '../config/workload.js';

const large = __ENV.LOAD_PROFILE ? largeWorkload(false) : null;
export const options = large?.options ?? traffic('search', [
  { duration: '15s', target: 5 },
  { duration: '30s', target: 5 },
  { duration: '15s', target: 0 },
]);

export const handleSummary = large?.summary;

export default function () {
  large?.tagPhase();
  searchTraffic();
}
