# AIOps LoadTest 스크립트 총정리

[실습용 부하 실험 가이드](large-load.md)에서 `capacity`, `autoscaling`, `spike-large`, `mixed-load`, `soak`, `spike-1000`, `spike-3000`, `capacity-1000`의 실행 방법과 [compare.mjs](../scripts/compare.mjs) 사용법을 확인할 수 있다. 아래 9개 기본 테스트의 실행 설정은 그대로 유지된다.

먼저 `smoke`로 검색 응답 형식을 확인한다. 검색 성능을 비교할 때는 `load`를 기준으로 `stress`와 `spike`를 각각 실행한다. 사용자 한 명의 작업이 끝까지 성공하는지 보려면 `browse`, `login`, `plan`을 확인한 뒤 `user-flow`로 섞어 실행한다. 장애 훈련 중에는 `recovery`로 사용자에게 보이는 장애와 회복을 관측한다.

## 1. 실행할 스크립트 고르기

VU는 동시에 동작하는 가상 사용자다. 아래 시간과 요청 수는 코드에 설정된 기본값을 바탕으로 한 예상치다. 요청 수는 모든 단계가 성공한 경우를 기준으로 계산했다.

| 스크립트 | 확인할 질문 | 기본 실행 규모 | 필요한 데이터와 권한 |
| --- | --- | --- | --- |
| [smoke](../k6/tests/smoke.js) | 검색 API가 올바른 형식으로 응답하는가? | 1 VU, 검색 1회 | 빈 결과 허용 |
| [load](../k6/tests/load.js) | 5 VU에서 응답 시간과 실패율은 어떤가? | 1분, 최대 5 VU | 검색어 파일 |
| [stress](../k6/tests/stress.js) | 부하가 커질수록 어느 구간에서 지연이나 오류가 늘어나는가? | 2분, 최대 20 VU | 검색어 파일, 허용 부하 확인 |
| [spike](../k6/tests/spike.js) | 급증한 부하가 줄어들면 성능이 돌아오는가? | 1분, 최대 20 VU | 검색어 파일, 허용 부하 확인 |
| [browse](../k6/tests/browse.js) | 비회원이 관광지 상세와 리뷰까지 볼 수 있는가? | 1 VU × 1회, 3요청 | 서울 관광지 1개 이상 |
| [login](../k6/tests/login.js) | 갱신된 토큰으로 같은 회원을 조회할 수 있는가? | 1 VU × 1회, 5요청 | 테스트 계정 |
| [plan](../k6/tests/plan.js) | 작성한 일정에 관광지가 저장되고 정리되는가? | 1 VU × 1회, 11요청 | 관광지, 계정, 쓰기 허용 |
| [user-flow](../k6/tests/user-flow.js) | 비회원·회원·일정 작성이 섞여도 각 흐름이 성공하는가? | 1 VU × 10회, 50요청 | 관광지, 계정, 쓰기 허용 |
| [recovery](../k6/tests/recovery.js) | 장애가 사용자에게 관측됐고 두 경로가 다시 안정됐는가? | 1 VU, 약 5분, 301요청 | 서울 관광지, 대상 라벨 |

## 2. 검색 부하와 통과 기준

네 스크립트가 공통으로 호출하는 API는 `GET /api/v1/places?areaCode=11&page=0&size=1&keyword=...`이다. HTTP 200과 JSON의 `items` 배열, 숫자형 `totalCount`를 검사한다. 결과가 비어 있어도 통과할 수 있다.

| 이름 | 시간에 따른 VU 변화 | 통과 기준 |
| --- | --- | --- |
| `smoke` | 빈 검색어로 1회 | 검사 성공률 100%, HTTP 실패율 0% |
| `load` | 15초간 1→5, 30초 유지, 15초간 5→0 | 검사 성공률 ≥ 99%, HTTP 실패율 < 1% |
| `stress` | 20초마다 1→5→10→15→20, 20초 유지, 20초간 20→0 | `load`와 동일 |
| `spike` | 10초간 1→2, 2초간 2→20, 10초 유지, 2초간 20→2, 26초 유지, 10초간 2→0 | `load`와 동일 |

