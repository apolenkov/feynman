// tests/codex-app-server.test.ts - Codex app-server contract test for hook output.
// This test uses an isolated CODEX_HOME and stops as soon as the hook event is
// observed, so it does not depend on a successful model request.

import assert from 'node:assert/strict';
import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  assertDefined,
  assertRecord,
  assertString,
  assertUnknownArray,
  isRecord,
} from './helpers/assertions.ts';
import { normalizeSpawnResult, REPO_ROOT as REPO_DIR, rmrf } from './helpers/test-utils.ts';

const FEYNMAN_JS = path.join(REPO_DIR, 'bin', 'feynman.ts');
const TEST_MODEL = 'gpt-5.4-mini';

function makeTempHome(): string {
  const home = fs.mkdtempSync(path.join(tmpdir(), 'feynman-codex-app-'));
  fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
  return home;
}

function codexAppServerAvailable(): boolean {
  const result = spawnSync('codex', ['app-server', '--help'], {
    cwd: REPO_DIR,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return result.status === 0;
}

/**
 * Probe whether a codex app-server process can actually start and respond to
 * an `initialize` RPC within the client's bounded request timeout. Binary
 * presence alone is not sufficient; slow startup must not silently skip CI.
 */
async function codexAppServerReachable(): Promise<boolean> {
  if (!codexAppServerAvailable()) return false;
  const tmpHome = makeTempHome();
  const client = createCodexAppServerClient(tmpHome);
  try {
    client.start();
    await client.initialize();
    return true;
  } catch {
    return false;
  } finally {
    client.close();
    rmrf(tmpHome);
  }
}

function runFeynman(
  tmpHome: string,
  args: string[],
): { status: number; stdout: string; stderr: string } {
  return normalizeSpawnResult(
    spawnSync(process.execPath, [FEYNMAN_JS, ...args], {
      cwd: REPO_DIR,
      encoding: 'utf8',
      env: { ...process.env, HOME: tmpHome, NO_COLOR: '1' },
    }),
  );
}

function writeCodexConfig(codexHome: string): void {
  fs.writeFileSync(
    path.join(codexHome, 'config.toml'),
    [
      'approval_policy = "never"',
      'sandbox_mode = "danger-full-access"',
      `model = "${TEST_MODEL}"`,
      'openai_base_url = "http://127.0.0.1:9"',
      'experimental_realtime_ws_base_url = "ws://127.0.0.1:9"',
      '[features]',
      'hooks = true',
      '',
    ].join('\n'),
  );
}

interface PendingWaiter {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

interface NotificationWaiter {
  method: string;
  predicate: (params: unknown) => boolean;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timeout: ReturnType<typeof setTimeout> | null;
}

interface CodexAppServerClient {
  readonly start: () => void;
  readonly request: (method: string, params: unknown) => Promise<unknown>;
  readonly waitForNotification: (
    method: string,
    predicate: (params: unknown) => boolean,
    timeoutMs?: number,
  ) => Promise<unknown>;
  readonly initialize: () => Promise<void>;
  readonly close: () => void;
}

interface ClientRuntime {
  readonly tmpHome: string;
  readonly codexHome: string;
  readonly pendingResponses: Map<number, PendingWaiter>;
  readonly getNotificationWaiters: () => readonly NotificationWaiter[];
  readonly setNotificationWaiters: (next: NotificationWaiter[]) => void;
  readonly appendStderr: (text: string) => void;
  readonly getStderr: () => string;
  readonly takeBufferLines: (chunk: Buffer) => string[];
  readonly nextRequestId: () => number;
  readonly getChild: () => ChildProcessWithoutNullStreams | undefined;
  readonly setChild: (child: ChildProcessWithoutNullStreams) => void;
}

function splitLines(buffer: string): { lines: string[]; remainder: string } {
  const parts = buffer.split('\n');
  const remainder = parts.pop() ?? '';
  return { lines: parts, remainder };
}

function createClientRuntime(tmpHome: string): ClientRuntime {
  let nextId = 1;
  let buffer = '';
  let notificationWaiters: NotificationWaiter[] = [];
  let stderr = '';
  let child: ChildProcessWithoutNullStreams | undefined;
  return {
    tmpHome,
    codexHome: path.join(tmpHome, '.codex'),
    pendingResponses: new Map(),
    getNotificationWaiters: () => notificationWaiters,
    setNotificationWaiters: (next) => {
      notificationWaiters = next;
    },
    appendStderr: (text) => {
      stderr += text;
    },
    getStderr: () => stderr,
    takeBufferLines: (chunk) => {
      const split = splitLines(buffer + chunk.toString());
      buffer = split.remainder;
      return split.lines;
    },
    nextRequestId: () => nextId++,
    getChild: () => child,
    setChild: (spawned) => {
      child = spawned;
    },
  };
}

function rejectAllWaiters(runtime: ClientRuntime, error: Error): void {
  for (const waiter of runtime.pendingResponses.values()) waiter.reject(error);
  runtime.pendingResponses.clear();
  for (const waiter of runtime.getNotificationWaiters()) waiter.reject(error);
  runtime.setNotificationWaiters([]);
}

function matchNotificationWaiter(
  waiter: NotificationWaiter,
  message: Readonly<{ method?: string; params?: unknown }>,
): boolean {
  if (waiter.method !== message.method || !waiter.predicate(message.params)) return false;
  if (waiter.timeout !== null) clearTimeout(waiter.timeout);
  waiter.resolve(message.params);
  return true;
}

function resolveNotificationWaiters(
  runtime: ClientRuntime,
  message: Readonly<{ method?: string; params?: unknown }>,
): void {
  const remaining = runtime
    .getNotificationWaiters()
    .filter((waiter) => !matchNotificationWaiter(waiter, message));
  runtime.setNotificationWaiters(remaining);
}

function resolvePendingResponse(
  pendingResponses: Map<number, PendingWaiter>,
  id: number,
  message: Record<string, unknown>,
): void {
  const waiter = pendingResponses.get(id);
  if (waiter === undefined) return;
  pendingResponses.delete(id);
  const error = message['error'];
  if (error !== undefined) waiter.reject(new Error(JSON.stringify(error)));
  else waiter.resolve(message['result']);
}

function dispatchMessageLine(runtime: ClientRuntime, line: string): void {
  if (!line.trim()) return;
  const message: unknown = JSON.parse(line);
  assertRecord(message, 'app-server message must be an object');
  const id = message['id'];
  if (typeof id === 'number') resolvePendingResponse(runtime.pendingResponses, id, message);
  const method = message['method'];
  if (typeof method === 'string') {
    resolveNotificationWaiters(runtime, { method, params: message['params'] });
  }
}

function startAppServer(runtime: ClientRuntime): void {
  const child = spawn('codex', ['app-server', '--listen', 'stdio://'], {
    cwd: REPO_DIR,
    env: {
      ...process.env,
      HOME: runtime.tmpHome,
      CODEX_HOME: runtime.codexHome,
      NO_COLOR: '1',
      OPENAI_API_KEY: 'feynman-test-key',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  runtime.setChild(child);
  child.stdout.on('data', (chunk: Buffer) => {
    for (const line of runtime.takeBufferLines(chunk)) dispatchMessageLine(runtime, line);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    runtime.appendStderr(chunk.toString());
  });
  child.on('exit', (code: number | null, signal: string | null) => {
    rejectAllWaiters(
      runtime,
      new Error(
        `codex app-server exited: code=${String(code)} signal=${String(signal)}\n${runtime.getStderr()}`,
      ),
    );
  });
}

function sendAppServerRequest(
  runtime: ClientRuntime,
  method: string,
  params: unknown,
): Promise<unknown> {
  const id = runtime.nextRequestId();
  const payload = { jsonrpc: '2.0', id, method, params };
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      runtime.pendingResponses.delete(id);
      reject(new Error(`timed out waiting for ${method}; stderr:\n${runtime.getStderr()}`));
    }, 5000);
    runtime.pendingResponses.set(id, {
      resolve: (value: unknown) => {
        clearTimeout(timeout);
        resolve(value);
      },
      reject: (error: Error) => {
        clearTimeout(timeout);
        reject(error);
      },
    });
    const child = runtime.getChild();
    assertDefined(child, 'client must be started before sending a request');
    child.stdin.write(`${JSON.stringify(payload)}\n`);
  });
}

function createWaitForNotification(
  runtime: ClientRuntime,
): CodexAppServerClient['waitForNotification'] {
  return (method, predicate, timeoutMs = 5000) =>
    new Promise((resolve, reject) => {
      const waiter: NotificationWaiter = { method, predicate, resolve, reject, timeout: null };
      waiter.timeout = setTimeout(() => {
        runtime.setNotificationWaiters(
          runtime.getNotificationWaiters().filter((item) => item !== waiter),
        );
        reject(new Error(`timed out waiting for ${method}; stderr:\n${runtime.getStderr()}`));
      }, timeoutMs);
      runtime.setNotificationWaiters([...runtime.getNotificationWaiters(), waiter]);
    });
}

function createCodexAppServerClient(tmpHome: string): CodexAppServerClient {
  const runtime = createClientRuntime(tmpHome);
  const request = (method: string, params: unknown): Promise<unknown> =>
    sendAppServerRequest(runtime, method, params);
  return {
    start: () => {
      startAppServer(runtime);
    },
    request,
    waitForNotification: createWaitForNotification(runtime),
    initialize: async () => {
      await request('initialize', {
        clientInfo: { name: 'feynman-test', version: '0.0.0' },
        capabilities: { experimentalApi: true },
      });
    },
    close: () => {
      const child = runtime.getChild();
      if (child === undefined || child.killed) return;
      child.kill('SIGTERM');
    },
  };
}

function buildTrustState(hooks: readonly ListedHook[]): Record<string, { trusted_hash: string }> {
  const trustState: Record<string, { trusted_hash: string }> = {};
  for (const hook of hooks) {
    assertString(hook.key);
    assertString(hook.currentHash);
    trustState[hook.key] = { trusted_hash: hook.currentHash };
  }
  return trustState;
}

async function trustCodexHooks(
  client: CodexAppServerClient,
): Promise<{ command: string; trustStatus: string; eventName: string }> {
  const hooks = hookList(await client.request('hooks/list', { cwd: REPO_DIR }));
  assert.ok(hooks.length >= 1, 'expected at least one Feynman hook (SessionStart)');
  await client.request('config/batchWrite', {
    edits: [{ keyPath: 'hooks.state', value: buildTrustState(hooks), mergeStrategy: 'upsert' }],
    reloadUserConfig: true,
  });
  const trustedHooks = hookList(await client.request('hooks/list', { cwd: REPO_DIR }));
  const sessionHook = trustedHooks.find((hook) => hook.eventName === 'sessionStart');
  assert.ok(sessionHook, 'SessionStart hook should be listed');
  assertString(sessionHook.trustStatus);
  assertString(sessionHook.command);
  assert.equal(sessionHook.trustStatus, 'trusted');
  assertString(sessionHook.eventName);
  return {
    command: sessionHook.command,
    trustStatus: sessionHook.trustStatus,
    eventName: sessionHook.eventName,
  };
}

interface ListedHook {
  key: string | undefined;
  currentHash: string | undefined;
  command: string | undefined;
  trustStatus: string | undefined;
  eventName: string | undefined;
}

function property(record: Record<string, unknown>, key: string): unknown {
  return record[key];
}

function hookList(value: unknown): ListedHook[] {
  assertRecord(value);
  const data = value['data'];
  assertUnknownArray(data);
  return data.flatMap((entry) => {
    assertRecord(entry);
    const hooks = entry['hooks'];
    assertUnknownArray(hooks);
    return hooks.map((hook) => {
      assertRecord(hook);
      const key = property(hook, 'key');
      const currentHash = property(hook, 'currentHash');
      const command = property(hook, 'command');
      const trustStatus = property(hook, 'trustStatus');
      const eventName = property(hook, 'eventName');
      assert.ok(key === undefined || typeof key === 'string');
      assert.ok(currentHash === undefined || typeof currentHash === 'string');
      assert.ok(command === undefined || typeof command === 'string');
      assert.ok(trustStatus === undefined || typeof trustStatus === 'string');
      assert.ok(eventName === undefined || typeof eventName === 'string');
      return { key, currentHash, command, trustStatus, eventName };
    });
  });
}

function installNativeMarketplacePlugin(tmpHome: string, codexHome: string): void {
  for (const args of [
    ['plugin', 'marketplace', 'add', REPO_DIR, '--json'],
    ['plugin', 'add', 'feynman@feynman', '--json'],
  ]) {
    const installed = spawnSync('codex', args, {
      cwd: tmpHome,
      encoding: 'utf8',
      env: { PATH: process.env['PATH'], HOME: tmpHome, CODEX_HOME: codexHome, NO_COLOR: '1' },
      timeout: 15_000,
    });
    assert.equal(installed.status, 0, installed.stderr);
  }
}

function findFeynmanSkill(result: unknown): Record<string, unknown> {
  assertRecord(result);
  const entries = result['data'];
  assertUnknownArray(entries);
  const skills = entries.flatMap((entry) => {
    assertRecord(entry);
    assert.deepEqual(entry['errors'], []);
    const entrySkills = entry['skills'];
    assertUnknownArray(entrySkills);
    return entrySkills;
  });
  const skill = skills.find((entry) => {
    assertRecord(entry);
    return entry['pluginId'] === 'feynman@feynman';
  });
  assertDefined(skill, 'installed plugin must be discoverable');
  assertRecord(skill);
  return skill;
}

function assertDiscoveredSkillFiles(skill: Record<string, unknown>, codexHome: string): void {
  assert.equal(skill['name'], 'feynman:feynman');
  assert.equal(skill['enabled'], true);
  const skillPath = skill['path'];
  assertString(skillPath);
  assert.ok(skillPath.startsWith(fs.realpathSync(codexHome) + path.sep));
  assert.equal(
    fs.readFileSync(skillPath, 'utf8'),
    fs.readFileSync(path.join(REPO_DIR, 'plugins/feynman/skills/feynman/SKILL.md'), 'utf8'),
  );
  assert.equal(
    fs.readFileSync(path.join(path.dirname(skillPath), 'references/settings.md'), 'utf8'),
    fs.readFileSync(
      path.join(REPO_DIR, 'plugins/feynman/skills/feynman/references/settings.md'),
      'utf8',
    ),
  );
}

test('Codex app-server hook visibility contract: installs the native marketplace plugin and discovers its skill without CLI bootstrap', async (t) => {
  if (!(await codexAppServerReachable())) {
    assert.notEqual(process.env['CI'], 'true', 'A responsive Codex app-server is required in CI');
    t.skip('codex app-server unavailable; native discovery is unverified');
    return;
  }
  const tmpHome = makeTempHome();
  const codexHome = path.join(tmpHome, '.codex');
  const client = createCodexAppServerClient(tmpHome);
  try {
    installNativeMarketplacePlugin(tmpHome, codexHome);
    client.start();
    await client.initialize();
    const result = await client.request('skills/list', { cwds: [tmpHome], forceReload: true });
    assertDiscoveredSkillFiles(findFeynmanSkill(result), codexHome);
    assert.equal(fs.existsSync(path.join(codexHome, '.feynman')), false);
    assert.equal(fs.existsSync(path.join(codexHome, 'hooks.json')), false);
  } finally {
    client.close();
    rmrf(tmpHome);
  }
});

function isSessionStartHookCompleted(params: unknown): boolean {
  if (!isRecord(params)) return false;
  const run = property(params, 'run');
  return isRecord(run) && property(run, 'eventName') === 'sessionStart';
}

async function triggerHookProbeTurn(client: CodexAppServerClient): Promise<void> {
  const started = await client.request('thread/start', {
    cwd: REPO_DIR,
    ephemeral: true,
    model: TEST_MODEL,
    approvalPolicy: 'never',
    sandbox: 'danger-full-access',
  });
  assertRecord(started);
  const thread = started['thread'];
  assertRecord(thread);
  const threadId = thread['id'];
  assertString(threadId);
  await client.request('turn/start', {
    threadId,
    input: [{ type: 'text', text: 'feynman hook probe' }],
  });
}

function assertHookCompletedHasDiagramTokens(completed: unknown): void {
  assertRecord(completed);
  const run = completed['run'];
  assertRecord(run);
  assert.equal(run['status'], 'completed');
  assert.equal(run['handlerType'], 'command');
  const runEntries = run['entries'];
  assertUnknownArray(runEntries);
  assert.ok(
    runEntries.some((entry) => {
      assertRecord(entry);
      const text = entry['text'];
      return (
        entry['kind'] === 'context' &&
        typeof text === 'string' &&
        /<triggers>|<contract>|→|├──/.test(text)
      );
    }),
    'Codex should expose Feynman rule-file diagram tokens in SessionStart hook/completed entries',
  );
}

test('Codex app-server hook visibility contract: exposes Feynman SessionStart output as hook context entries', async (t) => {
  if (!(await codexAppServerReachable())) {
    assert.notEqual(process.env['CI'], 'true', 'A responsive Codex app-server is required in CI');
    t.skip('codex app-server did not respond within probe timeout — server unavailable');
    return;
  }
  const tmpHome = makeTempHome();
  const codexHome = path.join(tmpHome, '.codex');
  const client = createCodexAppServerClient(tmpHome);
  try {
    const install = runFeynman(tmpHome, ['install', '--force']);
    assert.equal(install.status, 0, `install failed: ${install.stderr}`);
    writeCodexConfig(codexHome);
    client.start();
    await client.initialize();
    const sessionHook = await trustCodexHooks(client);
    assert.match(sessionHook.command, /feynman-session-start\.ts/);
    const hookCompleted = client.waitForNotification('hook/completed', isSessionStartHookCompleted);
    await triggerHookProbeTurn(client);
    assertHookCompletedHasDiagramTokens(await hookCompleted);
  } finally {
    client.close();
    rmrf(tmpHome);
  }
});
