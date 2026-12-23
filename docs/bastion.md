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

## 관광지 검색 테스트 전송

개발 PC에서 이 저장소의 루트로 이동하고 Git Bash에서 실행합니다.

```bash
bash scripts/pack.sh
```

출력은 테스트 파일 7개를 묶은 Base64 한 줄입니다. 비밀값을 보호하는 암호화 기능은 없습니다. `.env`, 계정, 토큰과 테스트 결과는 묶음에 포함하지 않습니다. 본인이 만든 출력만 사용합니다.

같은 Session Manager 세션에서 Bash를 실행하고 아래 `PASTE_BASE64_HERE`를 출력된 한 줄로 교체합니다. 새 작업 디렉토리에 압축을 풉니다. GitHub 로그인이나 별도 SSH 포트는 필요하지 않습니다.

```bash
workdir=$(mktemp -d)
cd "$workdir" || exit 1
printf '%s' 'PASTE_BASE64_HERE' | base64 -d | tar -xzf -
k6 inspect --env BASE_URL="$BASE_URL" k6/tests/load.js
```

## 실행 순서

1. `bash scripts/run.sh smoke`로 `GET /api/v1/places` 응답을 한 번 확인합니다.
2. 정상 응답을 확인한 후 부하를 주기로 한 시간에만 `bash scripts/run.sh load`를 실행합니다.
3. 15초간 1명에서 5명으로 늘리고 30초 유지한 뒤 15초에 걸쳐 0명으로 줄입니다. 각 사용자는 검색마다 1~3초 쉽니다. 종료 유예 시간은 최대 5초입니다.
4. HTTP 실패율 기준은 1% 미만입니다. 10초 이후 기준을 넘으면 조기 중단하도록 설정했습니다. 검사 성공률 기준은 99% 이상입니다. [결과 기록 양식](test-report.md)에 응답 지연과 실패율, 서버 지표를 기록합니다.

종료 후 결과를 보관하고 배포 입력의 `loadtest_enabled`를 false로 되돌려 실습 서버 정리 계획을 확인합니다. 인스턴스가 제거되면 해당 서버 내부의 테스트 파일도 삭제됩니다.
