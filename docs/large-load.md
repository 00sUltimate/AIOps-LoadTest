# 실습용 부하와 AIOps 효과 비교

목표는 작은 부하부터 단계별 처리량을 확인하고, 같은 부하에서 AI Core 모드에 따라 지연과 오류가 어떻게 달라지는지 비교하는 것이다. VU는 k6의 가상 사용자 수다. VU를 늘려도 그 수만큼 EC2 인스턴스가 생성되지는 않는다. 실제 비용은 실행 시간, 요청량, 로그와 전송량, 추가로 확장된 자원 등에 따라 달라진다. 프로필별 상한은 한 번의 실행에 적용되며 비용 한도를 보장하지 않는다.

## 첫 실행

승인된 실험 환경의 주소와 최대 부하를 확인한다. 아래 예시는 로컬 서버에 먼저 1회 요청한 뒤 최대 10 VU로 2분간 축소 실행한다. `ALLOW_LARGE_LOAD`는 실행할 명령에만 전달한다.

```bash
export BASE_URL=http://127.0.0.1:8080
bash scripts/run.sh smoke
mkdir -p results
ALLOW_LARGE_LOAD=true VUS=10 DURATION_SECONDS=120 REPORT_PATH=results/trial.json \
  bash scripts/run.sh capacity
```

PowerShell에서 같은 프로필을 실행할 때는 검색용 `load.js`에 프로필 이름을 전달한다. `mixed-load`만 `user-flow.js`를 사용한다.

```powershell
$env:BASE_URL = 'http://127.0.0.1:8080'
k6 run --no-usage-report -e ALLOW_LARGE_LOAD=true -e LOAD_PROFILE=capacity -e VUS=10 -e DURATION_SECONDS=120 -e REPORT_PATH=results/trial.json k6/tests/load.js
```

부하 발생기와 대상 서비스의 CPU·메모리·네트워크를 함께 확인한다. 특히 Bastion에서 CPU 크레딧 고갈이나 메모리 부족이 발생하면 측정값에 발생기의 한계가 섞인다. 이때는 부하를 낮추고 발생기 용량을 확보한 뒤 재측정한다. 기본 최대치로 실행하기 전에 낮은 VU부터 단계별로 올린다.

## 단계별 검색과 10분 급증 실험

기존 `spike-large`와 `capacity`는 최대 100 VU를 유지한다. 아래 명령은 승인된 환경에서 각각 따로 실행한다. Bastion에서 `BASE_URL`을 확인한 뒤 한 줄씩 사용한다. 이전 실험의 `VUS`와 `DURATION_SECONDS`가 남아 있어도 같은 조건으로 실행하도록 값을 명시했다.

```bash
run=/opt/aiops-loadtest/current/scripts/run.sh
mkdir -p /tmp/results
ALLOW_LARGE_LOAD=true VUS=1000 DURATION_SECONDS=65 REPORT_PATH=/tmp/results/capacity-1000.json bash "$run" capacity-1000
```

단계별 결과와 서버·발생기 자원 상태를 확인한 후 급증 실험을 따로 실행한다.

```bash
ALLOW_LARGE_LOAD=true VUS=1000 DURATION_SECONDS=630 REPORT_PATH=/tmp/results/spike-1000.json bash "$run" spike-1000
```

1,000 VU 결과에서 목표 부하가 실제로 발생했는지 확인한다. 서버가 정상화되고 Bastion CPU·메모리·네트워크에 여유가 있을 때만 추가 실험을 진행한다. 3,000 VU는 자동으로 이어서 실행되지 않는다.

```bash
ALLOW_LARGE_LOAD=true VUS=3000 DURATION_SECONDS=630 REPORT_PATH=/tmp/results/spike-3000.json bash "$run" spike-3000
```

k6의 VU 초기화 후 1초 동안 목표치까지 올리고 600초 유지한다. 4초에 걸쳐 최대치의 10%로 줄이고 25초간 관찰한다. `DURATION_SECONDS`는 전체 시간이다. 이전 명령에 있던 `60`을 그대로 사용하면 유지 구간도 짧아진다. 보고서의 `vus`는 목표치이고 `observedPeakVus`는 k6가 관측한 최대 활성 VU 수다. 각 구간의 `requests`, `rps`, `p95Ms`, `failureRate`도 함께 확인한다.

