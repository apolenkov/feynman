import assert from 'node:assert/strict';
import { test } from 'node:test';

import { errorFromUnknown, errorMessage, finishCleanup } from '../../scripts/lib/cleanup-error.ts';

const describeError = (error: Error): string => error.message;
const FALLBACK_MESSAGE = 'Unknown error';
const throwingToString = {
  toString: () => {
    throw new Error('toString exploded');
  },
};

function caughtError(operation: () => void): unknown {
  try {
    operation();
  } catch (error) {
    return error;
  }
  assert.fail('expected operation to throw');
}

test('cleanup error helper: returns when cleanup succeeds and there is no primary error', () => {
  assert.doesNotThrow(() => {
    finishCleanup(undefined, () => undefined, describeError, 'cleanup failed', false);
  });
});

test('cleanup error helper: converts non-Error failures and preserves them as the cause', () => {
  const converted = errorFromUnknown('disk full');
  assert.equal(converted.message, 'disk full');
  assert.equal(converted.cause, 'disk full');
  assert.equal(errorMessage('plain failure'), 'plain failure');
  assert.equal(errorFromUnknown(new Error('known')).message, 'known');
});

test('cleanup error helper: keeps ordinary Error instances and messages unchanged', () => {
  const known = new Error('known');
  assert.equal(errorFromUnknown(known), known);
  assert.equal(errorMessage(known), 'known');
});

test('cleanup error helper: converts unusual values safely and keeps their cause', () => {
  const nullPrototype: unknown = Object.create(null);
  const symbol = Symbol('token');
  const values: readonly (readonly [unknown, string])[] = [
    [nullPrototype, FALLBACK_MESSAGE],
    [throwingToString, FALLBACK_MESSAGE],
    [symbol, 'Symbol(token)'],
    [undefined, 'undefined'],
  ];
  for (const [raw, expected] of values) {
    const converted = errorFromUnknown(raw);
    assert.ok(converted instanceof Error);
    assert.equal(converted.message, expected);
    assert.ok(Object.hasOwn(converted, 'cause'));
    assert.equal(converted.cause, raw);
    assert.equal(errorMessage(raw), expected);
  }
});

test('cleanup error helper: throws a cleanup error when there is no primary error', () => {
  const cleanup = new Error('disk failure');
  assert.throws(
    () => {
      finishCleanup(
        undefined,
        () => {
          throw cleanup;
        },
        describeError,
        'cleanup failed',
        true,
      );
    },
    (error: unknown) => error === cleanup,
  );
});

test('cleanup error helper: rethrows the primary error after cleanup succeeds', () => {
  const primary = new Error('primary failure');
  assert.throws(
    () => {
      finishCleanup(primary, () => undefined, describeError, 'cleanup failed', false);
    },
    (error: unknown) => error === primary,
  );
});

test('cleanup error helper: combines primary and cleanup errors with or without cleanup detail', () => {
  const primary = new Error('primary failure');
  const cleanup = new Error('cleanup details');
  for (const [detail, suffix] of [
    [true, 'cleanup failed: cleanup details'],
    [false, 'cleanup failed'],
  ] as const) {
    assert.throws(
      () => {
        finishCleanup(
          primary,
          () => {
            throw cleanup;
          },
          describeError,
          'cleanup failed',
          detail,
        );
      },
      (error: unknown) =>
        error instanceof AggregateError &&
        error.cause === primary &&
        error.message === `primary failure; ${suffix}` &&
        error.errors[0] === primary &&
        error.errors[1] === cleanup,
    );
  }
});

test('cleanup error helper: throws a converted cleanup failure when there is no primary error', () => {
  const raw: unknown = Object.create(null);
  let cleanupCalls = 0;
  const thrown = caughtError(() => {
    finishCleanup(
      undefined,
      () => {
        cleanupCalls += 1;
        throw raw;
      },
      describeError,
      'cleanup failed',
      false,
    );
  });
  assert.equal(cleanupCalls, 1);
  assert.ok(thrown instanceof Error);
  assert.equal(thrown.message, FALLBACK_MESSAGE);
  assert.equal(thrown.cause, raw);
});

function assertUnprintableCleanupAggregate(
  primary: Error,
  raw: unknown,
  spec: readonly [boolean, string],
): void {
  const [detail, suffix] = spec;
  let cleanupCalls = 0;
  const thrown = caughtError(() => {
    finishCleanup(
      primary,
      () => {
        cleanupCalls += 1;
        throw raw;
      },
      describeError,
      'cleanup failed',
      detail,
    );
  });
  assert.equal(cleanupCalls, 1);
  assert.ok(thrown instanceof AggregateError);
  assert.equal(thrown.cause, primary);
  assert.equal(thrown.message, `primary failure; ${suffix}`);
  const errors: readonly unknown[] = thrown.errors;
  assert.equal(errors.length, 2);
  assert.equal(errors[0], primary);
  assert.ok(errors[1] instanceof Error);
  assert.equal(errors[1].message, FALLBACK_MESSAGE);
  assert.equal(errors[1].cause, raw);
}

test('cleanup error helper: runs cleanup and keeps primary plus unprintable cleanup failures visible', () => {
  const primary = new Error('primary failure');
  const nullPrototype: unknown = Object.create(null);
  const cases = [
    [true, 'cleanup failed: Unknown error'],
    [false, 'cleanup failed'],
  ] as const;
  for (const raw of [nullPrototype, throwingToString]) {
    for (const spec of cases) assertUnprintableCleanupAggregate(primary, raw, spec);
  }
  assert.equal(cases.length, 2);
});

test('cleanup error helper: a revoked proxy keeps the failure as the cause', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const converted = errorFromUnknown(proxy);
  assert.equal(converted.message, FALLBACK_MESSAGE);
  assert.equal(converted.cause, proxy);
});

test('cleanup error helper: a throwing getPrototypeOf trap keeps the failure as the cause', () => {
  const proxy = new Proxy(
    {},
    {
      getPrototypeOf(): never {
        throw new Error('prototype unavailable');
      },
    },
  );
  const converted = errorFromUnknown(proxy);
  assert.equal(converted.message, FALLBACK_MESSAGE);
  assert.equal(converted.cause, proxy);
});

test('cleanup error helper: a revoked proxy does not replace the primary error', () => {
  const primary = new Error('primary failure');
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assertUnprintableCleanupAggregate(primary, proxy, [true, 'cleanup failed: Unknown error']);
});
