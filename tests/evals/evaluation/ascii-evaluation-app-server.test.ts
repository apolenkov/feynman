// tests/evals/evaluation/ascii-evaluation-app-server.test.ts — app-server controls of the ASCII evaluation
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';

import {
  discoverInstalledSkills,
  trustInstalledHooks,
} from '../../../evals/runner/generation/evaluate-ascii.ts';
import { isRecord } from '../../helpers/evals/ascii-fixture.ts';

const DISCOVERY_SKILL = {
  name: 'feynman:feynman',
  enabled: true,
  path: '/fixture/🧪/SKILL.md',
};

const UNTRUSTED_HOOK = {
  key: 'SessionStart:🧪',
  currentHash: 'sha256:fake',
  command: 'fake command',
  eventName: 'sessionStart',
  trustStatus: 'untrusted',
};

const FAKE_CODEX_SCRIPT = `#!/usr/bin/env node
const readline = require('node:readline');
if (process.env.FAKE_CODEX_MODE === 'malformed') {
  process.stdout.write('{invalid json\\n');
} else {
  let trusted = false;
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const request = JSON.parse(line);
    let result = {};
    if (request.method === 'skills/list') {
      result = { data: [{ skills: [${JSON.stringify(DISCOVERY_SKILL)}] }] };
    }
    if (request.method === 'hooks/list') {
      const hook = ${JSON.stringify(UNTRUSTED_HOOK)};
      if (trusted) hook.trustStatus = 'trusted';
      result = { data: [{ hooks: [hook] }] };
    }
    if (request.method === 'config/batchWrite') {
      const value = request.params.edits[0].value;
      trusted = value[${JSON.stringify(UNTRUSTED_HOOK.key)}]?.trusted_hash === 'sha256:fake';
    }
    process.stdout.write(JSON.stringify({ id: request.id, result }) + '\\n');
  });
}
`;

function fakeCodexAppServer(mode: 'success' | 'malformed' = 'success'): {
  readonly home: string;
  readonly environment: Readonly<NodeJS.ProcessEnv>;
  readonly dispose: () => void;
} {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-fake-app-server-'));
  fs.writeFileSync(path.join(home, 'codex'), FAKE_CODEX_SCRIPT, { mode: 0o700 });
  return {
    home,
    environment: {
      PATH: `${home}:${process.env.PATH ?? ''}`,
      FAKE_CODEX_MODE: mode,
    },
    dispose: () => {
      fs.rmSync(home, { recursive: true, force: true });
    },
  };
}

async function readAppServerChunks<T>(
  t: TestContext,
  read: (environment: NodeJS.ProcessEnv, cwd: string) => Promise<T>,
  chunks: readonly Buffer[],
): Promise<T> {
  const child = Object.assign(new EventEmitter(), {
    stdin: { write: () => undefined },
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    kill: () => undefined,
  });
  const spawn = t.mock.method(childProcess, 'spawn', () => child);
  syncBuiltinESMExports();
  try {
    const result = read({}, process.cwd());
    for (const chunk of chunks) child.stdout.emit('data', chunk);
    child.emit('exit', 1);
    return await result;
  } finally {
    spawn.mock.restore();
    syncBuiltinESMExports();
  }
}

test('ASCII evaluation app-server controls: discovers skills through the initialized app-server protocol', async () => {
  const fake = fakeCodexAppServer();
  try {
    const result = await discoverInstalledSkills(fake.environment, fake.home);
    assert.equal(result.status, 0);
    assert.equal(result.error, undefined);
    assert.ok(isRecord(result.result));
    assert.match(result.stdout, /"id":1/);
    assert.match(result.stdout, /"id":2/);
  } finally {
    fake.dispose();
  }
});

test('ASCII evaluation app-server controls: writes hook trust hashes and verifies the trusted SessionStart command', async () => {
  const fake = fakeCodexAppServer();
  try {
    const result = await trustInstalledHooks(fake.environment, fake.home);
    assert.equal(result.status, 0);
    assert.equal(result.error, undefined);
    assert.ok(isRecord(result.initial));
    assert.ok(isRecord(result.verified));
    assert.match(result.stdout, /"id":4/);
  } finally {
    fake.dispose();
  }
});

test('ASCII evaluation app-server controls: fails closed on malformed app-server output', async () => {
  const fake = fakeCodexAppServer('malformed');
  try {
    const [discovery, trust] = await Promise.all([
      discoverInstalledSkills(fake.environment, fake.home),
      trustInstalledHooks(fake.environment, fake.home),
    ]);
    assert.equal(discovery.status, 1);
    assert.match(discovery.error ?? '', /Invalid app-server JSON/);
    assert.equal(trust.status, 1);
    assert.match(trust.error ?? '', /Invalid hook trust app-server response/);
  } finally {
    fake.dispose();
  }
});

