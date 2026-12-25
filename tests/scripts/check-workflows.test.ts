import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';

import { checkWorkflows, validateWorkflowSchema } from '../../scripts/checks/workflows.ts';
import { VALID_WORKFLOW } from '../helpers/workflow-fixture.ts';

const directory = path.resolve(import.meta.dirname, '..', '..', '.github', 'workflows');

it('checks the official schema for every repository workflow', async () => {
  const checked = new Set<string>();
  await checkWorkflows(directory, (content, name) => {
    validateWorkflowSchema(content, name);
    checked.add(name);
  });
  const workflows = fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && ['.yml', '.yaml'].includes(path.extname(entry.name)))
    .map((entry) => entry.name);
  assert.ok(workflows.length > 0, 'Expected at least one .yml or .yaml workflow file');
  assert.deepEqual(checked, new Set(workflows));
});

it('rejects a new workflow with a misspelled job key', async (t) => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-workflows-'));
  t.after(() => {
    fs.rmSync(fixture, { recursive: true, force: true });
  });
  fs.writeFileSync(
    path.join(fixture, 'additional.yml'),
    VALID_WORKFLOW.replace('runs-on:', 'runz-on:'),
  );
  await assert.rejects(checkWorkflows(fixture, validateWorkflowSchema), /runz-on/);
});

it('exits unsuccessfully when the downloaded actionlint archive fails its checksum', (t) => {
  // An empty tools directory leaves no verified archive cache to fall back on.
  const toolsDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-workflow-tools-'));
  t.after(() => {
    fs.rmSync(toolsDirectory, { recursive: true, force: true });
  });
  // A stubbed fetch keeps this download check hermetic: no network answer is needed.
  const fetchStub = "globalThis.fetch = async () => new Response('invalid archive')";
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      `data:text/javascript,${encodeURIComponent(fetchStub)}`,
      path.resolve(import.meta.dirname, '../../scripts/checks/workflows.ts'),
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, FEYNMAN_WORKFLOW_TOOLS_DIR: toolsDirectory },
    },
  );
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Pinned upstream actionlint checksum mismatch/);
});
