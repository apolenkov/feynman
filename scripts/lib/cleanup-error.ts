// scripts/lib/cleanup-error.ts — run cleanup and preserve the primary error and its cause.

const FALLBACK_ERROR_MESSAGE = 'Unknown error';

export function errorMessage(error: unknown): string {
  try {
    return error instanceof Error ? error.message : String(error);
  } catch {
    return FALLBACK_ERROR_MESSAGE;
  }
}

export function errorFromUnknown(error: unknown): Error {
  try {
    if (error instanceof Error) return error;
  } catch {
    // instanceof reads the prototype; a revoked proxy or a throwing getPrototypeOf trap makes it throw.
    return new Error(FALLBACK_ERROR_MESSAGE, { cause: error });
  }
  return new Error(errorMessage(error), { cause: error });
}

function attemptCleanup(cleanup: () => void): Error | undefined {
  try {
    cleanup();
    return undefined;
  } catch (error) {
    return errorFromUnknown(error);
  }
}

/** Clean up after an operation, reporting a cleanup failure with the primary error when present. */
export function finishCleanup(
  primaryError: Error | undefined,
  cleanup: () => void,
  ...rest: readonly [
    describe: (error: Error) => string,
    label: string,
    includeCleanupDetail: boolean,
  ]
): void {
  const [describe, label, includeCleanupDetail] = rest;
  const cleanupError = attemptCleanup(cleanup);
  if (primaryError === undefined) {
    if (cleanupError === undefined) return;
    throw cleanupError;
  }
  if (cleanupError === undefined) throw primaryError;
  const detail = includeCleanupDetail ? `: ${describe(cleanupError)}` : '';
  throw new AggregateError(
    [primaryError, cleanupError],
    `${describe(primaryError)}; ${label}${detail}`,
    { cause: primaryError },
  );
}

export function attemptCli(run: () => unknown): boolean {
  try {
    run();
    return true;
  } catch (error) {
    process.stderr.write(`${errorMessage(error)}\n`);
    return false;
  }
}
