// Checks copied standard files against version.json hashes without network access.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface StandardVersion {
  readonly version: string;
  readonly hash: string;
  readonly files: Readonly<Record<string, string>>;
}

function sha256(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

function aggregateHash(files: Readonly<Record<string, string>>): string {
  const lines = Object.entries(files)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([name, hash]) => `${name}:${hash}`);
  return sha256(lines.join("\n"));
}

export function readVersion(directory: string): StandardVersion {
  const value: unknown = JSON.parse(readFileSync(join(directory, "version.json"), "utf8"));
  return value as StandardVersion;
}

/** Problems of one standard directory: unreadable version.json, missing or changed files, bad hash. */
export function verifyStandard(directory: string): string[] {
  let version: StandardVersion;
  try {
    version = readVersion(directory);
  } catch (error) {
    return [`version.json: ${error instanceof Error ? error.message : String(error)}`];
  }
  const problems = Object.entries(version.files)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .flatMap(([name, expected]) => {
      const path = join(directory, name);
      if (!existsSync(path)) return [`${name}: missing`];
      const actual = sha256(readFileSync(path));
      return actual === expected ? [] : [`${name}: expected ${expected}, got ${actual}`];
    });
  if (aggregateHash(version.files) !== version.hash) problems.push("version.json: hash mismatch");
  return problems;
}

function main(): void {
  const problems = verifyStandard(import.meta.dirname);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`standards hash: ${problem}`);
    process.exitCode = 1;
    return;
  }
  const version = readVersion(import.meta.dirname);
  console.log(`standards ${version.version} ${version.hash} ok`);
}

if (import.meta.main) main();
