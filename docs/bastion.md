# Terraform Bastion에서 k6 실행

## 자동 배포 최초 설정

1. [AIOps 인프라](https://github.com/00sUltimate/AIOps/issues/105)의 bootstrap 입력에 `loadtest_bucket_name`을 추가하고 승인 절차를 거쳐 전용 버킷과 게시 역할을 준비합니다. GitHub OIDC 공급자가 없다면 인프라 문서의 생성 옵션을 확인합니다.
2. **AIOps-LoadTest**의 Actions Variables에 `LOADTEST_BUCKET`(버킷 이름)과 `LOADTEST_PUBLISH_ROLE_ARN`(bootstrap의 `loadtest_publish_role_arn` 값)을 등록합니다. AWS 액세스 키는 필요 없습니다.
3. main 병합 시 또는 Actions → k6 bundle → Run workflow에서 main을 선택해 첫 게시를 완료합니다. 변수가 비어 있으면 게시가 실패하므로 설정 후 다시 실행합니다. PR에서는 AWS 권한 없이 묶음 구성·구문과 모의 서버 회귀 테스트만 확인합니다.
4. AIOps의 env 배포 입력에 `loadtest_enabled=true`와 같은 `loadtest_bucket_name`을 지정하고 plan 검토 후 apply합니다. 첫 동기화에 실패하면 준비 확인이 실패합니다.

이후 main 변경 시 동일한 SHA-256으로 재현된 묶음만 서울 리전 버킷의 `k6/current.tar.gz`로 게시합니다. 이전 커밋을 재실행해도 최신 main을 덮어쓰지 않습니다. 스크립트를 추가할 때는 `scripts/pack.sh`의 포함 목록과 인프라의 허용 경로를 맞춥니다.

## 서버 접속 확인

Terraform의 `loadtest.session_url` 또는 EC2 콘솔에서 Session Manager로 접속합니다. 서버에 기본으로 설치되는 파일은 `/opt/aiops-loadtest/health.js`입니다. 서비스 점검용으로 `GET /healthz`를 한 번 요청합니다. 아래 예제 주소를 승인된 테스트 환경의 실제 주소로 바꿉니다.

```bash
export PATH="/usr/local/bin:$PATH"
export BASE_URL=https://test.example.invalid
k6 version
k6 run --no-usage-report /opt/aiops-loadtest/health.js
```

## 자동 설치 확인 및 실행

```bash
root=/opt/aiops-loadtest/current
cat "$root/REVISION"
systemctl status aiops-k6-sync.timer
export BASE_URL=https://test.example.invalid
bash "$root/scripts/run.sh" smoke
```

매번 위 절대 경로로 실행하면 새 버전을 사용합니다. 아래 상대 경로 예제를 실행하려면 먼저 `cd "$root"`로 이동합니다. 이미 이동한 셸은 갱신 후 다시 이동해야 새 버전을 봅니다. 실행 중인 테스트는 이전 버전에서 계속 진행합니다.

반영이 지연되면 게시한 커밋과 `REVISION`, `journalctl -u aiops-k6-sync.service`를 확인합니다. 다운로드나 무결성 검증 실패 시 기존 버전이 유지됩니다. 문제가 있는 변경은 main에서 되돌려 다시 게시합니다.

## 수동 전송이 필요한 경우

자동 동기화를 설정하지 않은 서버에서만 다음 절차를 사용합니다.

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

`bash scripts/run.sh browse`는 계정 없이 실행됩니다. 회원 시나리오의 계정은 배포 디렉터리 밖의 개인 파일에 저장하고 소유자만 읽도록 제한합니다. 예를 들어 `export K6_USERS_FILE="$HOME/.config/aiops/users.json"`으로 절대 경로를 지정합니다. 계정 값을 세션 명령줄이나 전송 묶음에 넣지 않습니다. HTTPS 테스트 주소를 사용합니다.

```bash
bash scripts/run.sh login
ALLOW_PLAN_WRITES=true bash scripts/run.sh plan
ALLOW_PLAN_WRITES=true bash scripts/run.sh user-flow
```

[시나리오별 설정과 정리 방법](../README.md#로그인과-일정-테스트)을 확인합니다. 종료 후 결과를 보관하고 배포 입력의 `loadtest_enabled`를 false로 되돌려 실습 서버 정리 계획을 확인합니다. 인스턴스가 제거되면 해당 서버 내부의 테스트 파일도 삭제됩니다.
