import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  assertRecord,
  assertString,
  assertUnknownArray,
  parseJsonObject,
} from './helpers/assertions.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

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

describe('Codex-only package contract', () => {
  it('does not publish legacy adapter metadata', () => {
    const pkg = parseJsonObject(read('package.json'));
    const description = pkg['description'];
    const keywords = pkg['keywords'];
    const files = pkg['files'];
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

  it('keeps release verification on the Codex runtime only', () => {
    for (const file of ['scripts/release-smoke.ts', 'scripts/verify-published-package.ts']) {
      const source = read(file).toLowerCase();
      assert.doesNotMatch(source, /claude|opencode|--target ['"]both/);
      assert.doesNotMatch(source, /--target/);
      const install = file.endsWith('/release-smoke.ts')
        ? /\['install'\]/
        : /\['install', '--force'\]/;
      assert.match(source, install);
    }
  });

  it('publishes the built tarball through an explicit local path', () => {
    const pkg = parseJsonObject(read('package.json'));
    const scripts = pkg['scripts'];
    assertRecord(scripts);
    const release = scripts['release'];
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

  it('uses npm Trusted Publishing instead of a long-lived publish token', () => {
    const releaseWorkflow = read('.github/workflows/release.yml');
    assert.match(releaseWorkflow, /id-token:\s*write/);
    assert.match(releaseWorkflow, /name: Publish to npm via OIDC/);
    // Both release jobs use the npm bundled with this Node distribution.
    assert.match(read('.node-version').trim(), /^\d+\.\d+\.\d+$/);
    const jobs = releaseWorkflow.split(/^ {2}(?:rehearsal|publish):$/m).slice(1);
    assert.equal(jobs.length, 2);
    for (const job of jobs) {
      const setup = job.indexOf('node-version-file: .node-version');
      const guard = job.indexOf('run: bash .github/scripts/check-release-npm.sh');
      assert.ok(setup >= 0 && guard > setup && guard < job.indexOf('run: npm ci'));
    }
    assert.doesNotMatch(releaseWorkflow, /npm@latest/);
    assert.doesNotMatch(releaseWorkflow, /NPM_TOKEN|NODE_AUTH_TOKEN|npm_token/);
  });

  it('publishes the native Codex marketplace entry', () => {
    const marketplace = parseJsonObject(read('.agents/plugins/marketplace.json'));
    const plugins = marketplace['plugins'];
    assertUnknownArray(plugins);
    assert.deepEqual(
      plugins.map((plugin) => {
        assertRecord(plugin);
        const source = plugin['source'];
        assertRecord(source);
        const pluginPath = source['path'];
        assertString(pluginPath);
        return pluginPath;
      }),
      ['./plugins/feynman'],
    );
    const manifest = parseJsonObject(read('plugins/feynman/.codex-plugin/plugin.json'));
    assert.equal(manifest['skills'], './skills/');
    assert.equal(manifest['hooks'], undefined);
  });

  it('publishes a skill-only Claude Code plugin from the same root', () => {
    const marketplace = parseJsonObject(read('.claude-plugin/marketplace.json'));
    assert.equal(marketplace['name'], 'feynman');
    assert.deepEqual(marketplace['plugins'], [{ name: 'feynman', source: './plugins/feynman' }]);
    const manifest = parseJsonObject(read('plugins/feynman/.claude-plugin/plugin.json'));
    assert.equal(manifest['name'], 'feynman');
    for (const field of ['skills', 'commands', 'hooks', 'mcpServers', 'dependencies']) {
      assert.equal(manifest[field], undefined);
    }
    assert.match(read('plugins/feynman/skills/feynman/SKILL.md'), /^name: feynman$/m);
    for (const component of ['commands', 'hooks', '.mcp.json']) {
      assert.equal(fs.existsSync(path.join(ROOT, 'plugins/feynman', component)), false);
    }
  });

  it('keeps shared skill settings commands scoped to Codex', () => {
    const skill = read('plugins/feynman/skills/feynman/SKILL.md');
    const settings = read('plugins/feynman/skills/feynman/references/settings.md');
    assert.match(skill, /In Codex, follow \[the settings reference\]\(references\/settings\.md\)/);
    assert.match(
      skill,
      /In Claude Code and other agents,[\s\S]+?skip the state command\. Apply the same limit if the host is\s+unknown\./,
    );
    assert.match(settings, /state commands only in Codex\./);
  });

  it('keeps the CLI and hook free of retired runtime integrations', () => {
    const files = RUNTIME_SURFACES.flatMap(runtimeFiles);
    for (const file of files) {
      // A frozen external judge ID is evaluation metadata, never a runtime adapter.
      const judgeMetadata = [
        'evals/paired-comparison-plan.md',
        'evals/paired-comparison-run.md',
        'scripts/ascii-comparison-freeze.ts',
      ];
      const source = judgeMetadata.includes(file)
        ? read(file).replaceAll(/\bclaude-sonnet-5-5\b/g, '')
        : read(file);
      assert.doesNotMatch(
        source,
        /\b(?:claude|opencode)\b/i,
        `${file} reintroduced a retired integration`,
      );
    }
    for (const retiredPath of [
      '.claude',
      'CLAUDE.md',
      'hooks/hooks.json',
      'hooks/feynman-lint.ts',
      'skills',
    ]) {
      assert.equal(
        fs.existsSync(path.join(ROOT, retiredPath)),
        false,
        `${retiredPath} must stay removed`,
      );
    }
  });
});
