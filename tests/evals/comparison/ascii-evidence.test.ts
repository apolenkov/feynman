import assert from 'node:assert/strict';
import { test } from 'node:test';

import { eventSummary } from '../../../evals/runner/generation/evidence.ts';

const agentMessage = (text?: unknown) => ({
  type: 'item.completed',
  item: { type: 'agent_message', ...(text === undefined ? {} : { text }) },
});

test('the arm answer is only the last agent message', () => {
  const summary = eventSummary([
    agentMessage('I’m using the Feynman skill to answer.'),
    agentMessage('Final answer'),
    { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } },
  ]);
  assert.equal(summary.answer, 'Final answer');
  assert.equal(summary.completed, true);
});

test('the arm answer stays empty when the last agent message has no text', () => {
  const summary = eventSummary([
    agentMessage('Earlier answer'),
    agentMessage(),
    { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } },
  ]);
  assert.equal(summary.answer, '');
});

test('the arm answer is empty without an agent message', () => {
  const summary = eventSummary([
    { type: 'item.completed', item: { type: 'reasoning', text: 'Not an answer' } },
  ]);
  assert.equal(summary.answer, '');
});
