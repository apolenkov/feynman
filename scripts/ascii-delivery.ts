import fs from 'node:fs';
import path from 'node:path';

import type { HookTrustRunner, SkillDiscoveryRunner } from './ascii-app-server.ts';
import type { Arm } from './ascii-call-plan.ts';
import { type HookWrapper, setupHook } from './ascii-delivery-hook.ts';
import {
  extractPackagedArtifact,
  type InstalledSkill,
  type IsolatedHome,
  setupNative,
} from './ascii-delivery-setup.ts';
import { baselineSnapshot, nativeSnapshot } from './ascii-delivery-snapshots.ts';
import { combinedError, errorMessage, type PackagedArtifact, writeJson } from './ascii-evidence.ts';
import type { EvaluationCommandRunner } from './evaluate.ts';

export { applySetting, type HookWrapper } from './ascii-delivery-hook.ts';
export { type InstalledSkill, type IsolatedHome } from './ascii-delivery-setup.ts';

const PRIVATE_DIR_MODE = 0o700;
const PRIVATE_FILE_MODE = 0o600;
const NETWORK_VARIABLE =
  /^(HTTPS?_PROXY|ALL_PROXY|NO_PROXY|https?_proxy|all_proxy|no_proxy|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS)$/;

const ISOLATED_CONFIG_TOML = [
  '[features]',
  'plugins = true',
  'remote_plugin = false',
  'recommended_plugins = false',
  'daemon_auto_start = false',
  '',
].join('\n');

export interface HomeCreationConfig {
  readonly temporaryRoot: string;
  readonly authSource: string;
  readonly environment: Readonly<NodeJS.ProcessEnv>;
  readonly removeTemporaryHome: (home: string) => void;
}

export interface DeliveryContext {
  readonly homesByArm: ReadonlyMap<Arm, IsolatedHome>;
  readonly packageRootsByArm: ReadonlyMap<Arm, string>;
  readonly installedSkill: InstalledSkill | null;
  readonly nativeInitial: Readonly<Record<string, unknown>> | null;
  readonly hookWrapper: HookWrapper | null;
}

export interface DeliveryDependencies {
  readonly runner: EvaluationCommandRunner;
  readonly discover: SkillDiscoveryRunner;
  readonly trustHooks: HookTrustRunner;
}

function isolatedEnvironment(
  environment: Readonly<NodeJS.ProcessEnv>,
  home: string,
  codexHome: string,
): Readonly<NodeJS.ProcessEnv> {
  const network = Object.fromEntries(
    Object.entries(environment).filter(([name]) => NETWORK_VARIABLE.test(name)),
  );
  return {
    PATH: environment['PATH'],
    HOME: home,
    CODEX_HOME: codexHome,
    NO_COLOR: '1',
    ...network,
  };
}

function removeHomePreservingError(
  homePath: string,
  primaryError: Error,
  removeTemporaryHome: (home: string) => void,
): Error {
  try {
    removeTemporaryHome(homePath);
    return primaryError;
  } catch (cleanupError) {
    return combinedError(primaryError, cleanupError, 'Additional cleanup failure');
  }
}

function createIsolatedHome(arm: Arm, config: HomeCreationConfig): IsolatedHome {
  const home = fs.mkdtempSync(path.join(config.temporaryRoot, `feynman-ascii-${arm}-`));
  try {
    const codexHome = path.join(home, '.codex');
    fs.mkdirSync(codexHome, { mode: PRIVATE_DIR_MODE });
    const authTarget = path.join(codexHome, 'auth.json');
    fs.copyFileSync(config.authSource, authTarget);
    fs.chmodSync(authTarget, PRIVATE_FILE_MODE);
    fs.writeFileSync(path.join(codexHome, 'config.toml'), ISOLATED_CONFIG_TOML, {
      mode: PRIVATE_FILE_MODE,
    });
    return {
      arm,
      home,
      codexHome,
      environment: isolatedEnvironment(config.environment, home, codexHome),
    };
  } catch (error) {
    const primary = error instanceof Error ? error : new Error(errorMessage(error));
    throw removeHomePreservingError(home, primary, config.removeTemporaryHome);
  }
}

