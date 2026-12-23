# AIOps LoadTest

TripAdvisor의 검색, 회원 인증, 일정 관리 API를 k6로 검증합니다. `bash scripts/run.sh <이름>`으로 실행합니다. 이름을 생략하면 `smoke`만 실행합니다.

[스크립트 총정리](docs/scripts.md)에서 시나리오별 API 호출 순서, 요청 수, 통과 기준과 복구 로그 해석을 확인할 수 있습니다.

## 실습용 부하와 AIOps 비교

[실험 가이드](docs/large-load.md)에 단계별 부하, 중단 기준, 모드별 결과 비교 방법을 정리했습니다. 아래 명령은 모두 `ALLOW_LARGE_LOAD=true`가 필요합니다. **`spike-1000`과 `spike-3000`은 각각 1,000 VU와 3,000 VU를 기본 10분간 유지합니다.** 두 명령은 검색 전용이며 각각 따로 실행합니다.

| 명령 이름 | 기본 VU | 시간 | 측정 목적 |
| --- | --- | --- | --- |
| `capacity` | 10 → 20 → 30 → 40 → 50 | 5분 | 단계별 처리량과 지연 |
| `autoscaling` | 10 → 60 → 10 | 15분 | ECS 확장·축소 여부와 응답 품질 |
| `spike-large` | 10 → 100 → 10 | 3분 | 5초 급증과 회복 |
| `mixed-load` | 최대 5 | 5분 | 탐색·회원 조회·일정 작성. VU별 계정과 쓰기 허용 필요 |
| `soak` | 최대 15 | 15분 | 2분 30초 단위 성능 변화 |
| `spike-1000` | 1 → 1,000 → 100 | 10분 30초 | 1초간 급증, 10분 유지, 4초간 감소, 25초 회복 관찰 |
| `spike-3000` | 1 → 3,000 → 300 | 10분 30초 | 1초간 급증, 10분 유지, 4초간 감소, 25초 회복 관찰 |
| `capacity-1000` | 100 → 250 → 500 → 750 → 1,000 | 65초 | 단계마다 2초 증가, 10초 유지. 시작 50초 후 최대 부하 |

## 기본 테스트

| 이름 | 기본 동작 | 준비 사항 |
| --- | --- | --- |
| `smoke` | 관광지 검색 1회, 응답 형식 검사 | 없음 |
| `load` | 검색어를 순환하며 1분 동안 1 → 5 → 0 VU | 없음 |
| `stress` | 2분 동안 1 → 5 → 10 → 15 → 20 VU로 올리고 유지한 뒤 종료 | 테스트 환경의 허용 부하 확인 |
| `spike` | 1분 동안 2 → 20 VU로 급증시킨 뒤 2 VU로 복귀하고 종료 | 테스트 환경의 허용 부하 확인 |
| `recovery` | 약 5분 동안 헬스 체크와 관광지 상세 조회의 장애 및 회복 관찰 | 대상 인자 `ecs`, `ec2`, `database` 중 하나와 서울 관광지 데이터 |
| `browse` | 검색 → 첫 관광지 상세 → 리뷰 목록 | 서울 지역 검색 결과 1개 이상 |
| `login` | 로그인 → 내 정보 → 토큰 갱신 → 내 정보 재확인 → 로그아웃 | 테스트 계정 |
| `plan` | 로그인 → 관광지 탐색 → 일정 목록 → 일정 생성 → 관광지 추가 → 상세 검증 → 삭제 → 로그아웃 | 검색 결과, 테스트 계정, 쓰기 허용 |
| `user-flow` | 10회당 비회원 탐색 6회, 회원 탐색과 일정 목록 조회 3회, 일정 작성 1회 | `plan`과 동일 |

## 실행

