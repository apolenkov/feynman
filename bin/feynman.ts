#!/usr/bin/env node
// bin/feynman.ts — feynman unified CLI
// Subcommands: install, uninstall, doctor, lint, examples, bootstrap, version, help
// Zero runtime deps. ESM TypeScript. Node >= 22.18.

import {
  cmdHelp,
  DOCTOR_HELP,
  exitWithHelp,
  HELP,
  INSTALL_HELP,
  STATE_HELP,
  UNINSTALL_HELP,
} from './cli/help.ts';
import { cmdBootstrap } from './commands/bootstrap.ts';
import { cmdDoctor } from './commands/doctor.ts';
import { cmdExamples } from './commands/examples.ts';
import { cmdInstall, cmdUninstall } from './commands/install.ts';
import { cmdLint } from './commands/lint.ts';
import { cmdState } from './commands/state.ts';
import { cmdVersion } from './commands/version.ts';

function runInstall(rest: readonly string[]): void {
  if (rest.includes('--help')) exitWithHelp(INSTALL_HELP);
  const force = rest.includes('--force');
  const unknown = rest.filter((arg) => arg !== '--force');
  if (unknown.length > 0) {
    console.error(`feynman install: unexpected arguments "${unknown.join(' ')}"`);
    process.exit(2);
  }
  cmdInstall({ force });
}

function runNoArgCommand(
  name: string,
  helpText: string,
  action: () => void,
): (rest: readonly string[]) => void {
  return (rest) => {
    if (rest.includes('--help')) exitWithHelp(helpText);
    if (rest.length > 0) {
      console.error(`feynman ${name}: unexpected arguments "${rest.join(' ')}"`);
      process.exit(2);
    }
    action();
  };
}

function runState(rest: readonly string[], isStatusAlias: boolean): void {
  if (rest.includes('--help') || rest.includes('-h')) exitWithHelp(STATE_HELP);
  cmdState(isStatusAlias ? ['status', ...rest] : rest);
}

const SUBCOMMANDS = new Map<string, (rest: readonly string[]) => void>([
  ['install', runInstall],
  ['uninstall', runNoArgCommand('uninstall', UNINSTALL_HELP, cmdUninstall)],
  [
    'doctor',
    runNoArgCommand('doctor', DOCTOR_HELP, () => {
      cmdDoctor();
    }),
  ],
  [
    'state',
    (rest) => {
      runState(rest, false);
    },
  ],
  [
    'status',
    (rest) => {
      runState(rest, true);
    },
  ],
  ['lint', cmdLint],
  ['examples', cmdExamples],
  ['bootstrap', cmdBootstrap],
  ['version', cmdVersion],
]);

const HELP_SUBCOMMANDS = new Set(['help', '--help', '-h']);

/** Dispatch one CLI invocation; exported so all public routes are testable. */
export function main(argv: readonly string[] = process.argv.slice(2)): void {
  const [sub, ...rest] = argv;
  if (sub === undefined || sub === '') {
    // No args -> help + exit 2
    console.log(HELP);
    process.exit(2);
  }
  if (HELP_SUBCOMMANDS.has(sub)) {
    cmdHelp();
    return;
  }
  const handler = SUBCOMMANDS.get(sub);
  if (handler !== undefined) {
    handler(rest);
    return;
  }
  console.error(`feynman: unknown subcommand '${sub}'`);
  console.log(HELP);
  process.exit(2);
}

if (import.meta.main) main();
