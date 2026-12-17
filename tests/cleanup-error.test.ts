import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { errorFromUnknown, errorMessage, finishCleanup } from '../scripts/cleanup-error.ts';

const describeError = (error: Error): string => error.message;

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
});