Linux x86_64와 arm64에서 [Grafana k6 v2.4.0](https://github.com/grafana/k6/releases/tag/v2.4.0)을 설치합니다. 설치기는 압축 파일의 SHA-256을 확인합니다.

```bash
sudo bash scripts/setup.sh
k6 version
BASE_URL=http://127.0.0.1:8080 bash scripts/run.sh
BASE_URL=http://127.0.0.1:8080 bash scripts/run.sh load
```

`BASE_URL`에는 테스트 서버의 스킴과 호스트, 필요한 경우 포트만 넣습니다. `scripts/run.sh`는 환경변수가 없으면 `.env`에서 `BASE_URL`을 읽습니다. Windows에서는 k6를 설치한 뒤 PowerShell에서 실행합니다.

```powershell
$env:BASE_URL = 'http://127.0.0.1:8080'
k6 run --no-usage-report k6/tests/smoke.js
k6 run --no-usage-report k6/tests/load.js
```

## 부하와 장애 복구 확인

먼저 `smoke`와 `load` 결과를 확인합니다. 부하 발생기와 대상 서버의 CPU, 네트워크, p95, 실패율을 기록하고 승인된 테스트 환경에서 각 실험을 따로 실행합니다.

```bash
export BASE_URL=http://127.0.0.1:8080
bash scripts/run.sh stress
bash scripts/run.sh spike
bash scripts/run.sh recovery database
```

- `stress`는 20초마다 부하를 한 단계 올립니다. 20 VU를 20초 유지하고 20초에 걸쳐 종료합니다. 20 VU는 초기 실험값이며 서비스의 한계로 간주하지 않습니다.
- `spike`는 10초 준비 후 2초 만에 2명에서 20명으로 올립니다. 10초 유지 후 2초에 걸쳐 2명으로 내려 26초간 회복을 관찰하고 10초 동안 종료합니다.
- `load`, `stress`, `spike`는 1~3초 간격으로 검색어를 순환합니다. 10초 이후 누적 HTTP 실패율이 1% 이상이거나 검사 성공률이 99% 미만이면 조기 종료합니다.
- `recovery`는 읽기 요청만 보냅니다. [ECS](chaos/ecs/README.md), [EC2](chaos/ec2/README.md), [DB](chaos/database/README.md) 실험에서 각각 무엇을 확인할지 정한 뒤 [복구 측정 방법](docs/bastion.md#장애-복구-측정)을 따릅니다.

## 로그인과 일정 테스트

이미 등록된 테스트 계정을 `data/users.example.json` 형식으로 `data/users.json`에 저장합니다. 가상 사용자(VU)마다 별개의 계정이 필요합니다. 원격 로그인은 HTTPS만 지원합니다. HTTP는 localhost와 127.0.0.1에서만 사용합니다.

```bash
export BASE_URL=http://127.0.0.1:8080
bash scripts/run.sh browse
bash scripts/run.sh login
ALLOW_PLAN_WRITES=true bash scripts/run.sh plan
VUS=2 ROUNDS=10 ALLOW_PLAN_WRITES=true bash scripts/run.sh user-flow
```

```powershell
$env:BASE_URL = 'http://127.0.0.1:8080'
k6 run --no-usage-report k6/tests/login.js
k6 run --no-usage-report -e ALLOW_PLAN_WRITES=true k6/tests/plan.js
k6 run --no-usage-report -e VUS=2 -e ROUNDS=10 -e ALLOW_PLAN_WRITES=true k6/tests/user-flow.js
```

`browse`, `login`, `plan`, `user-flow`는 기본 1 VU입니다. `ROUNDS`는 사용자당 반복 횟수이며 기본 1회, `user-flow`만 기본 10회입니다. 통합 시나리오의 60/30/10 비율은 사용자 행동 횟수 기준입니다. 10의 배수로 실행하면 비율이 유지됩니다. 세션 사이에 1~3초 쉬며 전체 실행 제한은 30분입니다.

일정 쓰기 테스트는 생성 응답의 제목과 ID를 확인한 후 해당 일정만 삭제합니다. 생성 결과가 불분명하거나 삭제가 실패하면 로그에 남은 `k6-` 제목으로 확인합니다. 강제 종료하면 임시 일정이 남을 수 있습니다. `ALLOW_PLAN_WRITES`, `VUS`, `ROUNDS`는 실행 시 직접 전달합니다.

## 로컬 회귀 테스트

Node.js 20 이상과 k6 환경에서 `node --test tests/scenarios.test.mjs`를 실행합니다. 임시 디렉토리에 만든 가상 계정과 로컬 모의 서버만 사용합니다. k6가 PATH에 없으면 `K6_BIN`에 실행 파일의 절대 경로를 지정합니다.

## AWS 실습 서버

서버와 비공개 S3 버킷은 [AIOps의 Terraform](https://github.com/00sUltimate/AIOps/issues/105)에서 관리합니다. [최초 설정](docs/bastion.md) 후 main 변경 시 GitHub Actions가 묶음을 검증·게시합니다. Bastion은 부팅할 때와 이후 약 2분마다 동기화합니다. 부하 발생은 직접 실행할 때만 시작합니다.

## 디렉토리

| 경로 | 용도 |
| --- | --- |
| `k6/config`, `k6/api` | 설정과 HTTP 요청 |
| `k6/scenarios`, `k6/tests` | 사용자 행동과 테스트 진입점 |
| `scripts` | 로컬 k6 설치, 테스트 파일 전송 준비 및 실행 |
| `data` | 예제 계정 및 검색어 |
| `chaos/{ecs,ec2,database}` | 대상별 실험 조건, 관측 항목과 복구 판정 기준 |
| `results`, `docs` | 로컬 결과와 [실험 기록 양식](docs/test-report.md) |

실제 계정은 로컬 `data/users.json` 또는 `K6_USERS_FILE`이 가리키는 개인 파일에만 둡니다. `.env`, 테스트 결과, 키 파일 및 로컬 도구는 커밋하지 않습니다.
