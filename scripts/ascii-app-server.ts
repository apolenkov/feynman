import { type AppServerOutput, runAppServerSession } from './ascii-app-server-io.ts';
import { isRecord } from './ascii-call-plan.ts';
import { errorMessage } from './ascii-evidence.ts';

const RPC_ID_INITIALIZE = 1;
const RPC_ID_FIRST_LIST = 2;
const RPC_ID_BATCH_WRITE = 3;
const RPC_ID_VERIFY_LIST = 4;

interface SkillDiscoveryResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly result: unknown;
  readonly error?: string;
}

export type SkillDiscoveryRunner = (
  environment: Readonly<NodeJS.ProcessEnv>,
  cwd: string,
) => Promise<SkillDiscoveryResult>;

interface HookTrustResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly initial: unknown;
  readonly verified: unknown;
  readonly error?: string;
}

export type HookTrustRunner = (
  environment: Readonly<NodeJS.ProcessEnv>,
  cwd: string,
) => Promise<HookTrustResult>;

interface ListedHook {
  readonly key: unknown;
  readonly currentHash: unknown;
  readonly command: unknown;
  readonly eventName: unknown;
  readonly trustStatus: unknown;
}

function buildDiscoveryResult(
  status: number,
  output: AppServerOutput,
  meta: Readonly<{ result: unknown; error?: string }>,
): SkillDiscoveryResult {
  return {
    status,
    stdout: output.stdout,
    stderr: output.stderr,
    result: meta.result,
    ...(meta.error === undefined ? {} : { error: meta.error }),
  };
}

interface DiscoverySession {
  readonly cwd: string;
  readonly sendSkillsRequest: () => void;
  readonly finishWithResult: (value: unknown) => void;
  readonly complete: (status: number, error?: string) => void;
}

function handleDiscoveryLine(line: string, session: DiscoverySession): void {
  if (line.trim().length === 0) return;
  try {
    const message: unknown = JSON.parse(line);
    if (!isRecord(message)) return;
    if (message['id'] === RPC_ID_INITIALIZE) session.sendSkillsRequest();
    if (message['id'] === RPC_ID_FIRST_LIST) session.finishWithResult(message['result'] ?? null);
  } catch (error) {
    session.complete(1, `Invalid app-server JSON: ${errorMessage(error)}`);
  }
}

function createDiscoveryLineHandler(
  cwd: string,
  onResult: (value: unknown) => void,
): Parameters<typeof runAppServerSession>[2]['hooks']['onLine'] {
  let sent = false;
  return (line, { send, complete }) => {
    handleDiscoveryLine(line, {
      cwd,
      sendSkillsRequest: () => {
        if (sent) return;
        sent = true;
        send(RPC_ID_FIRST_LIST, 'skills/list', { cwds: [cwd], forceReload: true });
      },
      finishWithResult: (value) => {
        onResult(value);
        complete(0);
      },
      complete,
    });
  };
}

export async function discoverInstalledSkills(
  environment: Readonly<NodeJS.ProcessEnv>,
  cwd: string,
): Promise<SkillDiscoveryResult> {
  let discoveredResult: unknown = null;
  const onLine = createDiscoveryLineHandler(cwd, (value) => {
    discoveredResult = value;
  });
  return await runAppServerSession<SkillDiscoveryResult>(environment, cwd, {
    hooks: { label: 'skills/list', onLine },
    buildResult: (status, output, error) =>
      buildDiscoveryResult(status, output, {
        result: status === 0 ? discoveredResult : null,
        ...(error === undefined ? {} : { error }),
      }),
  });
}

export function listedHooks(value: unknown): readonly ListedHook[] {
  if (!isRecord(value) || !Array.isArray(value['data'])) {
    throw new Error('hooks/list result is missing data');
  }
  return value['data'].flatMap((entry): readonly ListedHook[] => {
    if (!isRecord(entry) || !Array.isArray(entry['hooks'])) return [];
    return entry['hooks'].flatMap((hook): readonly ListedHook[] =>
      isRecord(hook)
        ? [
            {
              key: hook['key'],
              currentHash: hook['currentHash'],
              command: hook['command'],
              eventName: hook['eventName'],
              trustStatus: hook['trustStatus'],
            },
          ]
        : [],
    );
  });
}

