import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import {
  assertRecord,
  assertString,
  assertUnknownArray,
  parseJsonObject,
} from '../helpers/assertions.ts';
import { readRepoText as read, REPO_ROOT as ROOT } from '../helpers/test-utils.ts';

const RUNTIME_SURFACES = [
  '.agents',
  '.github',
  'bin',
  'evals',
  'hooks',
  'install.sh',
  'lib',
  'package.json',
  'rules',
  'scripts',
  'evals/runner',
  'uninstall.sh',
];

function runtimeFiles(rel: string): string[] {
  const absolute = path.join(ROOT, rel);
  if (!fs.existsSync(absolute)) return [];
  const stat = fs.statSync(absolute);
  if (!stat.isDirectory()) return [rel];
  return fs
    .readdirSync(absolute, { withFileTypes: true })
    .flatMap((entry) => runtimeFiles(path.join(rel, entry.name)));
}

test('Codex-only package contract: does not publish legacy adapter metadata', () => {
  const pkg = parseJsonObject(read('package.json'));
  const description = pkg.description;
  const keywords = pkg.keywords;
  const files = pkg.files;
  assertString(description);
  assertUnknownArray(keywords);
  assert.ok(keywords.every((value) => typeof value === 'string'));
  assertUnknownArray(files);
  assert.ok(files.every((value) => typeof value === 'string'));
  const metadata = `${description}\n${keywords.join('\n')}\n${files.join('\n')}`.toLowerCase();
  assert.doesNotMatch(metadata, /claude|opencode/);
  assert.ok(files.includes('.agents/'));
  assert.ok(files.includes('plugins/'));
});

