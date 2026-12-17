// bin/commands/state.ts — Codex-only Feynman state management.

import { type FeynmanState, isOutputStyle, normalizeState } from '../../lib/state/index.ts';
import { codexConfig, fatal } from '../adapters/codex-config.ts';
import { changeState, readState } from '../adapters/state-store.ts';

export type StateArguments =
  | { readonly kind: 'status' }
  | { readonly kind: 'change'; readonly change: Readonly<Partial<FeynmanState>> }
  | { readonly kind: 'error'; readonly message: string };

function printState(state: FeynmanState): void {
  const active = state.enabled ? 'on' : 'off';
  const style = state.output_style;
  console.log(
    `feynman: ${active} · intensity ${state.intensity} · style ${style} · injections ${String(state.injections)}`,
  );
}

const NO_ARG_STATE_CHANGES = new Map<string, Readonly<Partial<FeynmanState>>>([
  ['on', { enabled: true }],
  ['start', { enabled: true }],
  ['off', { enabled: false }],
  ['stop', { enabled: false }],
  ['lite', { intensity: 'lite' }],
  ['full', { intensity: 'full' }],
  ['ultra', { intensity: 'ultra' }],
]);

function parseStatusCommand(args: readonly string[]): StateArguments {
  return args[1] === undefined && args.length <= 1
    ? { kind: 'status' }
    : { kind: 'error', message: 'state status does not accept arguments' };
}

function parseStyleCommand(args: readonly string[]): StateArguments {
  const value = args[1];
  if (value === undefined || value === '' || args.length !== 2 || !isOutputStyle(value)) {
    return { kind: 'error', message: 'usage: feynman state style short|middle|full' };
  }
  return { kind: 'change', change: { output_style: value } };
}

function parseNoArgCommand(
  command: string,
  args: readonly string[],
  change: Readonly<Partial<FeynmanState>>,
): StateArguments {
  return args.length === 1
    ? { kind: 'change', change }
    : { kind: 'error', message: `state ${command} does not accept arguments` };
}

export function parseStateArguments(args: readonly string[]): StateArguments {
  const [command] = args;
  if (command === undefined || command === '' || command === 'status') {
    return parseStatusCommand(args);
  }
  if (command === 'style') return parseStyleCommand(args);
  const change = NO_ARG_STATE_CHANGES.get(command);
  if (change !== undefined) return parseNoArgCommand(command, args, change);
  return { kind: 'error', message: `unknown state command '${command}'` };
}

export function cmdState(args: readonly string[]): void {
  const parsed = parseStateArguments(args);
  if (parsed.kind === 'error') return fatal(parsed.message);
  const cfg = codexConfig();
  if (parsed.kind === 'status') {
    printState(normalizeState(readState(cfg.rootDir)));
    return;
  }
  const next = changeState(cfg.rootDir, parsed.change);
  printState(next);
}