`load`, `stress`, `spike`는 [검색어 목록](../data/keywords.json)의 궁·박물관·공원을 VU마다 시작 위치를 달리해 순환한다. 각 검색 후 1~3초 쉬며, 시작 10초 후부터 누적 기준을 하나라도 위반하면 조기 종료할 수 있다. 부하 감소와 종료 시 진행 중인 반복에 각각 5초의 유예를 둔다.

**결과 해석** — 20 VU는 기본 검색 부하에서 설정한 최대 동시 사용자 수다. 응답 시간과 대기 시간에 따라 초당 요청 수(RPS)가 달라진다. 서비스의 처리 한계를 판단하려면 실제 RPS, p95, 실패율과 서버 자원 사용량을 같은 시간대에 비교해야 한다. p95 통과 기준은 실습용 프로필 8종에 적용된다.

## 3. 사용자 행동과 API 순서

아래 API 경로에는 공통으로 `/api/v1`이 붙는다. 중간 검사가 실패하면 뒤의 작업을 건너뛸 수 있다. 로그인에 성공한 세션은 종료 시 로그아웃을 시도한다.

| 흐름 | 정상 경로의 호출 순서 | 주요 검사 |
| --- | --- | --- |
| 비회원 탐색 `browse` | `GET /places` → `GET /places/{id}` → `GET /places/{id}/reviews` | 첫 결과의 유효한 ID, 상세 ID와 제목, 리뷰 페이지 형식 |
| 인증 `login` | `POST /auth/login` → `GET /members/me` → `POST /auth/refresh` → `GET /members/me` → `POST /auth/logout` | 토큰 쌍 발급, 회원 이메일 일치, refresh token 변경, 로그아웃 204 |
| 회원 조회 `user-flow` 내부 | 로그인 → 내 정보 → 탐색 3요청 → `GET /plans` → 로그아웃 | 일정 목록의 `items` 배열 |
| 일정 작성 `plan` | 로그인 → 내 정보 → 탐색 3요청 → `GET /plans` → 아래 4요청 → 로그아웃 | 생성한 일정과 추가한 관광지가 상세에 함께 있는지 확인 |

일정 작성 시 다음 네 요청을 수행한다.

1. `POST /plans`로 하루짜리 일정을 만든다. 응답이 201이고 ID가 유효하며 제목이 이번 반복의 `k6-시간-VU-반복번호`와 일치해야 다음 단계로 간다.
2. `POST /plans/{id}/items`로 첫날의 첫 번째 장소를 추가한다. 201과 항목 ID, 관광지 ID, 일차 및 순서를 확인한다.
3. `GET /plans/{id}`로 일정 ID와 제목, 첫날의 항목 ID와 관광지 ID를 대조한다.
4. 생성이 확인되면 장소 추가나 검증이 실패해도 `finally`에서 `DELETE /plans/{id}`를 시도하고 204를 확인한다. 생성 응답이 불분명하면 삭제하지 않는다. 경고나 강제 종료가 있었다면 해당 테스트 계정에서 `k6-` 제목의 잔여 일정을 확인한다.

### user-flow 한 주기의 요청 수

| 행동 | 세션 수 | 세션당 요청 | 합계 |
| --- | ---: | ---: | ---: |
| 비회원 탐색 | 6 | 3 | 18 |
| 회원 탐색과 일정 목록 조회 | 3 | 7 | 21 |
| 일정 작성과 삭제 | 1 | 11 | 11 |
| **전체** | **10** | | **50** |

60%·30%·10%는 세션 비율이다. `(__VU - 1 + __ITER) % 10`이 0이면 작성, 3·6·9이면 회원 조회, 나머지는 비회원 탐색이다. **첫 번째 VU는 첫 반복부터 일정을 작성한다.** 각 반복 후 1~3초 쉬며, 토큰 갱신은 단독 `login`에서만 검사한다. `VUS=2 ROUNDS=10`이면 총 20세션, 정상 완료 시 100요청과 임시 일정 2건의 생성·삭제가 예상된다.