function cleanupHomesAfterError(
  created: readonly IsolatedHome[],
  error: unknown,
  removeTemporaryHome: (home: string) => void,
): Error {
  const initialError = error instanceof Error ? error : new Error(errorMessage(error));
  return [...created]
    .toReversed()
    .reduce(
      (activeError, home) => removeHomePreservingError(home.home, activeError, removeTemporaryHome),
      initialError,
    );
}

export function createSelectedHomes(
  arms: readonly Arm[],
  config: HomeCreationConfig,
): readonly IsolatedHome[] {
  const created: IsolatedHome[] = [];
  try {
    for (const arm of arms) created.push(createIsolatedHome(arm, config));
    return created;
  } catch (error) {
    throw cleanupHomesAfterError(created, error, config.removeTemporaryHome);
  }
}

function verifyBaselineHome(baselineHome: IsolatedHome | undefined, output: string): void {
  if (baselineHome === undefined) return;
  const snapshot = baselineSnapshot(baselineHome);
  writeJson(path.join(output, 'baseline-initial-state.json'), snapshot);
  if (Object.values(snapshot).some((value) => value === true)) {
    throw new Error('Baseline home unexpectedly contains inherited delivery state');
  }
}

function verifyNativeInitialState(
  nativeHome: IsolatedHome | undefined,
  installedSkill: InstalledSkill | null,
  output: string,
): Readonly<Record<string, unknown>> | null {
  if (nativeHome === undefined || installedSkill === null) return null;
  const nativeInitial = nativeSnapshot(nativeHome, installedSkill);
  writeJson(path.join(output, 'native-initial-state.json'), nativeInitial);
  if (
    nativeInitial['hooksPresent'] === true ||
    nativeInitial['feynmanStatePresent'] === true ||
    nativeInitial['feynmanActivePresent'] === true
  ) {
    throw new Error('Native skill home unexpectedly contains hook state');
  }
  return nativeInitial;
}

function extractDeliveryPackages(
  paths: Readonly<{ root: string; output: string }>,
  target: Readonly<{ homes: readonly IsolatedHome[]; artifact: PackagedArtifact }>,
  runner: EvaluationCommandRunner,
): ReadonlyMap<Arm, string> {
  return new Map(
    target.homes
      .filter((home) => home.arm !== 'baseline')
      .map((home) => [home.arm, extractPackagedArtifact(paths, target.artifact, { home, runner })]),
  );
}

export async function configureDeliveries(
  paths: Readonly<{ root: string; output: string }>,
  target: Readonly<{ homes: readonly IsolatedHome[]; artifact: PackagedArtifact }>,
  deps: DeliveryDependencies,
): Promise<DeliveryContext> {
  const homesByArm: ReadonlyMap<Arm, IsolatedHome> = new Map(
    target.homes.map((home) => [home.arm, home]),
  );
  const packageRootsByArm = extractDeliveryPackages(paths, target, deps.runner);
  verifyBaselineHome(homesByArm.get('baseline'), paths.output);
  const nativeHome = homesByArm.get('native');
  const nativePackage = packageRootsByArm.get('native');
  const installedSkill =
    nativeHome === undefined || nativePackage === undefined
      ? null
      : await setupNative({ packageRoot: nativePackage, output: paths.output }, nativeHome, deps);
  const nativeInitial = verifyNativeInitialState(nativeHome, installedSkill, paths.output);
  const hookHome = homesByArm.get('hook');
  const hookPackage = packageRootsByArm.get('hook');
  const hookWrapper =
    hookHome === undefined || hookPackage === undefined
      ? null
      : await setupHook(
          { root: paths.root, packageRoot: hookPackage, output: paths.output },
          hookHome,
          deps,
        );
  return { homesByArm, packageRootsByArm, installedSkill, nativeInitial, hookWrapper };
}
