# AWS Bastion 배포

기존 Terraform에서 만든 서울 리전 `aiops-vpc`와 `aiops-public-*` 서브넷을 사용합니다. 별도 CloudFormation 스택 `aiops-loadtest-bastion`이 인스턴스와 전용 보안 그룹, IAM 역할과 인스턴스 프로필을 소유합니다. 기존 VPC를 철거하기 전에 이 스택부터 정리합니다.

- Amazon Linux 2023, t3.small, CPU 크레딧 standard, 암호화된 gp3 8 GiB
- 자동 할당 공인 IPv4, 인바운드 규칙 없음, 아웃바운드 TCP 80과 443
- [Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-getting-started-instance-profile.html) 접속 전용 역할과 IMDSv2 사용. SSH 키와 GitHub 인증 정보는 넣지 않습니다.
- EC2, 공인 IPv4, 스토리지와 트래픽 비용이 발생할 수 있습니다. 대규모 실험 전 발생기 CPU 크레딧과 네트워크도 확인합니다.

## 준비와 배포

Node.js 20 이상과 AWS CLI v2를 사용합니다. [AWS CLI 브라우저 로그인](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html)을 사용하거나 기존 프로젝트 프로필을 `AWS_PROFILE`로 지정합니다. 기본 프로필 이름은 `aiops-loadtest`입니다.

```bash
aws login --profile aiops-loadtest --region ap-northeast-2
node scripts/bastion.mjs plan
```

`plan`은 계정, VPC, 인터넷 게이트웨이 경로가 있는 서브넷, 기존 Bastion 및 템플릿 유효성을 확인합니다. 실제 변경은 `create`에서 시작합니다. 위에 출력된 계정과 퍼블릭 서브넷 ID를 사용합니다.

```bash
node scripts/bastion.mjs create <ACCOUNT_ID> <SUBNET_ID>
node scripts/bastion.mjs status
```

스택 생성과 부팅에는 시간이 걸립니다. `status`에서 스택 출력, k6 버전, SSM Online을 확인합니다. 설치 완료 표식이나 연결을 확인하지 못하면 종료 코드는 1입니다. 실패 시 CloudFormation 이벤트와 EC2 시스템 로그, 호스트의 `/var/log/aiops-loadtest.log`를 확인합니다. 재시도 전에 기존 리소스를 확인합니다.

## 접속과 확인

스택 출력의 SessionManager 링크로 접속합니다. 부팅 시 `scripts/setup.sh`와 연결 테스트 파일만 전송되며 `.env` 및 계정 파일은 제외됩니다. `node scripts/bastion.mjs render`로 부팅 스크립트를 확인할 수 있습니다.

```bash
cd /opt/aiops-loadtest
/usr/local/bin/k6 version
/usr/local/bin/k6 inspect --env BASE_URL=http://127.0.0.1 k6/tests/smoke.js
```

실제 테스트는 승인된 대상의 URL로 아래 명령을 실행할 때 시작합니다.

```bash
BASE_URL=https://test.example.invalid bash scripts/run.sh
```

실험을 마치면 결과 파일을 보관한 뒤 CloudFormation에서 해당 실습 스택만 삭제합니다. 인스턴스의 루트 볼륨도 함께 삭제됩니다. 일시 중지 시에는 EBS가 남으며 재시작 시 공인 주소가 바뀔 수 있습니다.
