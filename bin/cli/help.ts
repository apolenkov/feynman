// bin/cli/help.ts — all *_HELP strings and cmdHelp

import path from 'node:path';

import { readPackageMetadata } from '../adapters/package-metadata.ts';
import { c } from './ansi.ts';

const PKG = readPackageMetadata(path.resolve(import.meta.dirname, '..', '..', 'package.json'));
const VERSION = PKG.version;

export const HELP = `${c.bold('feynman')} v${VERSION} — auto-inject ASCII diagram rules into Codex

${c.bold('Usage:')}
  feynman <command> [options]

${c.bold('Commands:')}
  install      Register feynman hook
  uninstall    Remove feynman hook (state preserved)
  doctor       Check installation health
  state        Show or change Feynman state
  status       Alias for feynman state status
  lint <file>  Lint markdown files for diagram rule violations
  examples     List and display example prompts from the repository
  bootstrap    Export shared Feynman assets to a local folder
  version      Print version number
  help         Show this help

${c.bold('Options:')}
  --help, -h   Show help for a command
  --force      (install) Re-register even if already installed

${c.bold('Examples:')}
  feynman install
  feynman doctor
  feynman state lite
  feynman lint response.md
  feynman bootstrap --out ./feynman-package
  feynman examples
  feynman uninstall
`;

export const EXAMPLES_HELP = `${c.bold('feynman examples')} — print built-in demonstration prompts

${c.bold('Usage:')}
  feynman examples                     # list available examples
  feynman examples --name <fileBase>   # print the full example
  feynman examples --random            # preview a random example

${c.bold('Options:')}
  --name    Example filename without .md extension (examples/feature-planning)
  --random  Preview one random example (first 26 lines)
  --help    Show this help

Example filenames:
  - architecture-review
  - api-flow
  - c4-platform-diagramming
  - db-schema
  - algorithm-explain
  - deploy-pipeline
  - code-review
  - incident-response
  - feature-planning
`;

export const BOOTSTRAP_HELP = `${c.bold('feynman bootstrap')} — export Feynman assets into local folder

${c.bold('Usage:')}
  feynman bootstrap
  feynman bootstrap --out <directory>

${c.bold('Options:')}
  --out    Output folder (default: ./feynman-package)
  --force  Recreate an output folder previously created by Feynman
  --help   Show this help
`;

export const INSTALL_HELP = `${c.bold('feynman install')} — register feynman hook in Codex

${c.bold('Usage:')}
  feynman install [--force]

${c.bold('Options:')}
  --force   Re-register hook even if already installed

Codex creates:
  ~/.codex/hooks.json              — SessionStart hook registration (startup|resume|compact|clear)
  ~/.codex/.feynman/state.json     — feynman state (enabled, intensity, injections)
  ~/.codex/.feynman-active         — presence flag

Idempotent by default: skips if feynman hook entries already exist.
`;

export const UNINSTALL_HELP = `${c.bold('feynman uninstall')} — remove Codex hook

${c.bold('Usage:')}
  feynman uninstall

Removes feynman hook entries from Codex config.
Preserves .feynman/state.json (user data).
Removes .feynman-active flag.

Idempotent: safe to run multiple times.
`;

export const DOCTOR_HELP = `${c.bold('feynman doctor')} — check Codex installation health

${c.bold('Usage:')}
  feynman doctor

Checks:
  1. Codex hook config present
  2. SessionStart hook references feynman-session-start script
  3. Hook script files exist and are readable
  4. Rules file exists and is non-empty
  5. state.json valid JSON with enabled field
  6. .feynman-active flag matches enabled state

Exit code: always 0 (advisory only).
`;

export const STATE_HELP = `${c.bold('feynman state')} — show or change Codex state

${c.bold('Usage:')}
  feynman state                  # show state
  feynman state on|start          # enable diagram assistance
  feynman state off|stop          # disable diagram assistance
  feynman state lite|full|ultra   # set diagram intensity
  feynman state style short|middle|full
  feynman status                  # alias for state status
`;

export const LINT_HELP = `${c.bold('feynman lint')} — lint markdown files for ASCII diagram rule violations

${c.bold('Usage:')}
  feynman lint <file.md>...
  feynman lint -          (read from stdin)
  feynman lint --json <file>...
  feynman lint --strict <file>...
  feynman lint --fix <file>...

${c.bold('Options:')}
  --json    Output issues as JSON (an array for several files)
  --strict  Treat warnings as errors (exit 1 on any issue)
  --fix     Repair misaligned ASCII frames in-place; rewrites only .md and
            .markdown files, every other file keeps its bytes; skips
            language-tagged fences

Use stdin or file paths, never both. --fix cannot be combined with reporting options.
Delegates to bin/feynman-lint.ts. See feynman-lint --help for full docs.

Exit codes:
  0   No errors
  1   Lint failure
  2   Usage error
`;

export const VERSION_HELP = `${c.bold('feynman version')} — print version

${c.bold('Usage:')}
  feynman version

Prints: ${VERSION}
`;

export function cmdHelp(): void {
  console.log(HELP);
  process.exit(0);
}

export function exitWithHelp(helpText: string): never {
  console.log(helpText);
  process.exit(0);
}

export function exitWithErrors(messages: readonly string[]): never {
  for (const message of messages) console.error(message);
  process.exit(2);
}
