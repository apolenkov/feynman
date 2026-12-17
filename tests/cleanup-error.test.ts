import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { errorFromUnknown, errorMessage, finishCleanup } from '../scripts/cleanup-error.ts';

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

describe('cleanup error helper', () => {
  it('returns when cleanup succeeds and there is no primary error', () => {
    assert.doesNotThrow(() => {
      finishCleanup(undefined, () => undefined, describeError, 'cleanup failed', false);
    });
  });

  it('converts non-Error failures and preserves them as the cause', () => {
    const converted = errorFromUnknown('disk full');
    assert.equal(converted.message, 'disk full');
    assert.equal(converted.cause, 'disk full');
    assert.equal(errorMessage('plain failure'), 'plain failure');
    assert.equal(errorFromUnknown(new Error('known')).message, 'known');
  });

  it('keeps ordinary Error instances and messages unchanged', () => {
    const known = new Error('known');
    assert.equal(errorFromUnknown(known), known);
    assert.equal(errorMessage(known), 'known');
  });

  it('converts unusual values safely and keeps their cause', () => {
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

  it('throws a cleanup error when there is no primary error', () => {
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

  it('rethrows the primary error after cleanup succeeds', () => {
    const primary = new Error('primary failure');
    assert.throws(
      () => {
        finishCleanup(primary, () => undefined, describeError, 'cleanup failed', false);
      },
      (error: unknown) => error === primary,
    );
  });

  it('combines primary and cleanup errors with or without cleanup detail', () => {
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

  it('throws a converted cleanup failure when there is no primary error', () => {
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

  it('runs cleanup and keeps primary plus unprintable cleanup failures visible', () => {
    const primary = new Error('primary failure');
    const nullPrototype: unknown = Object.create(null);
    for (const raw of [nullPrototype, throwingToString]) {
      for (const [detail, suffix] of [
        [true, 'cleanup failed: Unknown error'],
        [false, 'cleanup failed'],
      ] as const) {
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
        const [first, second] = errors;
        assert.equal(first, primary);
        assert.ok(second instanceof Error);
        assert.equal(second.message, FALLBACK_MESSAGE);
        assert.equal(second.cause, raw);
      }
    }
  });
});