test('Codex-only package contract: keeps release verification on the Codex runtime only', () => {
  for (const file of ['scripts/release/smoke.ts', 'scripts/release/verify-published-package.ts']) {
    const source = read(file).toLowerCase();
    assert.doesNotMatch(source, /claude|opencode|--target ['"]both/);
    assert.doesNotMatch(source, /--target/);
    const install = file.endsWith('/smoke.ts') ? /\['install'\]/ : /\['install', '--force'\]/;
    assert.match(source, install);
  }
});

test('Codex-only package contract: publishes the built tarball through an explicit local path', () => {
  const pkg = parseJsonObject(read('package.json'));
  const scripts = pkg.scripts;
  assertRecord(scripts);
  const release = scripts.release;
  assertString(release);
  const localTarball = 'npm publish "./$(cat dist/TARBALL.txt)"';
  assert.ok(release.includes(localTarball));

  const releaseWorkflow = read('.github/workflows/release.yml');
  const publishLines = releaseWorkflow
    .split('\n')
    .filter((line) => line.trimStart().startsWith('run: npm publish'));
  assert.equal(publishLines.length, 2);
  for (const line of publishLines) assert.ok(line.includes(localTarball));
});

test('Codex-only package contract: uses npm Trusted Publishing instead of a long-lived publish token', () => {
  const releaseWorkflow = read('.github/workflows/release.yml');
  assert.match(releaseWorkflow, /id-token:\s*write/);
  assert.match(releaseWorkflow, /name: Publish to npm via OIDC/);
  // Every release job uses the npm bundled with this Node distribution.
  assert.match(read('.node-version').trim(), /^\d+\.\d+\.\d+$/);
  const jobs = releaseWorkflow.split(/^ {2}(?:rehearsal|build|publish):$/m).slice(1);
  assert.equal(jobs.length, 3);
  for (const job of jobs) {
    const setup = job.indexOf('node-version-file: .node-version');
    const guard = job.indexOf('run: bash .github/scripts/check-release-npm.sh');
    const firstUse = job.search(/run: npm (?:ci|view|publish)|name: Check npm version/u);
    assert.ok(setup >= 0 && guard > setup && guard < firstUse);
  }
  assert.doesNotMatch(releaseWorkflow, /npm@latest/);
  assert.doesNotMatch(releaseWorkflow, /NPM_TOKEN|NODE_AUTH_TOKEN|npm_token/);
});

test('Codex-only package contract: only the job that installs nothing can write or publish', () => {
  const [before = '', publish = ''] = read('.github/workflows/release.yml').split(
    /^ {2}publish:$/mu,
  );
  assert.doesNotMatch(before, /(?:contents|id-token):\s*write/u);
  assert.match(publish, /id-token:\s*write/u);
  assert.doesNotMatch(publish, /npm (?:ci|install|run ci)\b/u);
  for (const install of before.match(/npm ci.*$/gmu) ?? []) {
    assert.match(install, /--ignore-scripts/u);
  }
});

test('Codex-only package contract: publishes the native Codex marketplace entry', () => {
  const marketplace = parseJsonObject(read('.agents/plugins/marketplace.json'));
  const plugins = marketplace.plugins;
  assertUnknownArray(plugins);
  assert.deepEqual(
    plugins.map((plugin) => {
      assertRecord(plugin);
      const source = plugin.source;
      assertRecord(source);
      const pluginPath = source.path;
      assertString(pluginPath);
      return pluginPath;
    }),
    ['./plugins/feynman'],
  );
  const manifest = parseJsonObject(read('plugins/feynman/.codex-plugin/plugin.json'));
  assert.equal(manifest.skills, './skills/');
  assert.equal(manifest.hooks, undefined);
});

test('Codex-only package contract: publishes a skill-only Claude Code plugin from the same root', () => {
  const marketplace = parseJsonObject(read('.claude-plugin/marketplace.json'));
  assert.equal(marketplace.name, 'feynman');
  assert.deepEqual(marketplace.plugins, [{ name: 'feynman', source: './plugins/feynman' }]);
  const manifest = parseJsonObject(read('plugins/feynman/.claude-plugin/plugin.json'));
  assert.equal(manifest.name, 'feynman');
  for (const field of ['skills', 'commands', 'hooks', 'mcpServers', 'dependencies']) {
    assert.equal(manifest[field], undefined);
  }
  assert.match(read('plugins/feynman/skills/feynman/SKILL.md'), /^name: feynman$/m);
  for (const component of ['commands', 'hooks', '.mcp.json']) {
    assert.equal(fs.existsSync(path.join(ROOT, 'plugins/feynman', component)), false);
  }
});

test('Codex-only package contract: keeps shared skill settings commands scoped to Codex', () => {
  const skill = read('plugins/feynman/skills/feynman/SKILL.md');
  const settings = read('plugins/feynman/skills/feynman/references/settings.md');
  assert.match(skill, /In Codex, follow \[the settings reference\]\(references\/settings\.md\)/);
  assert.match(
    skill,
    /In Claude Code and other agents,[\s\S]+?skip the state command\. Apply the same limit if the host is\s+unknown\./,
  );
  assert.match(settings, /state commands only in Codex\./);
});

// A frozen external judge ID is evaluation metadata, never a runtime adapter.
const JUDGE_METADATA_FILES = new Set([
  'evals/paired-comparison-plan.md',
  'evals/paired-comparison-run.md',
  'evals/runner/comparison/freeze.ts',
]);
const RETIRED_PATHS = [
  '.claude',
  'CLAUDE.md',
  'hooks/hooks.json',
  'hooks/feynman-lint.ts',
  'skills',
];

test('Codex-only package contract: keeps the CLI and hook free of retired runtime integrations', () => {
  for (const file of RUNTIME_SURFACES.flatMap(runtimeFiles)) {
    const source = JUDGE_METADATA_FILES.has(file)
      ? read(file).replaceAll(/\bclaude-sonnet-5-5\b/g, '')
      : read(file);
    assert.doesNotMatch(
      source,
      /\b(?:claude|opencode)\b/i,
      `${file} reintroduced a retired integration`,
    );
  }
  for (const retiredPath of RETIRED_PATHS) {
    assert.equal(
      fs.existsSync(path.join(ROOT, retiredPath)),
      false,
      `${retiredPath} must stay removed`,
    );
  }
});
