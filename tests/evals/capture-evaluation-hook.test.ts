import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { test } from 'node:test';

import {
  captureHook,
  decodeHookCommand,
  type HookCaptureOptions,
} from '../../evals/runner/delivery/capture-evaluation-hook.ts';
import { assertRecord, assertString } from '../helpers/assertions.ts';

const quote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;
const hookCommand = (
  code: string,
): Pick<HookCaptureOptions, 'encodedCommand' | 'executable' | 'args'> => ({
  encodedCommand: Buffer.from(`${quote(process.execPath)} -e ${quote(code)}`).toString('base64url'),
  executable: process.execPath,
  args: ['-e', code],
});

function collector(): { readonly stream: Writable; readonly text: () => string } {
  const chunks: Buffer[] = [];
  return {
    stream: new Writable({
      write(chunk: Buffer, _encoding, callback) {
        chunks.push(Buffer.from(chunk));
        callback();
      },
    }),
    text: () => Buffer.concat(chunks).toString('utf8'),
  };
}

test('actual hook output capture: runs the CLI through a symlinked directory and reports invalid invocation', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-capture-entry-'));
  try {
    const alias = path.join(home, 'alias');
    fs.symlinkSync(path.resolve('evals/runner/delivery'), alias, 'junction');
    const script = path.join(alias, 'capture-evaluation-hook.ts');
    const capturePath = path.join(home, 'capture.json');
    const hook = hookCommand('process.stdin.resume(); process.stdout.write("observed");');
    const result = spawnSync(
      process.execPath,
      [script, hook.encodedCommand, hook.executable, ...hook.args],
      {
        encoding: 'utf8',
        input: '',
        env: { ...process.env, FEYNMAN_EVAL_CAPTURE: capturePath },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'observed');
    const capture: unknown = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
    assertRecord(capture);
    assert.equal(capture.exitCode, 0);
    const invalid = spawnSync(process.execPath, [script], { encoding: 'utf8', input: '' });
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /Expected encoded hook command/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

function assertCapturedRelayFile(
  capturePath: string,
  command: string,
  expected: Readonly<{ stdout: string; stderr: string }>,
): void {
  const result: unknown = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
  assertRecord(result);
  assert.equal(result.stdout, expected.stdout);
  assert.equal(result.stderr, expected.stderr);
  assert.equal(result.originalCommand, decodeHookCommand(command));
  assert.equal(result.exitCode, 0);
  assert.equal(result.signal, null);
  assert.equal(result.relayError, null);
  assert.equal(result.stdoutHash, createHash('sha256').update(expected.stdout).digest('hex'));
  assert.equal(fs.statSync(capturePath).mode & 0o777, 0o600);
}

test('actual hook output capture: relays input and both output streams exactly before confirming emission', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-capture-test-'));
  const stdout = collector();
  const stderr = collector();
  try {
    const capturePath = path.join(home, 'capture.json');
    const command = hookCommand(
      'process.stdin.on("data", data => process.stdout.write(data)); process.stdin.on("end", () => process.stderr.write("diagnostic\\n"));',
    );
    const status = await captureHook({
      ...command,
      capturePath,
      input: Readable.from(['Привет 東京\n']),
      stdout: stdout.stream,
      stderr: stderr.stream,
    });
    assert.equal(status, 0);
    assert.equal(stdout.text(), 'Привет 東京\n');
    assert.equal(stderr.text(), 'diagnostic\n');
    assertCapturedRelayFile(capturePath, command.encodedCommand, {
      stdout: stdout.text(),
      stderr: stderr.text(),
    });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('actual hook output capture: retains a failed hook and does not turn partial output into success', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-capture-failure-'));
  try {
    const capturePath = path.join(home, 'capture.json');
    const status = await captureHook({
      ...hookCommand(
        'process.stdin.resume(); process.stdout.write("partial"); process.exitCode=7;',
      ),
      capturePath,
      input: Readable.from([]),
      stdout: collector().stream,
      stderr: collector().stream,
    });
    assert.equal(status, 7);
    const result: unknown = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
    assertRecord(result);
    assert.equal(result.stdout, 'partial');
    assert.equal(result.exitCode, 7);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('actual hook output capture: refuses an existing capture before executing the command', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-capture-owned-'));
  try {
    const capturePath = path.join(home, 'capture.json');
    const marker = path.join(home, 'must-not-exist');
    fs.writeFileSync(capturePath, 'keep');
    await assert.rejects(
      captureHook({
        ...hookCommand(`require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'bad')`),
        capturePath,
        input: Readable.from([]),
        stdout: collector().stream,
        stderr: collector().stream,
      }),
      /EEXIST/,
    );
    assert.equal(fs.readFileSync(capturePath, 'utf8'), 'keep');
    assert.equal(fs.existsSync(marker), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('actual hook output capture: does not confirm output whose relay failed', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-capture-relay-'));
  const broken = new Writable({
    write(_chunk, _encoding, callback) {
      callback(new Error('sink unavailable'));
    },
  });
  try {
    const capturePath = path.join(home, 'capture.json');
    const status = await captureHook({
      ...hookCommand('process.stdin.resume(); process.stdout.write("evidence");'),
      capturePath,
      input: Readable.from([]),
      stdout: broken,
      stderr: collector().stream,
    });
    assert.equal(status, 1);
    const result: unknown = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
    assertRecord(result);
    assertString(result.relayError);
    assert.match(result.relayError, /sink unavailable/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('actual hook output capture: rejects malformed command encodings', () => {
  for (const value of ['', '!', 'a', Buffer.from('\0').toString('base64url')]) {
    assert.throws(() => decodeHookCommand(value), /Invalid encoded/);
  }
});
