// Rules of module dependencies for dependency-cruiser: the shared layers, then the layers of this repository.
import type { IConfiguration } from 'dependency-cruiser';

import { standardLayerRules } from './standards/layout.ts';

const config: IConfiguration = {
  forbidden: [
    ...standardLayerRules,
    {
      name: 'no-type-cycles',
      severity: 'error',
      comment: 'Stricter than the standard: modules form no cycles, not even through types.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'lib-is-the-bottom-layer',
      severity: 'error',
      comment: 'Core and state modules import only lib code.',
      from: { path: '^lib/' },
      to: { path: '^(bin|hooks|scripts|evals|tests)/' },
    },
    {
      name: 'adapters-without-upper-layers',
      severity: 'error',
      comment: 'Adapters import no command, CLI, hook or script module.',
      from: { path: '^bin/adapters/' },
      to: { path: '^(bin/(commands|cli)|hooks|scripts|evals|tests)/' },
    },
    {
      name: 'cli-without-commands',
      severity: 'error',
      comment: 'CLI presentation imports no command, hook or script module.',
      from: { path: '^bin/cli/' },
      to: { path: '^(bin/commands|hooks|scripts|evals|tests)/' },
    },
    {
      name: 'commands-without-hooks-scripts',
      severity: 'error',
      comment: 'Commands use adapters, CLI helpers and lib; not hooks, scripts, evals or tests.',
      from: { path: '^bin/commands/' },
      to: { path: '^(hooks|scripts|evals|tests)/' },
    },
    {
      name: 'hooks-without-commands-cli',
      severity: 'error',
      comment: 'The hook adapter uses the store and Codex adapter, not command orchestration.',
      from: { path: '^hooks/' },
      to: { path: '^(bin/(commands|cli)|scripts|evals|tests)/' },
    },
    {
      name: 'scripts-without-hooks-tests',
      severity: 'error',
      comment: 'Automation scripts and evaluation runners do not import hook or test modules.',
      from: { path: '^(scripts|evals)/' },
      to: { path: '^(hooks|tests)/' },
    },
    {
      name: 'tests-without-check-tests',
      severity: 'error',
      comment:
        'Stricter than the standard: test helpers do not import a test or check module either.',
      from: { pathNot: String.raw`\.(?:test|check)\.ts$` },
      to: { path: String.raw`\.(?:test|check)\.ts$` },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    doNotFollow: { path: 'node_modules' },
  },
};

export default config;
