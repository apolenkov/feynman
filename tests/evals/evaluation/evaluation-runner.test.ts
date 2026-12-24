import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import {
  type EvaluationCommandResult,
  type EvaluationCommandRunner,
  runEvaluationCommand,
} from '../../../evals/runner/evaluate.ts';
import {
  events,
  fixture,
  ok,
  run,
  runnerForExec,
  validTasks,
  validUsefulnessTasks,
} from '../../helpers/evals/evaluation-fixture.ts';
import { assertCommandAdapterContract } from '../../helpers/test-utils.ts';

test('evaluation runner: real command adapter inherits omitted env and preserves ENOENT details', () => {
  const inherited = runEvaluationCommand(
    process.execPath,
    ['-e', 'process.stdout.write(process.env.PATH ?? "")'],
    { encoding: 'utf8' },
  );
  const unavailable = runEvaluationCommand('feynman-command-that-does-not-exist', [], {
    encoding: 'utf8',
  });
  assertCommandAdapterContract(inherited, unavailable);
});

test('evaluation runner: rejects an unavailable Codex CLI without attempting a model call', () => {
  const fx = fixture();
  let execCalls = 0;
  try {
    const unavailable: EvaluationCommandRunner = (command, args) => {
      if (command === 'codex' && args[0] === '--version') {
        return { status: null, signal: null, stdout: '', stderr: '', error: new Error('ENOENT') };
      }
      if (command === 'git') return ok('abc');
      execCalls++;
      return ok(events());
    };
    assert.throws(() => {
      run(fx, unavailable);
    }, /Codex CLI is unavailable:\nENOENT/);
    assert.equal(execCalls, 0);
  } finally {
    fx.dispose();
  }
});

test('evaluation runner: preserves a signal-only Codex version failure', () => {
  const fx = fixture();
  const signalled: EvaluationCommandRunner = () => ({
    status: null,
    signal: 'SIGTERM',
    stdout: '',
    stderr: '',
  });
  try {
    assert.throws(() => {
      run(fx, signalled);
    }, /Codex CLI is unavailable:\nterminated by signal: SIGTERM/);
  } finally {
    fx.dispose();
  }
});

test('evaluation runner: rejects malformed and duplicate task sets before any model call', () => {
  for (const tasks of [
    { evals: [{ id: 1, prompt: 'only one' }] },
    { evals: Array.from({ length: 20 }, () => ({ id: 1, prompt: 'duplicate' })) },
    { evals: Array.from({ length: 20 }, (_, index) => ({ id: index + 2, prompt: 'shifted' })) },
    { evals: Array.from({ length: 20 }, (_, id) => ({ id, prompt: 4 })) },
  ]) {
    const fx = fixture(tasks);
    let calls = 0;
    try {
      assert.throws(() => {
        run(fx, () => (calls++, ok()));
      }, /20-task|Duplicate|Invalid/);
      assert.equal(calls, 0);
    } finally {
      fx.dispose();
    }
  }
  const malformed = fixture();
  fs.writeFileSync(path.join(malformed.root, 'evals/evals.json'), '{bad json');
  let calls = 0;
  try {
    assert.throws(() => {
      run(malformed, () => (calls++, ok()));
    }, SyntaxError);
    assert.equal(calls, 0);
  } finally {
    malformed.dispose();
  }
});

test('evaluation runner: rejects malformed usefulness tasks before any model call', () => {
  for (const tasks of [
    { tasks: [] },
    { tasks: Array.from({ length: 12 }, () => ({ id: 'N01' })) },
    {
      tasks: validUsefulnessTasks().tasks.map((task, index) =>
        index === 4 ? { ...task, answerKey: 4 } : task,
      ),
    },
  ]) {
    const fx = fixture(validTasks(), tasks);
    let calls = 0;
    try {
      assert.throws(() => {
        run(fx, () => (calls++, ok()));
      }, /12-task|usefulness/);
      assert.equal(calls, 0);
    } finally {
      fx.dispose();
    }
  }
});

test('evaluation runner: refuses a dirty source revision before any model attempt', () => {
  const fx = fixture();
  let execCalls = 0;
  try {
    assert.throws(() => {
      run(fx, (command, args) => {
        if (command === 'git')
          return ok(args[0] === 'status' ? '?? evals/usefulness.json\n' : 'abc123\n');
        if (args[0] === '--version') return ok('codex-test 1\n');
        execCalls++;
        return ok(events());
      });
    }, /clean source revision/);
    assert.equal(execCalls, 0);
  } finally {
    fx.dispose();
  }
});