네 스크립트 모두 검사 성공률 100%, HTTP 실패율 0%, 완료한 반복 수가 `VUS × ROUNDS`와 같아야 통과한다. 실행 제한은 30분이고 종료 유예는 90초다.

## 4. 장애 복구 로그 읽기

`recovery`는 읽기 전용이다. `ecs`, `ec2`, `database`는 결과를 구분하는 라벨이며 세 경우 모두 같은 요청을 보낸다. 장애 주입이나 복구 조치는 별도 실험에서 수행한다.

처음에 검색 1회로 관광지를 선택한다. 이후 약 2초마다 `GET /healthz`와 `GET /api/v1/places/{id}`를 병렬 호출한다. 각 요청의 타임아웃은 3초다. 두 응답 모두 200이고 각각 `status=UP`, 선택한 `placeId` 일치 조건을 만족해야 정상 관측 1회로 센다. 기본 150회라면 총 요청은 1 + 2 × 150 = 301회다.

| 이벤트 | 발생 조건 | 해석 |
| --- | --- | --- |
| `baseline_ready` | 최초 3회 모두 정상 | 훈련 시작 전 기준 상태 확보. 첫 3회 중 한 번이라도 실패하면 중단 |
| `degraded` | 기준 확보 후 한 경로라도 처음 실패 | `healthOk`, `detailOk`와 HTTP 상태로 실패 경로 확인 |
| `recovered` | 장애 이후 두 경로가 연속 3회 정상 | 첫 실패 관측부터 세 번째 정상 관측까지의 `elapsedMs` 기록. 다시 실패하면 연속 횟수 초기화 |
| `complete` | 마지막 관측 완료 | `episodes`는 관측한 장애 구간 수, `stable`은 마지막 3회 연속 정상 여부 |

**통과 조건**은 전체 `PROBES` 완료와 `recovery_stable=1`이다. 중간에 장애가 발생해도 끝까지 관측한다. `probe_availability`는 두 경로가 함께 정상이었던 관측 비율이다. `observed_recovery_ms`는 회복을 확인한 구간별 소요 시간이다.

예를 들어 첫 실패가 10초, 이후 정상 관측이 12·14·16초라면 `elapsedMs=6000`이다. `episodes=0`이면 서비스 실패가 관측되지 않았으므로 복구 시간은 **미측정**으로 기록한다. AI Core의 감지·조치 시간은 판단 기록과 AWS 이벤트에서 별도로 확인한다.

| 훈련 대상 | 함께 대조할 증거 |
| --- | --- |
| [ECS](../chaos/ecs/README.md) | 태스크 교체 시점, desired/running/pending, ALB 정상 대상 수 |
| [EC2](../chaos/ec2/README.md) | 워커 복귀 또는 교체 시점, ASG 활동, ECS 등록, ALB 정상 대상 수 |
| [Database](../chaos/database/README.md) | 상세 조회와 헬스 체크의 차이, 연결 풀 대기, PostgreSQL 오류. 쓰기 회복 여부는 별도 확인 |

## 5. 실행과 설정

저장소 루트에서 아래 예시 중 필요한 명령을 선택한다. 먼저 대상 서버와 허용 부하를 확인한다. Bash에서 이름을 생략하면 `smoke` 한 개만 실행한다.

```bash
export BASE_URL=http://127.0.0.1:8080
bash scripts/run.sh smoke
bash scripts/run.sh load
# 개별 실험은 load 대신 stress, spike, browse, login 중 하나를 지정한다.
ALLOW_PLAN_WRITES=true bash scripts/run.sh plan
VUS=2 ROUNDS=10 ALLOW_PLAN_WRITES=true bash scripts/run.sh user-flow
bash scripts/run.sh recovery database
```

PowerShell에서는 k6를 직접 실행한다. 이 경우 `.env`를 읽는 셸 스크립트를 거치지 않는다.

```powershell
$env:BASE_URL = 'http://127.0.0.1:8080'
k6 run --no-usage-report k6/tests/smoke.js
k6 run --no-usage-report k6/tests/load.js
k6 run --no-usage-report -e VUS=2 -e ROUNDS=10 -e ALLOW_PLAN_WRITES=true k6/tests/user-flow.js
k6 run --no-usage-report -e FAULT_TARGET=database k6/tests/recovery.js
```

