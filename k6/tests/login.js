import { workload } from '../config/workload.js';
import { withSession } from '../scenarios/login.js';

export const options = workload('login');

export default function () {
  withSession();
}
