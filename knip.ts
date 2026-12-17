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
    'scripts/ascii-judge.ts',
    'scripts/ascii-judge-results.ts',
    // Standalone hash verifier copied from the shared standard.
    'standards/verify-hash.ts',
    'tests/**/*.test.ts',
  ],
  project: ['**/*.ts'],
  // The Codex CLI is installed by the CI and release setup, not by npm.
  ignoreBinaries: ['codex'],
};

export default config;