| 설정 | 적용 범위와 기본값 |
| --- | --- |
| `BASE_URL` | 전체 필수. 스킴·호스트·선택 포트만 지정. `run.sh`는 환경변수가 비어 있으면 `.env`에서 이 값만 읽음 |
| `VUS`, `ROUNDS` | `browse`, `login`, `plan`, `user-flow`에 적용. 양의 정수, 기본 1 VU와 사용자당 1회. `user-flow`는 기본 10회 |
| `K6_USERS_FILE` | 회원 시나리오의 계정 파일. 기본 `data/users.json`. [예제 형식](../data/users.example.json)에 맞춰 VU별로 서로 다른 등록 계정 준비. 원격 로그인은 HTTPS 필수 |
| `ALLOW_PLAN_WRITES` | `plan`, `user-flow`에서 정확히 `true`여야 실행 가능 |
| `FAULT_TARGET` | `recovery` 필수. Bash에서는 두 번째 인자로 `ecs`, `ec2`, `database` 중 하나 지정 |
| `PROBES` | 초기 3회를 포함한 관측 횟수. 기본 150, 허용 7~1800. 최대 실행 시간은 횟수 × 6초 |

## 6. 공통 코드, 배포와 검증

| 파일 | 역할 |
| --- | --- |
| [setup.sh](../scripts/setup.sh) | Linux x86_64·arm64용 k6 v2.4.0을 내려받아 SHA-256 확인 후 설치. 기본 위치는 `/usr/local/bin` |
| [run.sh](../scripts/run.sh) | 대상 주소와 테스트 이름을 확인하고 해당 진입점 한 개를 `k6 run --no-usage-report`로 실행 |
| [config/env.js](../k6/config/env.js) · [accounts.js](../k6/config/accounts.js) · [workload.js](../k6/config/workload.js) | 서버 주소 검증, 계정 분배와 쓰기 제한, 사용자별 반복·통과 기준 설정 |
| [api/client.js](../k6/api/client.js) · [place.js](../k6/api/place.js) · [auth.js](../k6/api/auth.js) · [plan.js](../k6/api/plan.js) | 공통 요청과 응답 검증, 관광지·회원·일정 API 구현. 공통 요청은 10초 제한, 리다이렉트 비활성화, 집계용 이름에서 쿼리 제거 및 숫자 ID 통합 |
| [scenarios/search.js](../k6/scenarios/search.js) · [search-traffic.js](../k6/scenarios/search-traffic.js) · [login.js](../k6/scenarios/login.js) · [plan.js](../k6/scenarios/plan.js) | API 호출을 탐색, 검색 부하, 인증 세션, 일정 조회·작성 순서로 조합 |
| [pack.sh](../scripts/pack.sh) | 허용 목록에 있는 코드, 검색어, 예제 계정과 실행기를 묶음. 기본은 수동 전송용 Base64, `--archive`는 S3용 tar.gz. 실제 계정·환경 파일·결과 제외 |
| [tests/bundle.sh](../tests/bundle.sh) | 두 전송 형식의 파일 목록 대조, 실행기 구문 검사, 9개 진입점에 `k6 inspect` 수행 |
| [tests/scenarios.test.mjs](../tests/scenarios.test.mjs) | `node --test tests/scenarios.test.mjs`로 로컬 모의 서버에서 인증, 일정 정리, 혼합 비율, 장애 관측과 오류 처리 검증 |
| [k6-bundle.yml](../.github/workflows/k6-bundle.yml) | PR에서 검증하고 원본 저장소 최신 main 게시 시 검증한 묶음과 체크섬을 대조한 뒤 S3에 업로드 |

[Bastion](bastion.md)은 부팅 시와 이후 약 2분마다 배포 파일을 동기화한다. 부하 발생은 실행 명령을 내릴 때 시작한다. 실행기는 결과 파일을 자동 저장하지 않으므로 [실험 기록 양식](test-report.md)에 버전, RPS, p95, 실패율, 인프라 지표와 복구 근거를 남긴다.
