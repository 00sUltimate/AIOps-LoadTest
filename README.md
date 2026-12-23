# AIOps LoadTest

TripAdvisor 관광지 검색 API를 k6로 검증합니다. `smoke`는 가상 사용자 1명이 한 번 요청합니다. `load`는 1분 동안 최대 5명이 검색어를 바꿔 가며 요청합니다. 두 테스트 모두 HTTP 200과 응답의 `items`, `totalCount`를 검사합니다.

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

## AWS 실습 서버

서버는 [AIOps의 Terraform](https://github.com/00sUltimate/AIOps/pull/91)에서 관리합니다. [접속 및 테스트 전송 방법](docs/bastion.md)에 따라 설치된 k6로 실행합니다. 서버 부팅만으로 API 요청을 보내지 않습니다.

## 디렉토리

| 경로 | 용도 |
| --- | --- |
| `k6/config`, `k6/api` | 설정과 HTTP 요청 |
| `k6/scenarios`, `k6/tests` | 사용자 행동과 테스트 진입점 |
| `scripts` | 로컬 k6 설치, 테스트 파일 전송 준비 및 실행 |
| `data` | 예제 계정 및 검색어 |
| `chaos/{ecs,ec2,database}` | 향후 장애 시나리오용 빈 디렉토리 |
| `results`, `docs` | 로컬 결과와 [실험 기록 양식](docs/test-report.md) |

실제 계정은 로컬 `data/users.json`에만 둡니다. `.env`, 테스트 결과, 키 파일 및 로컬 도구는 커밋하지 않습니다.
