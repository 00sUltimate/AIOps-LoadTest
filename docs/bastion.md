# Terraform Bastion에서 k6 실행

EC2, 네트워크, IAM, k6 설치는 [AIOps 인프라 PR #91](https://github.com/00sUltimate/AIOps/pull/91)에서 관리합니다. 병합 후 배포 입력에 `loadtest_enabled=true`를 설정하고 기존 plan 및 apply 승인 절차를 거쳐야 서버가 만들어집니다. 이 저장소에서는 AWS 리소스를 만들지 않습니다.

## 서버 접속 확인

Terraform의 `loadtest.session_url` 또는 EC2 콘솔에서 Session Manager로 접속합니다. 서버에 기본으로 설치되는 파일은 `/opt/aiops-loadtest/health.js`입니다. 서비스 점검용으로 `GET /healthz`를 한 번 요청합니다. 아래 예제 주소를 승인된 테스트 환경의 실제 주소로 바꿉니다.

```bash
export PATH="/usr/local/bin:$PATH"
export BASE_URL=https://test.example.invalid
k6 version
k6 run --no-usage-report /opt/aiops-loadtest/health.js
```

## 테스트 스크립트 전송

개발 PC에서 이 저장소의 루트로 이동하고 Git Bash에서 실행합니다.

```bash
bash scripts/pack.sh
```

Base64로 인코딩한 출력 전체를 복사합니다. 비밀값을 보호하는 암호화 기능은 없습니다. 테스트 스크립트, 검색어와 예제 계정 형식만 포함합니다. `.env`, 실제 계정 파일, 토큰과 테스트 결과는 제외합니다.

같은 Session Manager 세션에서 Bash를 실행하고 아래 `PASTE_BASE64_HERE`를 복사한 여러 줄로 교체합니다. 본인이 만든 묶음만 새 작업 디렉토리에 풉니다.

```bash
workdir=$(mktemp -d)
cd "$workdir" || exit 1
base64 -d <<'BUNDLE' | tar -xzf -
PASTE_BASE64_HERE
BUNDLE
k6 inspect --env BASE_URL="$BASE_URL" k6/tests/load.js
```

## 실행 순서

1. `bash scripts/run.sh smoke`로 `GET /api/v1/places` 응답을 한 번 확인합니다.
2. 정상 응답을 확인한 후 부하를 주기로 한 시간에만 `bash scripts/run.sh load`를 실행합니다.
3. 15초간 1명에서 5명으로 늘리고 30초 유지한 뒤 15초에 걸쳐 0명으로 줄입니다. 각 사용자는 검색마다 1~3초 쉽니다. 종료 유예 시간은 최대 5초입니다.
4. HTTP 실패율 기준은 1% 미만입니다. 10초 이후 기준을 넘으면 조기 중단하도록 설정했습니다. 검사 성공률 기준은 99% 이상입니다. [결과 기록 양식](test-report.md)에 응답 지연과 실패율, 서버 지표를 기록합니다.

## 장애 복구 측정

테스트 전용 환경에서 대상과 실험 종료 시각, 원복 담당자, 중단 기준을 먼저 정합니다. 관측기는 AWS API를 호출하지 않습니다. 대상 인자는 기록용 라벨이며 실제 장애 발생 여부는 인프라 이벤트와 대조합니다.

```bash
# 대상에 맞게 한 가지만 실행합니다.
bash scripts/run.sh recovery ecs
bash scripts/run.sh recovery ec2
PROBES=300 bash scripts/run.sh recovery database
```

PowerShell에서는 `k6 run --no-usage-report -e FAULT_TARGET=database k6/tests/recovery.js`처럼 실행합니다. 별도의 테스트 계정은 필요하지 않습니다.

1. 초기 검색 결과에서 관광지를 고릅니다. 이후 1 VU가 `GET /healthz`와 해당 관광지 상세를 동시에 호출합니다. 목록 캐시는 DB 장애 중에도 응답할 수 있어 매번 상세 API를 검사합니다.
2. 처음 세 번 모두 정상이어야 `baseline_ready`가 기록됩니다. 헬스 응답은 HTTP 200 및 `status=UP`, 상세 응답은 HTTP 200 및 동일한 `placeId`가 필요합니다. 첫 세 번 중 하나라도 실패하면 실험을 중단합니다.
3. `baseline_ready`가 찍힌 뒤 별도로 진행하는 훈련의 시작 시각을 기록합니다. 두 경로 중 하나가 실패하면 `degraded`가 기록됩니다. 두 경로 모두 세 번 연속 정상이면 `recovered`와 `elapsedMs`가 기록됩니다. 중간에 다시 실패하면 연속 횟수를 초기화합니다.
4. 마지막 세 번이 정상이 아니거나 예정한 횟수를 채우지 못하면 테스트가 실패합니다. 종료 시 `episodes=0`이면 관측된 서비스 장애가 없었다는 뜻입니다. 이 경우 복구 시간은 미측정으로 기록합니다.

`PROBES`는 최초 세 번을 포함한 관측 횟수로 기본 150회, 허용 범위는 7~1800회입니다. 두 요청은 약 2초마다 실행하며 각각 3초가 지나면 시간 초과로 처리합니다. 느린 응답이 이어지면 전체 실행 시간이 늘어납니다.

`probe_availability`는 두 요청이 모두 정상인 관측의 비율입니다. `observed_recovery_ms`는 첫 실패 관측부터 세 번째 연속 정상 관측까지 걸린 시간입니다. 실제 장애 시작 시각과 AI Core 감지 시각은 별도로 기록합니다. 자연 복구와 AI 조치를 구분하려면 동일한 조건에서 AI Core 모드별로 실험하고 알림, 판단 ID, 실행 결과, AWS 이벤트 시각을 맞춰 봅니다.

## 추가 시나리오

`bash scripts/run.sh browse`는 계정 없이 실행됩니다. 회원 시나리오를 사용하려면 전용 계정을 서버의 작업 디렉토리 아래 `data/users.json`에 별도로 준비하고 읽기 권한을 소유자로 제한합니다. 계정 값을 세션 명령줄이나 전송 묶음에 넣지 않습니다. HTTPS 테스트 주소를 사용합니다.

```bash
bash scripts/run.sh login
ALLOW_PLAN_WRITES=true bash scripts/run.sh plan
ALLOW_PLAN_WRITES=true bash scripts/run.sh user-flow
```

[시나리오별 설정과 정리 방법](../README.md#로그인과-일정-테스트)을 확인합니다. 종료 후 결과를 보관하고 배포 입력의 `loadtest_enabled`를 false로 되돌려 실습 서버 정리 계획을 확인합니다. 인스턴스가 제거되면 해당 서버 내부의 테스트 파일도 삭제됩니다.
