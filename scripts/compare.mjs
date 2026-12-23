// Run on a workstation with two JSON reports copied from the load generator.
import { readFileSync } from 'node:fs';

function comparable(report) {
  const { profile, mode, runId, vus, seconds, p95LimitMs, durationMs, windows } = report;
  if (!['OFF', 'DRY_RUN', 'AUTO'].includes(mode) || !runId || !profile ||
      ![vus, seconds, p95LimitMs].every(n => Number.isInteger(n) && n > 0)) {
    throw new Error('실험 모드와 부하 설정이 있는 보고서가 필요합니다.');
  }
  if (!(durationMs >= seconds * 1000 - 100) || !windows?.length ||
      windows.some(w => !(w.requests > 0) || ![w.rps, w.p95Ms, w.failureRate].every(Number.isFinite))) {
    throw new Error('조기 종료 또는 관측값 누락으로 비교할 수 없습니다.');
  }
  return JSON.stringify([profile, vus, seconds, p95LimitMs,
    windows.map(w => [w.name, w.target, w.startMs, w.endMs])]);
}

function compare(before, after) {
  if (comparable(before) !== comparable(after)) throw new Error('두 실험의 부하 설정이 다릅니다.');
  if (before.mode === after.mode) throw new Error('서로 다른 AIOPS_MODE를 지정하세요.');
  for (const report of [before, after]) {
    console.log(`${report.mode} (${report.runId})  ${report.profile}  ${report.vus} VU  ${report.seconds}s`);
    if (report.failed.length) console.log('기준 미달', report.failed.join(', '));
  }
  const round = n => Number(n.toFixed(3));
  console.table(before.windows.map((a, i) => {
    const b = after.windows[i];
    return {
      phase: a.name, VUs: a.target,
      RPS_1: round(a.rps), RPS_2: round(b.rps), deltaRPS: round(b.rps - a.rps),
      p95ms_1: round(a.p95Ms), p95ms_2: round(b.p95Ms), deltaMs: round(b.p95Ms - a.p95Ms),
      failPct_1: round(100 * a.failureRate), failPct_2: round(100 * b.failureRate),
      deltaPP: round(100 * (b.failureRate - a.failureRate)),
    };
  }));
}

try {
  const paths = process.argv.slice(2);
  if (paths.length !== 2) throw new Error('node scripts/compare.mjs before.json after.json');
  compare(...paths.map(path => JSON.parse(readFileSync(path, 'utf8'))));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
