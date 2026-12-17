#!/usr/bin/env node
// feynman — SessionStart hook — injects active diagram rules at session start.
// This is the primary injection hook (ADR 0003); it primes fresh, resumed,
// compacted, and cleared sessions.

import fs from 'fs';
import os from 'os';
import path from 'path';

import { readStdin } from '../bin/adapters/fs.ts';
import { reconcileState, recordInjection } from '../bin/adapters/state-store.ts';
import { applyOutputStyle, assertTagPairs, readRulesForIntensity } from '../lib/state/index.ts';

// state.json / .feynman-active I/O now lives behind the store (ADR-0004), keyed by CLIENT_HOME.
const HOME = os.homedir();
const configuredHome = process.env['FEYNMAN_HOME'];
const CLIENT_HOME =
  configuredHome !== undefined && configuredHome !== ''
    ? configuredHome
    : path.join(HOME, '.codex');
const configuredRulesPath = process.env['FEYNMAN_RULES_PATH'];
const RULES_PATH =
  configuredRulesPath !== undefined && configuredRulesPath !== ''
    ? configuredRulesPath
    : path.join(import.meta.dirname, '..', 'rules', 'feynman-contract.md');

function readRules(intensity: string): string {
  const rulesContent = fs.readFileSync(RULES_PATH, 'utf8');

  // Sanity: <intensity> tag pairs must balance.
  if (!assertTagPairs(rulesContent)) return '';

  return readRulesForIntensity(rulesContent, intensity);
}

function isValidHookInput(input: string): boolean {
  if (!input.trim()) return true;
  const data: unknown = JSON.parse(input);
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false;
  const sessionId = 'session_id' in data ? data.session_id : '';
  return typeof sessionId === 'string' && !/[/\\]|\.\./.test(sessionId);
}

function tryRecordInjection(clientHome: string): void {
  // Count only successful rule injections. The write is advisory: a read-only
  // state directory must not prevent an otherwise valid SessionStart hook from
  // supplying its rules.
  try {
    recordInjection(clientHome);
  } catch {
    // Keep injection available when local state bookkeeping cannot be updated.
  }
}

function runSessionStart(input: string): void {
  if (!isValidHookInput(input)) process.exit(0);

  // Reconcile state + flag via the store (ADR-0004): first-run bootstrap,
  // flag/enabled reconcile, corrupt-JSON fail-safe (self-heals a dangling flag).
  const { state, active } = reconcileState(CLIENT_HOME);
  if (!active) process.exit(0);

  const rulesText = readRules(state.intensity);
  if (rulesText === '') process.exit(0);

  // Apply the output_style suffix.
  // Shared helper: invalid values fall back to 'full' (no suffix) for safety.
  const styledRules = applyOutputStyle(rulesText, state.output_style);
  tryRecordInjection(CLIENT_HOME);

  // SessionStart accepts plain stdout as context.
  process.stdout.write(styledRules);
}

function handleSessionStart(input: string): void {
  try {
    runSessionStart(input);
  } catch {
    process.exit(0);
  }
}

readStdin(handleSessionStart);
