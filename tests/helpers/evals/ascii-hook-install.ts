import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { applyOutputStyle, readRulesForIntensity } from '../../../lib/state/index.ts';
import { isRecord } from '../assertions.ts';
import { write } from './ascii-fixture.ts';

export const HOOKS_FILE = 'hooks.json';
const STATE_FILE = 'state.json';
const PENULTIMATE_ARG_OFFSET = -2;

function buildHookInstallConfig(codexHome: string, hookScript: string): string {
  const hook = {
    type: 'command',
    command: `FEYNMAN_HOME='${codexHome}' node '${hookScript}'`,
    timeout: 5,
  };
  return `${JSON.stringify({
    hooks: { SessionStart: [{ matcher: 'startup|resume|compact|clear', hooks: [hook] }] },
  })}\n`;
}

export function writeHookInstall(codexHome: string, hookScript: string): void {
  write(path.join(codexHome, HOOKS_FILE), buildHookInstallConfig(codexHome, hookScript));
  write(
    path.join(codexHome, '.feynman', STATE_FILE),
    `${JSON.stringify({ enabled: true, intensity: 'full', output_style: 'full', injections: 0 })}\n`,
  );
  write(path.join(codexHome, '.feynman-active'), 'full\n');
}

export function updateHookState(codexHome: string, args: readonly string[]): void {
  const statePath = path.join(codexHome, '.feynman', STATE_FILE);
  const parsed: unknown = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  if (!isRecord(parsed)) throw new Error('synthetic hook state must be an object');
  const command = args.at(-1);
  const prev = args.at(PENULTIMATE_ARG_OFFSET);
  const intensityChange =
    prev !== 'style' && (command === 'lite' || command === 'full' || command === 'ultra')
      ? { intensity: command }
      : {};
  const styleChange = prev === 'style' && command !== undefined ? { output_style: command } : {};
  write(statePath, `${JSON.stringify({ ...parsed, ...intensityChange, ...styleChange })}\n`);
}

export function wrappedHookCommand(codexHome: string): string {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(codexHome, HOOKS_FILE), 'utf8'));
  assert.ok(isRecord(parsed));
  const hooks = parsed.hooks;
  assert.ok(isRecord(hooks));
  const groups = hooks.SessionStart;
  assert.ok(Array.isArray(groups));
  const group: unknown = groups[0];
  assert.ok(isRecord(group));
  const entries = group.hooks;
  assert.ok(Array.isArray(entries));
  const entry: unknown = entries[0];
  assert.ok(isRecord(entry));
  const wrapped = entry.command;
  assert.ok(typeof wrapped === 'string');
  return wrapped;
}

export function originalCommandFromWrapper(codexHome: string): string {
  const wrapped = wrappedHookCommand(codexHome);
  const match = /capture-evaluation-hook\.ts' '([A-Za-z0-9_-]+)' /u.exec(wrapped);
  const encodedCommand = match?.[1];
  if (typeof encodedCommand !== 'string') throw new Error('missing encoded hook command');
  return Buffer.from(encodedCommand, 'base64url').toString('utf8');
}

export function selectedHookOutput(root: string, codexHome: string): string {
  const state: unknown = JSON.parse(
    fs.readFileSync(path.join(codexHome, '.feynman', STATE_FILE), 'utf8'),
  );
  assert.ok(isRecord(state));
  const rules = fs.readFileSync(path.join(root, 'rules', 'feynman-contract.md'), 'utf8');
  return applyOutputStyle(
    readRulesForIntensity(rules, String(state.intensity)),
    state.output_style,
  );
}
