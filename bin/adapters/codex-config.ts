// bin/adapters/codex-config.ts — Codex filesystem and hook-config adapter.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { atomicWrite, errorCode } from './fs.ts';
import { reconcileState, statePaths } from './state-store.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type ValidatedHook = Readonly<Record<string, unknown>>;
export type ValidatedHookGroup = Readonly<
  Record<string, unknown> & { hooks: readonly ValidatedHook[] }
>;
export type ValidatedHookGroups = Readonly<Record<string, readonly ValidatedHookGroup[]>>;
export type ValidatedCodexConfig = Readonly<
  Record<string, unknown> & { hooks?: ValidatedHookGroups }
>;

function validSettings(value: unknown): value is ValidatedCodexConfig {
  if (!isRecord(value)) return false;
  if (!('hooks' in value)) return true;
  if (!isRecord(value['hooks'])) return false;
  return Object.values(value['hooks']).every(
    (groups: unknown) =>
      Array.isArray(groups) &&
      groups.every(
        (group: unknown) =>
          isRecord(group) &&
          Array.isArray(group['hooks']) &&
          group['hooks'].every((hook: unknown) => isRecord(hook)),
      ),
  );
}

export interface CodexConfig {
  readonly rootDir: string;
  readonly settingsPath: string;
  readonly feynmanDir: string;
  readonly statePath: string;
  readonly flagPath: string;
}

// Resolve paths using os.homedir(), never a tilde literal (see ADR 0003).
const HOME = os.homedir();

export function codexConfig(): CodexConfig {
  const rootDir = path.join(HOME, '.codex');
  return { rootDir, settingsPath: path.join(rootDir, 'hooks.json'), ...statePaths(rootDir) };
}

// Print a clean error and abort. Used where continuing would corrupt user data.
export function fatal(message: string): never {
  console.error(`feynman: ${message}`);
  process.exit(2);
}

// Read a JSON config file we may later REWRITE. The whole point is to merge our
// hook entry into the user's existing config and write it back — so we must
// distinguish "file absent" (safe to start from {}) from "file present but
// unparseable" (a trailing comma, a comment, or a truncated write). Returning {}
// in the latter case would silently DESTROY the user's settings on the next
// write, so we refuse and exit instead.
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type FileReadResult =
  | { readonly kind: 'contents'; readonly text: string }
  | { readonly kind: 'absent' }
  | { readonly kind: 'error'; readonly message: string };

export type ConfigReadResult =
  | { readonly kind: 'ok'; readonly config: ValidatedCodexConfig }
  | { readonly kind: 'error'; readonly message: string };

function readOptionalFile(filePath: string): FileReadResult {
  try {
    return { kind: 'contents', text: fs.readFileSync(filePath, 'utf8') };
  } catch (err) {
    if (errorCode(err) === 'ENOENT') return { kind: 'absent' };
    return { kind: 'error', message: `cannot read ${filePath}: ${errorMessage(err)}` };
  }
}

function parseJson(text: string): { readonly kind: 'ok'; readonly value: unknown } | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return { kind: 'ok', value: parsed };
  } catch {
    return null;
  }
}

export function inspectJsonConfig(filePath: string): ConfigReadResult {
  const read = readOptionalFile(filePath);
  if (read.kind === 'error') return read;
  if (read.kind === 'absent' || read.text.trim() === '') return { kind: 'ok', config: {} };
  const parsed = parseJson(read.text);
  if (parsed === null) {
    return {
      kind: 'error',
      message:
        `refusing to touch ${filePath}: file exists but is not valid JSON ` +
        `(trailing comma, comment, or truncated write?). Fix it by hand and re-run.`,
    };
  }
  return validSettings(parsed.value)
    ? { kind: 'ok', config: parsed.value }
    : {
        kind: 'error',
        message: `refusing to touch ${filePath}: expected a JSON object with valid hook groups`,
      };
}

