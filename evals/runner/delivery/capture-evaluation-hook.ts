#!/usr/bin/env node
// Evaluation-only observer: execute the installed hook and relay its real bytes.
// It runs as a lone copy inside the isolated home, so it imports only Node built-ins.
import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { hash } from 'node:crypto';
import fs from 'node:fs';
import type { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

const MAX_BYTES = 4_194_304;
const CAPTURE_FILE_MODE = 0o600;
const HOOK_TIMEOUT_MS = 10_000;

interface RelayResult {
  readonly text: string;
  readonly error: string | null;
}

interface ChildCloseResult {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly error: string | null;
}

export interface HookCaptureOptions {
  readonly encodedCommand: string;
  /** The words of the encoded command; the shell has already applied its environment prefix. */
  readonly executable: string;
  readonly args: readonly string[];
  readonly capturePath: string;
  readonly input: Readable;
  readonly stdout: Writable;
  readonly stderr: Writable;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function decodeHookCommand(encoded: string): string {
  if (!/^[A-Za-z0-9_-]+$/u.test(encoded)) throw new Error('Invalid encoded hook command');
  const command = Buffer.from(encoded, 'base64url').toString('utf8');
  if (Buffer.from(command).toString('base64url') !== encoded || command.includes('\0')) {
    throw new Error('Invalid encoded hook command');
  }
  return command;
}

function writeBufferChunk(target: Writable, chunk: Buffer): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    target.write(chunk, (error?: Error | null) => {
      if (error !== null && error !== undefined) reject(error);
      else resolve();
    });
  });
}

function assertByteChunk(value: unknown, previousSize: number): Buffer {
  if (!Buffer.isBuffer(value)) throw new Error('Hook stream returned non-byte data');
  if (previousSize + value.length > MAX_BYTES) {
    throw new Error('Hook stream exceeded the capture limit');
  }
  return value;
}

async function readAndRelay(
  source: Readable,
  target: Writable,
  stop: () => void,
): Promise<RelayResult> {
  // Invocation-owned buffers are bounded and never alias caller-owned state.
  const chunks: Buffer[] = [];
  let size = 0;
  target.on('error', stop);
  try {
    const stream: AsyncIterable<unknown> = source;
    for await (const value of stream) {
      const chunk = assertByteChunk(value, size);
      size += chunk.length;
      chunks.push(chunk);
      await writeBufferChunk(target, chunk);
    }
    return { text: Buffer.concat(chunks).toString('utf8'), error: null };
  } catch (error) {
    stop();
    return { text: Buffer.concat(chunks).toString('utf8'), error: message(error) };
  } finally {
    target.off('error', stop);
  }
}

function waitForChildClose(
  child: ChildProcessByStdio<Writable, Readable, Readable>,
): Promise<ChildCloseResult> {
  return new Promise<ChildCloseResult>((resolve) => {
    child.once('error', (error) => {
      resolve({ exitCode: null, signal: null, error: message(error) });
    });
    child.once('close', (exitCode, signal) => {
      resolve({ exitCode, signal, error: null });
    });
  });
}

function relayHookInput(
  input: Readable,
  stdin: Writable,
  stop: () => void,
): Promise<string | null> {
  return pipeline(input, stdin).then(
    () => null,
    (error: unknown) => {
      stop();
      return message(error);
    },
  );
}

function spawnHook(
  executable: string,
  args: readonly string[],
): ChildProcessByStdio<Writable, Readable, Readable> {
  return spawn(executable, args, {
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: HOOK_TIMEOUT_MS,
  });
}

function formatCaptureRecord(
  originalCommand: string,
  exit: ChildCloseResult,
  streams: Readonly<{ stdout: RelayResult; stderr: RelayResult; inputError: string | null }>,
): Readonly<{ record: string; relayError: string | null }> {
  const relayError =
    exit.error ?? streams.inputError ?? streams.stdout.error ?? streams.stderr.error;
  const result = {
    version: 1,
    originalCommand,
    exitCode: exit.exitCode,
    signal: exit.signal,
    stdout: streams.stdout.text,
    stderr: streams.stderr.text,
    stdoutHash: hash('sha256', streams.stdout.text, 'hex'),
    relayError,
  };
  return { record: `${JSON.stringify(result, null, 2)}\n`, relayError };
}

export async function captureHook(options: Readonly<HookCaptureOptions>): Promise<number> {
  const originalCommand = decodeHookCommand(options.encodedCommand);
  // Fail before executing anything if evidence cannot be created or already exists.
  const capture = fs.openSync(options.capturePath, 'wx', CAPTURE_FILE_MODE);
  try {
    const child = spawnHook(options.executable, options.args);
    const stop = (): void => {
      child.kill('SIGTERM');
    };
    const [exit, stdout, stderr, inputError] = await Promise.all([
      waitForChildClose(child),
      readAndRelay(child.stdout, options.stdout, stop),
      readAndRelay(child.stderr, options.stderr, stop),
      relayHookInput(options.input, child.stdin, stop),
    ]);
    const { record, relayError } = formatCaptureRecord(originalCommand, exit, {
      stdout,
      stderr,
      inputError,
    });
    fs.writeFileSync(capture, record);
    return relayError === null && exit.signal === null ? (exit.exitCode ?? 1) : 1;
  } finally {
    fs.closeSync(capture);
  }
}

async function hookCaptureMain(args: readonly string[]): Promise<void> {
  try {
    const [encodedCommand, executable, ...hookArgs] = args;
    const capturePath = process.env.FEYNMAN_EVAL_CAPTURE;
    if (
      encodedCommand === undefined ||
      executable === undefined ||
      capturePath === undefined ||
      capturePath.length === 0
    ) {
      throw new Error('Expected encoded hook command, its words and FEYNMAN_EVAL_CAPTURE');
    }
    process.exitCode = await captureHook({
      encodedCommand,
      executable,
      args: hookArgs,
      capturePath,
      input: process.stdin,
      stdout: process.stdout,
      stderr: process.stderr,
    });
  } catch (error) {
    console.error(`Hook capture failed: ${message(error)}`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  await hookCaptureMain(process.argv.slice(2));
}