test('evaluation runner: preserves a git termination signal when its streams are empty', () => {
  const fx = fixture();
  try {
    assert.throws(() => {
      run(fx, (command) =>
        command === 'git'
          ? { status: null, signal: 'SIGTERM', stdout: '', stderr: '' }
          : ok('codex-test'),
      );
    }, /Cannot identify source revision:\nsignal SIGTERM/);
  } finally {
    fx.dispose();
  }
});

test('evaluation runner: preserves git diagnostics when source revision cannot be identified', () => {
  const fx = fixture();
  const failedGit: EvaluationCommandRunner = (command, args) => {
    if (command === 'codex' && args[0] === '--version') return ok('codex-test');
    return { status: 128, signal: null, stdout: '', stderr: 'fatal: synthetic git failure' };
  };
  try {
    assert.throws(() => {
      run(fx, failedGit);
    }, /Cannot identify source revision:\nfatal: synthetic git failure/);
  } finally {
    fx.dispose();
  }
});

test('evaluation runner: retains raw evidence and cleans temporary auth after malformed events', () => {
  const fx = fixture();
  try {
    assert.throws(() => {
      run(
        fx,
        runnerForExec(() => ok('{bad json')),
      );
    }, SyntaxError);
    assert.equal(
      fs.readFileSync(path.join(fx.output, '1-1-hook.events.jsonl'), 'utf8'),
      '{bad json',
    );
    assert.deepEqual(fs.readdirSync(fx.temporaryRoot), []);
  } finally {
    fx.dispose();
  }
});

test('evaluation runner: retains raw events, stderr, and a failed summary for an attempted call', (t) => {
  const fx = fixture();
  t.after(fx.dispose);
  const failure: EvaluationCommandResult = {
    status: 7,
    signal: null,
    stdout: events(),
    stderr: 'synthetic failure',
  };
  assert.throws(() => {
    run(
      fx,
      runnerForExec(() => failure),
    );
  }, /evidence retained/);
  const summary: unknown = JSON.parse(
    fs.readFileSync(path.join(fx.output, '1-1-hook.json'), 'utf8'),
  );
  assert.ok(
    typeof summary === 'object' &&
      summary !== null &&
      'success' in summary &&
      summary.success === false,
  );
  assert.equal(
    fs.readFileSync(path.join(fx.output, '1-1-hook.stderr.txt'), 'utf8'),
    'synthetic failure',
  );
  assert.deepEqual(fs.readdirSync(fx.temporaryRoot), []);
});

function assertRecordedAttempts(
  output: string,
  spec: Readonly<{ stdout: string; text: unknown; valid: boolean }>,
): void {
  const attempts = fs.readdirSync(output).filter((name) => /^1-1-.+\.json$/.test(name));
  assert.equal(attempts.length, spec.valid ? 3 : 1);
  for (const attempt of attempts) {
    const summary: unknown = JSON.parse(fs.readFileSync(path.join(output, attempt), 'utf8'));
    assert.partialDeepStrictEqual(summary, {
      success: spec.valid,
      usedTools: false,
      ...(spec.valid ? { answer: spec.text } : {}),
    });
    assert.equal(
      fs.readFileSync(path.join(output, attempt.replace(/\.json$/, '.events.jsonl')), 'utf8'),
      spec.stdout,
    );
  }
}

for (const [label, text, valid] of [
  ['missing', undefined, false],
  ['non-string', { answer: 'looks like text' }, false],
  ['blank', ' \t\n ', false],
  ['multiline', '  ┌─é─┐\n  └───┘\r\n', true],
] as const) {
  test(`evaluation runner: records a ${label} agent message in a completed tool-free turn`, (t) => {
    const fx = fixture();
    t.after(fx.dispose);
    const stdout = [
      JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }),
      JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }),
    ].join('\n');
    const evaluate = (): void => {
      run(
        fx,
        runnerForExec(() => ok(stdout)),
      );
    };
    if (valid) evaluate();
    else assert.throws(evaluate, /Evaluation stopped after failed attempt/);
    assertRecordedAttempts(fx.output, { stdout, text, valid });
    assert.ok(fs.existsSync(path.join(fx.output, '1-1-hook.json')));
  });
}

function assertFailedCleanupAggregate(error: unknown): boolean {
  assert.ok(error instanceof AggregateError);
  assert.match(error.message, /failed attempt 1-1-hook; evidence retained/);
  assert.match(error.message, /temporary-home cleanup also failed: synthetic cleanup failure/);
  assert.ok(error.cause instanceof Error);
  assert.match(error.cause.message, /failed attempt 1-1-hook; evidence retained/);
  return true;
}

