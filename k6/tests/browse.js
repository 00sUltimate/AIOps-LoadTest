import { workload } from '../config/workload.js';
import { browse } from '../scenarios/search.js';

export const options = workload('browse');

export default function () {
  browse();
}