function hookTrustState(value: unknown): Readonly<Record<string, { trusted_hash: string }>> {
  const hooks = listedHooks(value);
  if (!hooks.some((hook) => hook.eventName === 'sessionStart')) {
    throw new Error('hooks/list did not expose the installed SessionStart hook');
  }
  return Object.fromEntries(
    hooks.map((hook) => {
      if (typeof hook.key !== 'string' || typeof hook.currentHash !== 'string') {
        throw new Error('hooks/list returned a hook without its trust key or current hash');
      }
      return [hook.key, { trusted_hash: hook.currentHash }];
    }),
  );
}

function trustedSessionStartCount(value: unknown): number {
  return listedHooks(value).filter(
    (hook) => hook.eventName === 'sessionStart' && hook.trustStatus === 'trusted',
  ).length;
}

interface TrustSessionState {
  readonly setInitial: (value: unknown) => void;
  readonly setVerified: (value: unknown) => void;
  readonly send: (id: number, method: string, params: unknown) => void;
  readonly complete: (status: number, error?: string) => void;
}

function handleVerifiedHooks(result: unknown, session: TrustSessionState): void {
  session.setVerified(result);
  if (trustedSessionStartCount(result) < 1) {
    session.complete(1, 'SessionStart hook is still untrusted after config/batchWrite');
    return;
  }
  session.complete(0);
}

function handleTrustStep(
  id: number,
  result: unknown,
  context: Readonly<{ cwd: string; session: TrustSessionState }>,
): void {
  const { cwd, session } = context;
  switch (id) {
    case RPC_ID_INITIALIZE:
      session.send(RPC_ID_FIRST_LIST, 'hooks/list', { cwd });
      return;
    case RPC_ID_FIRST_LIST:
      session.setInitial(result);
      session.send(RPC_ID_BATCH_WRITE, 'config/batchWrite', {
        edits: [{ keyPath: 'hooks.state', value: hookTrustState(result), mergeStrategy: 'upsert' }],
        reloadUserConfig: true,
      });
      return;
    case RPC_ID_BATCH_WRITE:
      session.send(RPC_ID_VERIFY_LIST, 'hooks/list', { cwd });
      return;
    case RPC_ID_VERIFY_LIST:
      handleVerifiedHooks(result, session);
      return;
    default:
      return;
  }
}

function dispatchTrustMessage(
  message: Readonly<Record<string, unknown>>,
  cwd: string,
  session: TrustSessionState,
): void {
  if (message['error'] !== undefined) {
    session.complete(1, `app-server RPC failed: ${JSON.stringify(message['error'])}`);
    return;
  }
  if (typeof message['id'] !== 'number') return;
  handleTrustStep(message['id'], message['result'] ?? null, { cwd, session });
}

function handleTrustLine(line: string, cwd: string, session: TrustSessionState): void {
  if (line.trim().length === 0) return;
  try {
    const message: unknown = JSON.parse(line);
    if (!isRecord(message)) return;
    dispatchTrustMessage(message, cwd, session);
  } catch (error) {
    session.complete(1, `Invalid hook trust app-server response: ${errorMessage(error)}`);
  }
}

function buildTrustResult(
  status: number,
  output: AppServerOutput,
  state: Readonly<{ initial: unknown; verified: unknown; error?: string }>,
): HookTrustResult {
  return {
    status,
    stdout: output.stdout,
    stderr: output.stderr,
    initial: state.initial,
    verified: state.verified,
    ...(state.error === undefined ? {} : { error: state.error }),
  };
}

export async function trustInstalledHooks(
  environment: Readonly<NodeJS.ProcessEnv>,
  cwd: string,
): Promise<HookTrustResult> {
  const state: { initial: unknown; verified: unknown } = { initial: null, verified: null };
  return await runAppServerSession<HookTrustResult>(environment, cwd, {
    hooks: {
      label: 'hook trust',
      onLine: (line, { send, complete }) => {
        handleTrustLine(line, cwd, {
          setInitial: (value) => {
            state.initial = value;
          },
          setVerified: (value) => {
            state.verified = value;
          },
          send,
          complete,
        });
      },
    },
    buildResult: (status, output, error) =>
      buildTrustResult(status, output, {
        ...state,
        ...(error === undefined ? {} : { error }),
      }),
  });
}