export function readJsonConfig(filePath: string): ValidatedCodexConfig {
  const result = inspectJsonConfig(filePath);
  return result.kind === 'ok' ? result.config : fatal(result.message);
}

export function readSettings(): ValidatedCodexConfig {
  return readJsonConfig(codexConfig().settingsPath);
}

export function writeSettings(settings: ValidatedCodexConfig): void {
  const cfg = codexConfig();
  fs.mkdirSync(cfg.rootDir, { recursive: true });
  atomicWrite(cfg.settingsPath, JSON.stringify(settings, null, 2) + '\n');
}

export function isFeynmanHookCommand(command: string): boolean {
  return (
    isSessionStartHookCommand(command) ||
    ownsScript(command, 'feynman-lint.ts') ||
    ownsScript(command, 'feynman-lint.js')
  );
}

function ownsScript(command: string, scriptName: string): boolean {
  return extractHookScriptPath(command, scriptName) !== null;
}

// The SessionStart hook is the one doctor and install introspection look for.
// Centralised so renaming the script touches one place, not five inline literals.
export function isSessionStartHookCommand(command: unknown): boolean {
  return (
    typeof command === 'string' &&
    (ownsScript(command, 'feynman-session-start.ts') ||
      ownsScript(command, 'feynman-session-start.js'))
  );
}

export function hasCurrentFeynmanHook(settings: ValidatedCodexConfig, command: string): boolean {
  const installed = (settings.hooks?.['SessionStart'] ?? [])
    .flatMap((group) => group.hooks.map((hook) => hook['command']))
    .filter(isSessionStartHookCommand);
  return installed.length > 0 && installed.every((entry) => entry === command);
}

export function hasAnyFeynmanHook(settings: ValidatedCodexConfig): boolean {
  const { hooks } = settings;
  if (!hooks) return false;
  return ['SessionStart', 'UserPromptSubmit', 'Stop'].some((eventName) =>
    (hooks[eventName] ?? []).some((group) =>
      group.hooks.some(
        (hook) => typeof hook['command'] === 'string' && isFeynmanHookCommand(hook['command']),
      ),
    ),
  );
}

interface ShellWordState {
  readonly words: readonly string[];
  readonly word: string;
  readonly quote: "'" | '"' | null;
  readonly escaped: boolean;
  readonly started: boolean;
}

const INITIAL_SHELL_WORD_STATE: ShellWordState = {
  words: [],
  word: '',
  quote: null,
  escaped: false,
  started: false,
};

const DOUBLE_QUOTE_ESCAPABLE = '$`"\\\n';
const DISALLOWED_UNQUOTED_SHELL_CHARS = '$`;&|<>(){}*?[]~\n\r';
const ENV_ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;

function flushShellWord(state: ShellWordState): ShellWordState {
  return {
    ...state,
    words: state.started ? [...state.words, state.word] : state.words,
    word: '',
    started: false,
  };
}

function stepEscapedChar(state: ShellWordState, character: string): ShellWordState {
  const prefix = state.quote === '"' && !DOUBLE_QUOTE_ESCAPABLE.includes(character) ? '\\' : '';
  const suffix = character === '\n' ? '' : character;
  return { ...state, word: state.word + prefix + suffix, escaped: false };
}

function stepSingleQuotedChar(state: ShellWordState, character: string): ShellWordState {
  if (character === "'") return { ...state, quote: null };
  return { ...state, word: state.word + character };
}

function stepDoubleQuotedChar(state: ShellWordState, character: string): ShellWordState | null {
  if (character === '"') return { ...state, quote: null };
  if ('$`'.includes(character)) return null;
  return { ...state, word: state.word + character };
}

function stepUnquotedChar(state: ShellWordState, character: string): ShellWordState | null {
  if (character === "'" || character === '"') {
    return { ...state, quote: character, started: true };
  }
  if (DISALLOWED_UNQUOTED_SHELL_CHARS.includes(character)) return null;
  if (/\s/.test(character)) return flushShellWord(state);
  return { ...state, word: state.word + character, started: true };
}

