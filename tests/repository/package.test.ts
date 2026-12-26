// Package metadata and native Codex marketplace contract.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { assertRecord, assertString, assertUnknownArray } from '../helpers/assertions.ts';
import { readRepoJson as readJson, REPO_ROOT as ROOT } from '../helpers/test-utils.ts';

const PLUGIN_BRAND_COLOR = '#2563EB';

test('package metadata: uses the public npm scope and TypeScript CLI entrypoints', () => {
  const pkg = readJson('package.json');
  assert.equal(pkg.name, '@albinocrabs/feynman');
  assert.deepEqual(pkg.bin, {
    feynman: 'bin/feynman.ts',
    'feynman-lint': 'bin/feynman-lint.ts',
  });
});

const EXPECTED_PACKAGE_FILES = [
  '.agents/',
  'plugins/',
  'hooks/',
  'rules/',
  'docs/lint-rules.md',
  'docs/lint-rules-structure.md',
  'examples/',
  'README.md',
];

test('package metadata: publishes only Codex marketplace assets and user documentation', () => {
  const files = readJson('package.json').files;
  assertUnknownArray(files);
  assert.ok(files.every((entry) => typeof entry === 'string'));
  for (const entry of EXPECTED_PACKAGE_FILES) {
    assert.ok(files.includes(entry), `${entry} should be included in package files`);
  }
  assert.deepEqual(
    files.filter((entry) => entry.startsWith('docs')),
    ['docs/lint-rules.md', 'docs/lint-rules-structure.md'],
    'lint output links to the rules reference; other docs stay in the repository',
  );
  assert.equal(
    files.some((entry) => /claude|opencode/i.test(entry)),
    false,
  );
  assert.equal(
    files.includes('skills/'),
    false,
    'retired root skills directory must not be packaged',
  );
});

test('package metadata: keeps coverage focused on application files and enforces branch and function floors', () => {
  const scripts = readJson('package.json').scripts;
  assertRecord(scripts);
  const coverage = scripts.coverage;
  assertString(coverage);
  // Only files listed in the standard's hash manifest may leave the measurement.
  const standardFiles = readJson('standards/version.json').files;
  assertRecord(standardFiles);
  const excluded = [...coverage.matchAll(/--test-coverage-exclude=(\S+)/g)].map(
    (match) => match[1],
  );
  const copied = ['eslint.ts', 'layout.ts', 'test-syntax.ts'];
  assert.deepEqual(excluded, ['tests/**', ...copied.map((file) => `standards/${file}`)]);
  for (const file of copied) assertString(standardFiles[file]);
  const ci = scripts.ci;
  assertString(ci);
  assert.match(ci, /npm run standards:verify/);
  assert.match(coverage, /--test-coverage-lines=90/);
  assert.match(coverage, /--test-coverage-branches=86/);
  assert.match(coverage, /--test-coverage-functions=92/);
});

const EXPECTED_PLUGIN_KEYWORDS = [
  'codex',
  'ascii-diagrams',
  'visual-architecture',
  'flows',
  'comparisons',
  'status',
  'productivity',
];

function assertPluginManifest(pkg: Record<string, unknown>): void {
  const manifest = readJson('plugins/feynman/.codex-plugin/plugin.json');
  assert.equal(manifest.name, 'feynman');
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.hooks, undefined);
  assert.equal(manifest.mcpServers, undefined);
  assert.equal(manifest.apps, undefined);
  assert.equal(manifest.skills, './skills/');
  assert.match(String(manifest.description), /visual architecture/i);
  assert.deepEqual(manifest.keywords, EXPECTED_PLUGIN_KEYWORDS);
  const interfaceMeta = manifest.interface;
  assertRecord(interfaceMeta);
  assert.equal(interfaceMeta.brandColor, PLUGIN_BRAND_COLOR);
  assert.deepEqual(interfaceMeta.capabilities, ['Interactive']);
  const prompts = interfaceMeta.defaultPrompt;
  assertUnknownArray(prompts);
  assert.ok(prompts.every((prompt) => typeof prompt === 'string'));
  assert.ok(prompts.length > 0 && prompts.length <= 3);
  assert.ok(prompts.every((prompt) => prompt.length <= 128));
}

function assertPluginSkillAndSettings(): void {
  const skill = fs.readFileSync(path.join(ROOT, 'plugins/feynman/skills/feynman/SKILL.md'), 'utf8');
  assert.match(skill, /visual architecture/i);
  assert.match(skill, /\]\(references\/settings\.md\)/);
  assert.doesNotMatch(skill, /disable-model-invocation/);
  const settings = fs.readFileSync(
    path.join(ROOT, 'plugins/feynman/skills/feynman/references/settings.md'),
    'utf8',
  );
  assert.match(settings, /feynman state \[status\|on\|off/);
  assert.match(settings, /absolute executable path only.*user provided/s);
  assert.doesNotMatch(settings, /^(?:npx\s+(?:-y\s+)?@albinocrabs\/feynman|npm exec\b)/im);
  assert.match(settings, /never write `~\/\.codex\/\.feynman\/state\.json`/i);
}

test('package metadata: ships a native Codex marketplace plugin without hook declarations', () => {
  const pkg = readJson('package.json');
  const marketplace = readJson('.agents/plugins/marketplace.json');
  assert.equal(marketplace.name, 'feynman');
  assert.deepEqual(marketplace.plugins, [
    {
      name: 'feynman',
      source: { source: 'local', path: './plugins/feynman' },
      policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
      category: 'Productivity',
    },
  ]);
  assertPluginManifest(pkg);
  assertPluginSkillAndSettings();
});

test('package metadata: uses the shared duplicate threshold without overriding it', () => {
  const scripts = readJson('package.json').scripts;
  assertRecord(scripts);
  assertString(scripts.copies);
  assert.match(scripts.copies, /^jscpd --config standards\/jscpd\.json /u);
  assert.doesNotMatch(scripts.copies, /--(?:min-lines|min-tokens|threshold|ignore)(?:[ =]|$)/u);
  assert.deepEqual(readJson('standards/jscpd.json'), { minLines: 8, minTokens: 30, threshold: 0 });
});