## 부하 곡선과 관측 구간

[run.sh](../scripts/run.sh)가 기존 두 진입점에 프로필 이름을 전달한다. [workload.js](../k6/config/workload.js)가 `ramping-vus` 단계와 통과 기준을 생성한다. 이 구성으로 기존 Bastion의 배포 허용 목록을 유지한다.

| 명령 | 기본 부하 곡선 | 보고서에 남는 유지 구간 |
| --- | --- | --- |
| `capacity` | 10·20·30·40·50 VU까지 단계마다 12초간 증가 후 45초 유지. 마지막 15초간 종료 | `level1`~`level5`에서 처리량과 지연 변화 확인 |
| `autoscaling` | 30초간 10 VU까지 증가, 90초 유지, 60초간 60까지 증가, 6분 유지, 30초간 10까지 감소, 5분 30초 유지 | `baseline`·`peak`·`recovery`를 ECS 이벤트 및 CPU와 대조 |
| `spike-large` | 15초간 10 VU까지 증가, 30초 유지, 5초간 100까지 증가, 30초 유지, 5초간 10까지 감소, 95초 유지 | `baseline`·`peak`·`recovery`에서 오류 증가와 회복 확인 |
| `mixed-load` | 30초간 5 VU까지 증가, 4분 유지, 30초간 종료 | `peak`에서 혼합 API 전체의 응답 품질 측정 |
| `soak` | 75초간 15 VU까지 증가, 12분 30초 유지, 75초간 종료 | `window1`~`window5`의 2분 30초 단위 변화와 메모리·DB 연결 추이 비교 |
| `spike-1000` | 1초간 1→1,000 VU, 10분 유지, 4초간 100까지 감소, 25초 유지 | `peak`·`recovery`의 오류율과 지연 비교 |
| `spike-3000` | 1초간 1→3,000 VU, 10분 유지, 4초간 300까지 감소, 25초 유지 | `peak`·`recovery`의 오류율과 지연 비교 |
| `capacity-1000` | 100·250·500·750·1,000 VU까지 단계별로 2초 증가 후 10초 유지. 마지막 5초간 종료 | `level1`~`level5` 유지 구간은 시작 후 2~12초, 14~24초, 26~36초, 38~48초, 50~60초 |

이 범위에서 처리량 정체나 ECS 확장이 발생하지 않을 수 있다. 관측한 최대 부하와 CPU를 기록하고 확장 이벤트가 없으면 해당 조건에서 미발생으로 표시한다. 15분의 `soak`로는 단기 추이만 확인할 수 있다.

검색 프로필은 궁·박물관·공원 키워드를 순환한다. 캐시 적중이 많은 검색 경로의 성능을 보여 주므로 전체 서비스 처리량으로 일반화하지 않는다. 각 검색 또는 혼합 세션 후 1~3초 쉰다.

### 혼합 부하

비회원 탐색 6회, 회원 탐색과 일정 목록 조회 3회, 일정 작성·검증·삭제 1회를 VU별로 순환한다. 시간으로 종료하므로 마지막 주기는 일부만 실행될 수 있다. 첫 VU는 첫 반복부터 쓴다. [계정 형식](../data/users.example.json)에 맞춰 최대 VU 수만큼 서로 다른 등록 계정이 필요하다. 원격 로그인은 HTTPS만 허용한다.

```bash
K6_USERS_FILE="$HOME/.config/aiops/users.json" ALLOW_PLAN_WRITES=true \
  ALLOW_LARGE_LOAD=true VUS=2 DURATION_SECONDS=120 bash scripts/run.sh mixed-load
```

생성이 확인된 일정만 삭제한다. 종료 유예는 혼합 120초, 검색 15초다. 중단이나 삭제 오류 후에는 테스트 계정에서 `k6-` 제목의 잔여 일정을 확인한다.

## 설정과 판정

