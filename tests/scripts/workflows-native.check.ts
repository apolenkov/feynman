// tests/scripts/workflows-native.check.ts - the pinned real actionlint lane.
// The default `npm test` set stays hermetic; this file runs through `npm run test:native`
// and reaches the network unless the pinned archive is already cached in the tools directory.
import assert from 'node:assert/strict';
import { it } from 'node:test';

import {
  actionlintBinary,
  disposeActionlint,
  validateNativeWorkflow,
} from '../../scripts/checks/workflows.ts';
import { VALID_WORKFLOW } from '../helpers/workflow-fixture.ts';

it('accepts a valid workflow and rejects an unknown runner label', async (t) => {
  t.after(disposeActionlint);
  const name = 'additional.yml';
  const unknownRunner = VALID_WORKFLOW.replace('ubuntu-latest', 'feynman-unknown-runner');
  await actionlintBinary();
  await validateNativeWorkflow(VALID_WORKFLOW, name);
  await assert.rejects(
    validateNativeWorkflow(unknownRunner, name),
    /label "feynman-unknown-runner" is unknown\..*\[runner-label\]/,
  );
});
