// Keep the report in memory. Even redacted matches can contain unrelated credentials.
import { spawnSync } from 'node:child_process';

const [, , source = 'staged', ...args] = process.argv;
const scan = spawnSync(
  '/usr/bin/env',
  [
    'gitleaks',
    ...args,
    '--no-banner',
    '--redact=100',
    '--report-format',
    'json',
    '--report-path',
    '-',
  ],
  {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_CONFIG_PARAMETERS:
        `${process.env.GIT_CONFIG_PARAMETERS ?? ''} 'color.diff=false'`.trimStart(),
    },
  },
);

function location(item: unknown): string {
  if (item === null || typeof item !== 'object') throw new Error('Invalid finding');
  const fields = ['RuleID', 'File', 'StartLine', 'Commit', 'Fingerprint'];
  return fields
    .map((name) => {
      const value: unknown = Reflect.get(item, name);
      if (value === undefined || value === '') return '';
      return `${name === 'StartLine' ? 'Line' : name}: ${JSON.stringify(value)}`;
    })
    .filter(Boolean)
    .join(' ');
}

function show(findings: readonly unknown[]): number {
  console.error(`${source}: leaks found: ${String(findings.length)} (REDACTED)`);
  for (const item of findings) console.error(location(item));
  return 1;
}
function report(): number {
  if (scan.error || scan.status === null) return 1;
  if (scan.stderr.includes('stderr is not empty')) {
    console.error('Git scan failed: stderr is not empty');
    return 1;
  }
  try {
    const findings: unknown = JSON.parse(scan.stdout);
    if (!Array.isArray(findings)) return 1;
    return findings.length > 0 ? show(findings) : scan.status;
  } catch {
    console.error('Invalid Gitleaks report');
    return 1;
  }
}
function main(): void {
  const status = report();
  if (status !== 0) process.exit(status);
}
if (import.meta.main) main();