const skills = { data: [{ skills: [DISCOVERY_SKILL] }] };

const initialHooks = { data: [{ hooks: [UNTRUSTED_HOOK] }] };

const trustedHooks = {
  data: [{ hooks: [{ ...UNTRUSTED_HOOK, trustStatus: 'trusted' }] }],
};

const notification = Buffer.from('{"method":"fixture/notification"}\n');

const cap = 4 * 1024 * 1024;

const reply = (id: number, result: unknown) => Buffer.from(`${JSON.stringify({ id, result })}\n`);

const discoveryReplies = [reply(1, {}), reply(2, skills)];

const trustReplies = [reply(1, {}), reply(2, initialHooks), reply(3, {}), reply(4, trustedHooks)];

function transcript(replies: readonly Buffer[], bytes: number): Buffer {
  const all = Buffer.concat(replies);
  if (bytes === 0) return all;
  return Buffer.concat([
    all.subarray(0, -1),
    Buffer.alloc(bytes - all.length, ' '),
    Buffer.from('\n'),
  ]);
}

function delivered(stdout: Buffer, split: number, coalesced: boolean): Buffer[] {
  const chunks: Buffer[] = [];
  let tail = stdout;
  if (split > 0) {
    // Split every multibyte field, including both the initial and verified trust keys.
    for (let emoji = tail.indexOf('🧪'); emoji >= 0; emoji = tail.indexOf('🧪')) {
      chunks.push(tail.subarray(0, emoji + split));
      tail = tail.subarray(emoji + split);
    }
  }
  if (coalesced) chunks.push(Buffer.concat([tail, notification]));
  else chunks.push(tail, notification);
  return chunks;
}

function assertChunkLimitExceeded(
  discovery: Awaited<ReturnType<typeof discoverInstalledSkills>>,
  trust: Awaited<ReturnType<typeof trustInstalledHooks>>,
  spec: Readonly<{ discoveryStdout: Buffer; trustStdout: Buffer }>,
): void {
  assert.equal(discovery.status, 1);
  assert.equal(discovery.error, 'skills/list stdout exceeded the byte limit');
  assert.equal(trust.status, 1);
  assert.equal(trust.error, 'hook trust stdout exceeded the byte limit');
  assert.equal(discovery.stdout, spec.discoveryStdout.subarray(0, cap).toString());
  assert.equal(trust.stdout, spec.trustStdout.subarray(0, cap).toString());
}

async function assertChunkBoundaryCase(
  t: TestContext,
  spec: Readonly<{
    bytes: number;
    discoveryStdout: Buffer;
    trustStdout: Buffer;
    split: number;
    coalesced: boolean;
  }>,
): Promise<void> {
  const discoveryChunks = delivered(spec.discoveryStdout, spec.split, spec.coalesced);
  const trustChunks = delivered(spec.trustStdout, spec.split, spec.coalesced);
  const discovery = await readAppServerChunks(t, discoverInstalledSkills, discoveryChunks);
  const trust = await readAppServerChunks(t, trustInstalledHooks, trustChunks);
  if (spec.bytes > cap) {
    assertChunkLimitExceeded(discovery, trust, spec);
    return;
  }
  assert.equal(discovery.status, 0, discovery.error ?? 'skills/list failed');
  assert.equal(trust.status, 0, trust.error ?? 'hook trust failed');
  assert.deepEqual(discovery.result, skills);
  assert.deepEqual(trust.initial, initialHooks);
  assert.deepEqual(trust.verified, trustedHooks);
  assert.equal(discovery.stdout, spec.discoveryStdout.toString(), 'discovery stdout differs');
  assert.equal(trust.stdout, spec.trustStdout.toString(), 'hook trust stdout differs');
}

const CHUNK_COMBINATIONS = [0, 1, 2, 3].flatMap((split) =>
  [false, true].map((coalesced) => ({ split, coalesced })),
);

for (const bytes of [0, cap, cap + 1]) {
  test(`ASCII evaluation app-server controls: captures the same app-server reply bytes across chunk boundaries (${String(bytes || 'ordinary')} bytes)`, async (t) => {
    const discoveryStdout = transcript(discoveryReplies, bytes);
    const trustStdout = transcript(trustReplies, bytes);
    for (const { split, coalesced } of CHUNK_COMBINATIONS) {
      await assertChunkBoundaryCase(t, { bytes, discoveryStdout, trustStdout, split, coalesced });
    }
    assert.ok(discoveryStdout.length > 0);
  });
}
