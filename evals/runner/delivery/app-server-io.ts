import { type ChildProcessByStdio, spawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';

import { MAX_BUFFER_BYTES } from '../generation/evidence.ts';

const NEWLINE_BYTE = 0x0a;
const APP_SERVER_TIMEOUT_MS = 10_000;

type AppServerChild = ChildProcessByStdio<Writable, Readable, Readable>;

export interface AppServerOutput {
  readonly stdout: string;
  readonly stderr: string;
}

interface AppServerSessionHooks {
  readonly label: string;
  readonly onLine: (
    line: string,
    actions: Readonly<{
      send: (id: number, method: string, params: unknown) => void;
      complete: (status: number, error?: string) => void;
    }>,
  ) => void;
}

interface StdoutBufferState {
  readonly decoder: StringDecoder;
  readonly stdout: string;
  readonly line: string;
  readonly bytes: number;
}

interface StdoutSliceResult {
  readonly state: StdoutBufferState;
  readonly nextOffset: number;
  readonly overflow: boolean;
  readonly completedLine?: string;
}

function consumeStdoutSlice(
  state: StdoutBufferState,
  chunk: Buffer,
  offset: number,
): StdoutSliceResult {
  const newline = chunk.indexOf(NEWLINE_BYTE, offset);
  const end = newline === -1 ? chunk.length : newline + 1;
  const capturedEnd = Math.min(end, offset + MAX_BUFFER_BYTES - state.bytes);
  const text = state.decoder.write(chunk.subarray(offset, capturedEnd));
  const stdout = state.stdout + text;
  const bytes = state.bytes + (capturedEnd - offset);
  if (capturedEnd < end) {
    return { state: { ...state, stdout, bytes }, nextOffset: chunk.length, overflow: true };
  }
  const combinedLine = state.line + text;
  if (newline !== -1) {
    return {
      state: { ...state, stdout, line: '', bytes },
      nextOffset: end,
      overflow: false,
      completedLine: combinedLine.slice(0, -1),
    };
  }
  return {
    state: { ...state, stdout, line: combinedLine, bytes },
    nextOffset: end,
    overflow: false,
  };
}

function processStdoutStep(
  step: StdoutSliceResult,
  callbacks: Readonly<{ handleLine: (line: string) => void; exceedsLimit: () => void }>,
): boolean {
  if (step.overflow) {
    callbacks.exceedsLimit();
    return false;
  }
  if (step.completedLine !== undefined) callbacks.handleLine(step.completedLine);
  return true;
}

function createAppServerStdout(
  handleLine: (line: string) => void,
  settled: () => boolean,
  exceedsLimit: () => void,
): Readonly<{ capture: () => string; pushChunk: (chunk: Buffer) => void }> {
  let state: StdoutBufferState = {
    decoder: new StringDecoder('utf8'),
    stdout: '',
    line: '',
    bytes: 0,
  };
  return {
    capture: (): string => state.stdout + state.decoder.end(),
    pushChunk: (chunk: Buffer): void => {
      let offset = 0;
      // Count up to each newline so a terminal reply excludes subsequent bytes in its chunk.
      while (offset < chunk.length && !settled()) {
        const step = consumeStdoutSlice(state, chunk, offset);
        state = step.state;
        offset = step.nextOffset;
        if (!processStdoutStep(step, { handleLine, exceedsLimit })) return;
      }
    },
  };
}

function createSettler<T>(
  child: AppServerChild,
  timeoutMs: number,
  callbacks: Readonly<{ onTimeout: () => T; resolve: (value: T) => void }>,
): Readonly<{ settle: (value: T) => void; isSettled: () => boolean }> {
  let settled = false;
  const settle = (value: T): void => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    child.kill('SIGTERM');
    callbacks.resolve(value);
  };
  const timer = setTimeout(() => {
    settle(callbacks.onTimeout());
  }, timeoutMs);
  return { settle, isSettled: () => settled };
}

function sendAppServerRequest(
  child: AppServerChild,
  payload: Readonly<{ id: number; method: string; params: unknown }>,
): void {
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`);
}

function attachProcessEvents(
  child: AppServerChild,
  label: string,
  callbacks: Readonly<{
    isSettled: () => boolean;
    complete: (status: number, error?: string) => void;
    pushStderr: (chunk: Buffer) => void;
  }>,
): void {
  child.stderr.on('data', callbacks.pushStderr);
  child.on('error', (error) => {
    callbacks.complete(1, error.message);
  });
  child.on('exit', (code) => {
    if (!callbacks.isSettled()) {
      callbacks.complete(code ?? 1, `app-server exited before ${label} completed`);
    }
  });
}

interface SessionConfig<T> {
  readonly hooks: AppServerSessionHooks;
  readonly buildResult: (status: number, output: AppServerOutput, error?: string) => T;
}

function createStderrCollector(
  label: string,
  onLimitExceeded: (message: string) => void,
): Readonly<{ read: () => string; push: (chunk: Buffer) => void }> {
  let stderr = '';
  return {
    read: () => stderr,
    push: (chunk: Buffer) => {
      if (Buffer.byteLength(stderr) + chunk.length > MAX_BUFFER_BYTES) {
        onLimitExceeded(`${label} stderr exceeded the byte limit`);
        return;
      }
      stderr += chunk.toString();
    },
  };
}

const INITIALIZE_PARAMS = {
  clientInfo: { name: 'feynman-ascii-evaluation', version: '1.0.0' },
  capabilities: { experimentalApi: true },
} as const;

function wireAppServerSession<T>(
  child: AppServerChild,
  config: Readonly<SessionConfig<T>>,
  resolve: (value: T) => void,
): void {
  const { label } = config.hooks;
  const stderr = createStderrCollector(label, (message) => {
    complete(1, message);
  });
  const output = (): AppServerOutput => ({ stdout: stdout.capture(), stderr: stderr.read() });
  const { settle, isSettled } = createSettler<T>(child, APP_SERVER_TIMEOUT_MS, {
    onTimeout: () => config.buildResult(1, output(), `${label} timed out`),
    resolve,
  });
  const complete = (status: number, error?: string): void => {
    settle(config.buildResult(status, output(), error));
  };
  const send = (id: number, method: string, params: unknown): void => {
    sendAppServerRequest(child, { id, method, params });
  };
  const onLine = (line: string): void => {
    config.hooks.onLine(line, { send, complete });
  };
  const stdout = createAppServerStdout(onLine, isSettled, () => {
    complete(1, `${label} stdout exceeded the byte limit`);
  });
  child.stdout.on('data', stdout.pushChunk);
  attachProcessEvents(child, label, { isSettled, complete, pushStderr: stderr.push });
  send(1, 'initialize', INITIALIZE_PARAMS);
}

export function runAppServerSession<T>(
  environment: Readonly<NodeJS.ProcessEnv>,
  cwd: string,
  config: Readonly<SessionConfig<T>>,
): Promise<T> {
  return new Promise((resolve) => {
    const child = spawn('codex', ['app-server', '--listen', 'stdio://'], {
      cwd,
      env: { ...environment },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    wireAppServerSession(child, config, resolve);
  });
}