function stepShellWord(state: ShellWordState, character: string): ShellWordState | null {
  if (state.escaped) return stepEscapedChar(state, character);
  if (state.quote === "'") return stepSingleQuotedChar(state, character);
  if (character === '\\') return { ...state, escaped: true, started: true };
  if (state.quote === '"') return stepDoubleQuotedChar(state, character);
  return stepUnquotedChar(state, character);
}

/** Read literal shell words without executing expansions or accepting compound commands. */
function literalShellWords(command: string): readonly string[] | null {
  let state: ShellWordState | null = INITIAL_SHELL_WORD_STATE;
  for (const character of command.trim()) {
    state = stepShellWord(state, character);
    if (state === null) return null;
  }
  if (state.quote !== null || state.escaped) return null;
  return flushShellWord(state).words;
}

export interface LiteralShellCommand {
  readonly env: Readonly<Record<string, string>>;
  readonly executable: string;
  readonly args: readonly string[];
}

function matchEnvAssignment(word: string): readonly [string, string] | null {
  const match = ENV_ASSIGNMENT.exec(word);
  return match?.[1] !== undefined && match[2] !== undefined ? [match[1], match[2]] : null;
}

function parseEnvPrefix(words: readonly string[]): {
  readonly env: Readonly<Record<string, string>>;
  readonly offset: number;
} {
  const firstCommandIndex = words.findIndex((word) => matchEnvAssignment(word) === null);
  const offset = firstCommandIndex === -1 ? words.length : firstCommandIndex;
  const entries = words.slice(0, offset).flatMap((word) => {
    const assignment = matchEnvAssignment(word);
    return assignment === null ? [] : [assignment];
  });
  return { env: Object.fromEntries(entries), offset };
}

export function parseLiteralShellCommand(command: string): LiteralShellCommand | null {
  const words = literalShellWords(command);
  if (words === null || words.length === 0) return null;
  const { env, offset } = parseEnvPrefix(words);
  const executable = words[offset];
  if (executable === undefined) return null;
  return { env, executable, args: words.slice(offset + 1) };
}

export function extractHookScriptPath(command: string, scriptName: string): string | null {
  const words = literalShellWords(command);
  if (words === null) return null;
  const offset = words[0]?.startsWith('FEYNMAN_HOME=') === true ? 1 : 0;
  const executable = words[offset];
  const script = words[offset + 1];
  return executable !== undefined &&
    path.basename(executable) === 'node' &&
    script !== undefined &&
    path.basename(script) === scriptName
    ? script
    : null;
}

const FEYNMAN_HOOK_EVENTS = new Set(['SessionStart', 'UserPromptSubmit', 'Stop']);

function removeFeynmanGroups(groups: readonly ValidatedHookGroup[]): readonly ValidatedHookGroup[] {
  return groups.flatMap((group) => {
    const hooks = group.hooks.filter(
      (hook) => !(typeof hook['command'] === 'string' && isFeynmanHookCommand(hook['command'])),
    );
    if (hooks.length === group.hooks.length) return [group];
    return hooks.length === 0 ? [] : [{ ...group, hooks }];
  });
}

export function removeFeynmanHooks(settings: ValidatedCodexConfig): ValidatedCodexConfig {
  if (!settings.hooks || Object.keys(settings.hooks).length === 0) return { ...settings };
  const hooks = Object.fromEntries(
    Object.entries(settings.hooks).flatMap(([eventName, groups]) => {
      const nextGroups = FEYNMAN_HOOK_EVENTS.has(eventName) ? removeFeynmanGroups(groups) : groups;
      return nextGroups.length === 0 && groups.length > 0 ? [] : [[eventName, nextGroups]];
    }),
  );
  return Object.keys(hooks).length === 0
    ? Object.fromEntries(Object.entries(settings).filter(([key]) => key !== 'hooks'))
    : { ...settings, hooks };
}

export function bootstrapState(): void {
  reconcileState(codexConfig().rootDir);
}