test('evaluation runner: reports both a failed attempt and temporary-home cleanup failure', (t) => {
  const fx = fixture();
  t.after(fx.dispose);
  const failure: EvaluationCommandResult = {
    status: 7,
    signal: null,
    stdout: events(),
    stderr: 'synthetic model failure',
  };
  assert.throws(() => {
    run(
      fx,
      runnerForExec(() => failure),
      {
        onProgress: () => undefined,
        removeTemporaryHome: () => {
          throw new Error('synthetic cleanup failure');
        },
      },
    );
  }, assertFailedCleanupAggregate);
  assert.equal(
    fs.readFileSync(path.join(fx.output, '1-1-hook.stderr.txt'), 'utf8'),
    'synthetic model failure',
  );
  assert.ok(fs.existsSync(path.join(fx.output, '1-1-hook.json')));
});

const FIRST_USEFULNESS_PROMPT =
  'These facts completely define the fictional system for this task.\n\nnew prompt 1\n\nF1: new fact 1\n\nComprehension question: new question 1';

function assertFull96AttemptArtifacts(output: string, execCalls: readonly string[][]): void {
  const first = execCalls[0] ?? [];
  assert.ok(first.includes('exact-model'));
  assert.ok(first.includes('model_reasoning_effort="medium"'));
  assert.ok(first.includes('read-only'));
  const firstUsefulnessPrompt = execCalls[60]?.at(-1);
  assert.equal(firstUsefulnessPrompt, FIRST_USEFULNESS_PROMPT);
  assert.equal(firstUsefulnessPrompt.includes('SECRET answer 1'), false);
  const newSummary: unknown = JSON.parse(
    fs.readFileSync(path.join(output, '21-1-skill.json'), 'utf8'),
  );
  assert.partialDeepStrictEqual(newSummary, {
    taskId: 21,
    sourceTaskId: 'N01',
    suite: 'usefulness',
    repetition: 1,
  });
  assert.equal(
    fs.readFileSync(path.join(output, 'original-tasks.json'), 'utf8'),
    `${JSON.stringify(validTasks())}\n`,
  );
  assert.equal(
    fs.readFileSync(path.join(output, 'usefulness-tasks.json'), 'utf8'),
    `${JSON.stringify(validUsefulnessTasks())}\n`,
  );
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'));
  assert.partialDeepStrictEqual(manifest, { protocol: 2, repetitions: 1, expectedAttempts: 96 });
}

function assertFirstThreeAttemptsRecorded(
  output: string,
  progress: readonly string[],
  execCalls: readonly string[][],
): void {
  assert.deepEqual(progress.slice(0, 3), [
    '1-1-hook: recorded',
    '1-1-baseline: recorded',
    '1-1-skill: recorded',
  ]);
  assert.deepEqual(
    execCalls.slice(0, 3).map((args) => args.at(-1)),
    ['prompt 1', 'prompt 1', 'prompt 1'],
  );
  assert.deepEqual(
    ['1-1-hook.json', '1-1-baseline.json', '1-1-skill.json'].map((name) =>
      fs.existsSync(path.join(output, name)),
    ),
    [true, true, true],
  );
}

test('evaluation runner: records one fixed 96-attempt run with original and usefulness prompts', (t) => {
  const fx = fixture();
  t.after(fx.dispose);
  const calls: string[][] = [];
  const progress: string[] = [];
  run(
    fx,
    runnerForExec(() => ok(events()), calls),
    (line) => {
      progress.push(line);
    },
  );
  const execCalls = calls.filter(
    ([command, subcommand]) => command === 'codex' && subcommand === 'exec',
  );
  assert.equal(execCalls.length, 96);
  assert.equal(
    fs.readdirSync(fx.output).filter((name) => /^\d+-\d+-.+\.json$/.test(name)).length,
    96,
  );
  assertFirstThreeAttemptsRecorded(fx.output, progress, execCalls);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fx.output, 'complete.json'), 'utf8')), {
    completedAt: '2026-09-05T00:00:00.000Z',
    attempts: 96,
  });
  assert.deepEqual(fs.readdirSync(fx.temporaryRoot), []);
  assertFull96AttemptArtifacts(fx.output, execCalls);
});

test('evaluation runner: refuses to overwrite an existing output directory', () => {
  const fx = fixture();
  fs.mkdirSync(fx.output);
  try {
    assert.throws(() => {
      run(
        fx,
        runnerForExec(() => ok(events())),
      );
    }, /EEXIST/);
  } finally {
    fx.dispose();
  }
});
