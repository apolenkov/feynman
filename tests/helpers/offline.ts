const offlineCodes = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EADDRNOTAVAIL',
  'UND_ERR_CONNECT_TIMEOUT',
]);

function isOfflineObject(value: object): boolean {
  if ('name' in value && (value.name === 'TimeoutError' || value.name === 'AbortError')) {
    return true;
  }
  return 'code' in value && typeof value.code === 'string' && offlineCodes.has(value.code);
}

function nextErrorObject(value: unknown, seen: Set<object>): object | undefined {
  if (typeof value !== 'object' || value === null || seen.has(value)) return undefined;
  seen.add(value);
  return value;
}

function isOfflineError(error: unknown): boolean {
  const seen = new Set<object>();
  let current = nextErrorObject(error, seen);
  while (current !== undefined) {
    if (isOfflineObject(current)) return true;
    current = 'cause' in current ? nextErrorObject(current.cause, seen) : undefined;
  }
  return false;
}

export function shouldSkipActionlintDownload(error: unknown, env: NodeJS.ProcessEnv): boolean {
  const ci = env['CI']?.trim().toLowerCase() ?? '';
  return (ci === '' || ci === 'false' || ci === '0') && isOfflineError(error);
}