| 변수 | 의미 |
| --- | --- |
| `ALLOW_LARGE_LOAD` | 정확히 `true`인 경우에만 실행 |
| `VUS` | `spike-3000`은 1~3,000명, `spike-1000`·`capacity-1000`은 1~1,000명, 기존 검색은 1~100명, `mixed-load`는 1~10명. 기본값은 위 표의 최대치. 중간 목표는 비례 조정 후 올림 |
| `DURATION_SECONDS` | `spike-1000`·`spike-3000`은 10~630초, `capacity-1000`은 10~65초, 나머지는 10~900초. 각 단계의 비율 유지. 종료 유예 제외 |
| `P95_MS` | 전체와 각 유지 구간의 HTTP 응답 시간 p95 상한, 기본 1,000ms. 실험 전 서비스 목표에 맞춰 조정 |
| `AIOPS_MODE` | 실제 설정을 확인한 후 `OFF`·`DRY_RUN`·`AUTO` 중 하나로 기록. 생략 시 `UNSPECIFIED`. AI Core의 설정을 변경하지 않음 |
| `RUN_ID` | 영문·숫자·점·밑줄·하이픈 1~64자. Bash는 UTC 시각과 프로세스 번호로 자동 생성, 직접 실행은 기본 `local` |
| `REPORT_PATH` | 선택한 JSON 저장 경로. 상위 폴더를 먼저 만들고 실행마다 다른 파일명 사용. 생략하면 콘솔에만 표시 |

전체 검사 성공률 99% 이상, HTTP 실패율 1% 미만, p95 상한 미만이어야 통과한다. 각 유지 구간에서도 최소 1건의 요청과 HTTP 실패율·p95 기준을 요구한다. 지나치게 짧은 축소 실험에서는 구간에 요청이 없을 수 있다. 누적 HTTP 실패율이 5% 이상이거나 누적 검사 성공률이 95% 미만이면 조기 종료한다. 중단 기준은 `spike-1000`·`spike-3000`·`capacity-1000`은 시작 5초 후부터, 나머지는 30초 후부터 평가한다.

## AI Core 모드별 결과 비교

1. 같은 서비스 버전, 초기 ECS 용량, 데이터·캐시 조건, 부하 발생기와 네트워크를 준비한다. 기존 ECS 자동 확장 정책은 두 번 모두 동일하게 유지한다.
2. AI Core가 꺼진 상태에서 첫 실험을 진행한다. 완료 후 원래 태스크 수와 자원 상태로 돌아왔는지 확인한다.
3. 실제 AI Core 모드가 변경됐는지 확인한 후 두 번째 실험을 진행한다. 판단만 기록하는 실험은 `DRY_RUN`을 사용한다. 두 실행 모두 기본 최대 60 VU를 사용하며, 필요하면 양쪽을 동일하게 조정한다.

```bash
# OFF 상태에서 실행
AIOPS_MODE=OFF ALLOW_LARGE_LOAD=true REPORT_PATH=results/off.json \
  bash scripts/run.sh autoscaling

# 환경을 복원하고 실제 AUTO 상태를 확인한 뒤 별도로 실행
AIOPS_MODE=AUTO ALLOW_LARGE_LOAD=true REPORT_PATH=results/auto.json \
  bash scripts/run.sh autoscaling
```

4. 두 보고서를 개발 PC로 가져온 뒤 저장소 루트에서 다음 명령을 실행한다. 비교 도구는 개발 PC용이며 Bastion 묶음에는 포함되지 않는다.

```bash
node scripts/compare.mjs results/off.json results/auto.json
```

출력의 차이는 두 번째 값에서 첫 번째 값을 뺀 값이다. `deltaRPS`는 초당 요청 수 변화, `deltaMs`는 p95 변화, `deltaPP`는 HTTP 실패율의 퍼센트포인트 변화다. 도구는 프로필·시간·VU·지연 기준·구간이 다르거나 모드가 동일한 경우, 중도 종료되거나 관측값이 누락된 경우 비교를 거부한다. 기준 미달 항목은 `failed`에 남는다.

단계 태그는 반복 시작 시각 기준이다. 구간 RPS는 해당 구간에 시작한 반복의 요청 수를 예정된 구간 길이로 나눈 값이다. 전체 통계는 증가·감소 구간도 포함한다. `startedAt`에 각 구간의 `startMs`·`endMs`를 더해 UTC 관측 범위를 구한다. 같은 시간대의 CPU, ALB 오류, ECS desired/running 수, 정책 동작, AI Core 판단 ID와 실행 결과를 [실험 기록](test-report.md)에 남긴다. 모드별 수치 차이만으로 조치의 주체를 확정할 수 없다. 실제 장애 복구 시간은 [recovery 관측](bastion.md#장애-복구-측정)을 함께 사용한다.
