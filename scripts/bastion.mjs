import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const local = '.tools/awscli/Amazon/AWSCLIV2/aws.exe';
const cli = existsSync(local) ? local : 'aws';
const region = 'ap-northeast-2';
const profile = process.env.AWS_PROFILE || 'aiops-loadtest';
const name = 'aiops-loadtest-bastion';
const [mode, expectedAccount, subnetId] = process.argv.slice(2);

function aws(...args) {
  const result = execFileSync(cli, [
    '--profile', profile, '--region', region, '--output', 'json', '--no-cli-pager', ...args,
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  return result.trim() ? JSON.parse(result) : null;
}

const setup = readFileSync('scripts/setup.sh', 'utf8').replaceAll('\r\n', '\n');
// Only pack the smoke test. Local settings, credentials and test accounts stay off EC2.
const files = [
  'k6/config/env.js', 'k6/api/place.js', 'k6/scenarios/search.js',
  'k6/tests/smoke.js', 'scripts/run.sh',
].map(path => {
  const data = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
  if (/^END_SOURCE$/m.test(data)) throw new Error('Unexpected delimiter in ' + path);
  return `cat > "${path}" <<'END_SOURCE'\n${data}\nEND_SOURCE`;
}).join('\n');
const script = `#!/bin/bash
set -euo pipefail
exec > >(tee -a /var/log/aiops-loadtest.log /dev/console) 2>&1
trap 'echo AIOPS_LOADTEST_FAILED' ERR
systemctl enable --now amazon-ssm-agent
bash <<'INSTALL_K6'
${setup}
INSTALL_K6
mkdir -p /opt/aiops-loadtest
cd /opt/aiops-loadtest
mkdir -p k6/{config,api,scenarios,tests} scripts
${files}
chmod 755 scripts/run.sh
/usr/local/bin/k6 version
/usr/local/bin/k6 inspect --env BASE_URL=http://127.0.0.1 k6/tests/smoke.js >/dev/null
echo AIOPS_LOADTEST_READY
`;
// cloud-init transparently unpacks gzip user data.
const bootstrap = gzipSync(script).toString('base64');
if (bootstrap.length > 4096) throw new Error('Installer exceeds the CloudFormation parameter limit');
if (mode === 'render') {
  process.stdout.write(script);
  process.exit(0);
}
if (!['plan', 'create', 'status'].includes(mode)) {
  throw new Error('Usage: node scripts/bastion.mjs plan | create ACCOUNT_ID SUBNET_ID | status');
}
const account = aws('sts', 'get-caller-identity').Account;
console.log({ account, region, profile, name });
if (mode === 'status') {
  const [stack] = aws('cloudformation', 'describe-stacks', '--stack-name', name).Stacks;
  console.log(stack.StackStatus, stack.Outputs);
  const id = stack.Outputs?.find(o => o.OutputKey === 'InstanceId')?.OutputValue;
  if (!id) process.exit(1);
  const log = aws('ec2', 'get-console-output', '--latest', '--instance-id', id).Output || '';
  const [agent] = aws('ssm', 'describe-instance-information', '--filters',
    'Key=InstanceIds,Values=' + id).InstanceInformationList;
  const version = log.match(/k6 v[0-9.]+/)?.[0];
  console.log({ version, ssm: agent?.PingStatus });
  if (!version || !log.includes('AIOPS_LOADTEST_READY') || agent?.PingStatus !== 'Online') {
    process.exitCode = 1;
  }
  process.exit();
}
const vpcs = aws('ec2', 'describe-vpcs', '--filters', 'Name=tag:Name,Values=aiops-vpc').Vpcs;
if (vpcs.length !== 1) throw new Error('Expected exactly one aiops-vpc');
const vpc = vpcs[0].VpcId;
const filter = 'Name=vpc-id,Values=' + vpc;
const routes = aws('ec2', 'describe-route-tables', '--filters', filter).RouteTables;
const subnets = aws('ec2', 'describe-subnets', '--filters', filter,
  'Name=tag:Name,Values=aiops-public-*').Subnets.filter(subnet =>
    subnet.State === 'available' && subnet.AvailableIpAddressCount > 0 && routes.some(table =>
      table.Associations.some(a => a.SubnetId === subnet.SubnetId) &&
      table.Routes.some(r => r.DestinationCidrBlock === '0.0.0.0/0' &&
        r.State === 'active' && r.GatewayId?.startsWith('igw-'))));
console.table(subnets.map(s => ({ vpc, subnet: s.SubnetId, az: s.AvailabilityZone, cidr: s.CidrBlock })));
if (!subnets.length) throw new Error('No public subnet with an active Internet gateway route');
const instances = aws('ec2', 'describe-instances', '--filters', filter,
  'Name=tag:Name,Values=*bastion*,*Bastion*',
  'Name=instance-state-name,Values=pending,running,stopping,stopped').Reservations
  .flatMap(r => r.Instances);
if (instances.length) throw new Error('Review existing bastion(s): ' + instances.map(i => i.InstanceId));
const template = 'file://infra/bastion.yaml';
aws('cloudformation', 'validate-template', '--template-body', template);
if (mode === 'plan') process.exit(0);
if (expectedAccount !== account || !subnets.some(s => s.SubnetId === subnetId)) {
  throw new Error('Account or subnet does not match the plan');
}
console.log(aws('cloudformation', 'create-stack', '--stack-name', name,
  '--template-body', template, '--capabilities', 'CAPABILITY_IAM',
  '--parameters', JSON.stringify([
    { ParameterKey: 'VpcId', ParameterValue: vpc },
    { ParameterKey: 'PublicSubnetId', ParameterValue: subnetId },
    { ParameterKey: 'BootstrapBase64', ParameterValue: bootstrap },
  ]),
  '--on-failure', 'ROLLBACK'));
