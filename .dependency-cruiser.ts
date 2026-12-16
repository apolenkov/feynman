// Rules of module dependencies for dependency-cruiser: layers, ownership and test boundaries.
import type { IConfiguration } from 'dependency-cruiser';

const config: IConfiguration = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Modules form no dependency cycles.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'lib-is-the-bottom-layer',
      severity: 'error',
      comment: 'Core and state modules import only lib code.',
      from: { path: '^lib/' },
      to: { path: '^(bin|hooks|scripts|tests)/' },
    },
    {
      name: 'adapters-without-upper-layers',
      severity: 'error',
      comment: 'Adapters import no command, CLI, hook or script module.',
      from: { path: '^bin/adapters/' },
      to: { path: '^(bin/(commands|cli)|hooks|scripts|tests)/' },
    },
    {
      name: 'cli-without-commands',
      severity: 'error',
      comment: 'CLI presentation imports no command, hook or script module.',
      from: { path: '^bin/cli/' },
      to: { path: '^(bin/commands|hooks|scripts|tests)/' },
    },
    {
      name: 'commands-without-hooks-scripts',
      severity: 'error',
      comment: 'Commands use adapters, CLI helpers and lib; not hooks, scripts or tests.',
      from: { path: '^bin/commands/' },
      to: { path: '^(hooks|scripts|tests)/' },
    },
    {
      name: 'hooks-without-commands-cli',
      severity: 'error',
      comment: 'The hook adapter uses the store and Codex adapter, not command orchestration.',
      from: { path: '^hooks/' },
      to: { path: '^(bin/(commands|cli)|scripts|tests)/' },
    },
    {
      name: 'scripts-without-hooks-tests',
      severity: 'error',
      comment: 'Automation scripts do not import hook or test modules.',
      from: { path: '^scripts/' },
      to: { path: '^(hooks|tests)/' },
    },
    {
      name: 'tests-without-check-tests',
      severity: 'error',
      comment: 'Working code does not import a test module.',
      from: { pathNot: String.raw`\.test\.ts$` },
      to: { path: String.raw`\.test\.ts$` },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    doNotFollow: { path: 'node_modules' },
  },
};

export default config;
