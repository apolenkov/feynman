// Configures knip: files, exports and packages that nothing uses.
import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  entry: [
    'bin/*.ts',
    // The package ships lib/ and bin/ whole (package.json "files") without an
    // exports map, so deep imports are public API and their exports stay.
    'bin/adapters/codex-config.ts',
    'bin/adapters/state-store.ts',
    'hooks/feynman-session-start.ts',
    'lib/lint/autofix.ts',
    'lib/lint/rules.ts',
    'lib/state/index.ts',
    'evals/runner/judge/cli.ts',
    'evals/runner/judge/results.ts',
    'tests/**/*.test.ts',
    'tests/**/*.check.ts',
  ],
  project: ['**/*.ts'],
  // The copy of the shared standard is pinned by its hash; the source repository uses all its exports.
  ignoreIssues: { 'standards/**': ['exports'] },
  // The Codex CLI is installed by the CI and release setup, not by npm.
  ignoreBinaries: ['codex'],
};

export default config;
