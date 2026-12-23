# AIOps LoadTest

TripAdvisor의 관광지 검색 API 연결을 확인하는 k6 스크립트와 AWS 실습용 Bastion을 관리합니다. 현재 테스트는 가상 사용자 1명이 `GET /api/v1/places`를 한 번 요청합니다. HTTP 200과 응답의 `items`, `totalCount`를 검사합니다.

## 실행

Linux x86_64와 arm64에서 [Grafana k6 v2.4.0](https://github.com/grafana/k6/releases/tag/v2.4.0)을 설치합니다. 설치기는 압축 파일의 SHA-256을 확인합니다.

```bash
sudo bash scripts/setup.sh
k6 version
BASE_URL=http://127.0.0.1:8080 bash scripts/run.sh
```

`BASE_URL`에는 테스트 서버의 스킴과 호스트, 필요한 경우 포트만 넣습니다. `scripts/run.sh`는 환경변수가 없으면 `.env`에서 `BASE_URL`을 읽습니다. Windows에서는 k6를 설치한 뒤 PowerShell에서 실행합니다.

```powershell
$env:BASE_URL = 'http://127.0.0.1:8080'
k6 run --no-usage-report k6/tests/smoke.js
```

## AWS 실습 서버

[배포 및 접속 방법](docs/bastion.md)을 참고합니다. 배포하면 서울 리전의 기존 AIOps 퍼블릭 서브넷에 전용 EC2 한 대가 생깁니다. 서버 부팅만으로 API 요청을 보내지 않습니다.

## 디렉토리

| 경로 | 용도 |
| --- | --- |
| `k6/config`, `k6/api` | 설정과 HTTP 요청 |
| `k6/scenarios`, `k6/tests` | 사용자 행동과 테스트 진입점 |
| `infra`, `scripts` | CloudFormation, 설치와 실행 도구 |
| `data` | 예제 계정 및 검색어 |
| `chaos/{ecs,ec2,database}` | 향후 장애 시나리오용 빈 디렉토리 |
| `results`, `docs` | 로컬 결과와 [실험 기록 양식](docs/test-report.md) |

실제 계정은 로컬 `data/users.json`에만 둡니다. `.env`, 테스트 결과, 키 파일 및 로컬 도구는 커밋하지 않습니다.
