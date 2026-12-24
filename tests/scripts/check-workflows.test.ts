import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';

import {
  actionlintBinary,
  checkWorkflows,
  disposeActionlint,
  validateNativeWorkflow,
  validateWorkflowSchema,
} from '../../scripts/checks/workflows.ts';
import { shouldSkipActionlintDownload } from '../helpers/offline.ts';

const directory = path.resolve(import.meta.dirname, '..', '..', '.github', 'workflows');
const workflow = `on: push
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
`;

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
  fs.writeFileSync(path.join(fixture, 'additional.yml'), workflow.replace('runs-on:', 'runz-on:'));
  await assert.rejects(checkWorkflows(fixture, validateWorkflowSchema), /runz-on/);
});

it('accepts a valid workflow and rejects an unknown runner label', async (t) => {
  t.after(disposeActionlint);
  const name = 'additional.yml';
  try {
    await actionlintBinary();
  } catch (error: unknown) {
    if (shouldSkipActionlintDownload(error, process.env)) {
      t.skip('Offline: the pinned actionlint release is unreachable');
      return;
    }
    throw error;
  }
  await validateNativeWorkflow(workflow, name);
  await assert.rejects(
    validateNativeWorkflow(workflow.replace('ubuntu-latest', 'feynman-unknown-runner'), name),
    /label "feynman-unknown-runner" is unknown\..*\[runner-label\]/,
  );
});

it('exits unsuccessfully when the downloaded actionlint archive fails its checksum', (t) => {
  // An empty tools directory leaves no verified archive cache to fall back on.
  const toolsDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-workflow-tools-'));
  t.after(() => {
    fs.rmSync(toolsDirectory, { recursive: true, force: true });
  });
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
