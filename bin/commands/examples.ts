import fs from 'node:fs';
import path from 'node:path';

import { EXAMPLES_HELP, exitWithErrors, exitWithHelp } from '../cli/help.ts';

interface ExampleEntry {
  readonly name: string;
  readonly title: string;
  readonly question: string;
  readonly path: string;
}

// EXAMPLES_DIR resolves to <repo>/examples.
// import.meta.dirname is bin/commands/, so we need '../../' to reach repo root.
const EXAMPLES_DIR = path.resolve(import.meta.dirname, '..', '..', 'examples');

function examplesIndex(): ExampleEntry[] {
  if (!fs.existsSync(EXAMPLES_DIR)) return [];

  return fs
    .readdirSync(EXAMPLES_DIR)
    .filter((name) => name.endsWith('.md'))
    .toSorted()
    .map((name) => {
      const file = path.join(EXAMPLES_DIR, name);
      const content = fs.readFileSync(file, 'utf8');
      const title = /^#\s*(.+)$/m.exec(content)?.[1]?.trim() ?? name;
      const question = /^> (.*)$/m.exec(content)?.[1]?.trim() ?? '';
      return {
        name: name.replace(/\.md$/, ''),
        title,
        question,
        path: file,
      };
    });
}

export type ExampleArguments =
  | { readonly kind: 'help' }
  | { readonly kind: 'error'; readonly messages: readonly string[] }
  | { readonly kind: 'list' }
  | { readonly kind: 'random' }
  | { readonly kind: 'named'; readonly name: string };

const RANDOM_PREVIEW_LINE_LIMIT = 26;

type NameFlagResult =
  | { readonly kind: 'ok'; readonly name: string | undefined }
  | { readonly kind: 'error'; readonly messages: readonly string[] };

function isNameFlag(arg: string | undefined): boolean {
  return arg === '--name' || arg === '-n';
}

function isRandomFlag(arg: string): boolean {
  return arg === '--random' || arg === '-r';
}

function isNameValue(args: readonly string[], index: number): boolean {
  const value = args[index + 1];
  return value !== undefined && value !== '' && !value.startsWith('-');
}

function missingNameBeforeDuplicate(
  firstMissing: number | undefined,
  duplicate: number | undefined,
): boolean {
  if (firstMissing === undefined) return false;
  return duplicate === undefined || firstMissing < duplicate;
}

function parseExampleName(args: readonly string[]): NameFlagResult {
  const nameFlagIndices = args.flatMap((arg, index) => (isNameFlag(arg) ? [index] : []));
  const firstMissing = nameFlagIndices.find((index) => !isNameValue(args, index));
  const valid = nameFlagIndices.filter((index) => isNameValue(args, index));
  const duplicate = valid[1];
  if (missingNameBeforeDuplicate(firstMissing, duplicate)) {
    return { kind: 'error', messages: ['feynman examples: --name requires a value'] };
  }
  if (duplicate !== undefined) {
    return { kind: 'error', messages: ['feynman examples: duplicate --name'] };
  }
  const nameIndex = valid[0];
  return { kind: 'ok', name: nameIndex === undefined ? undefined : args[nameIndex + 1] };
}

function isConsumedNameValue(args: readonly string[], index: number): boolean {
  return index > 0 && isNameFlag(args[index - 1]) && isNameValue(args, index - 1);
}

function isKnownExampleArg(args: readonly string[], arg: string, index: number): boolean {
  return isNameFlag(arg) || isRandomFlag(arg) || isConsumedNameValue(args, index);
}

function unexpectedExampleArgsError(args: readonly string[]): ExampleArguments | null {
  const unknown = args.filter((arg, index) => !isKnownExampleArg(args, arg, index));
  if (unknown.length === 0) return null;
  return {
    kind: 'error',
    messages: [
      `feynman examples: unexpected arguments "${unknown.join(' ')}"`,
      'Run `feynman examples --help` for usage.',
    ],
  };
}

function selectExampleMode(random: boolean, name: string | undefined): ExampleArguments {
  if (random) return { kind: 'random' };
  if (name !== undefined) return { kind: 'named', name };
  return { kind: 'list' };
}

export function parseExampleArguments(args: readonly string[]): ExampleArguments {
  if (args.includes('--help') || args.includes('-h')) return { kind: 'help' };
  const parsedName = parseExampleName(args);
  if (parsedName.kind === 'error') return parsedName;
  const random = args.some(isRandomFlag);
  if (random && parsedName.name !== undefined) {
    return { kind: 'error', messages: ['feynman examples: use either --random or --name'] };
  }
  return unexpectedExampleArgsError(args) ?? selectExampleMode(random, parsedName.name);
}

function printRandomExample(entries: readonly ExampleEntry[]): void {
  const entry = entries[Math.floor(Math.random() * entries.length)];
  if (!entry) return;
  const content = fs.readFileSync(entry.path, 'utf8');
  console.log(`\n[${entry.name}] ${entry.title}\n`);
  console.log('Question:');
  console.log(entry.question !== '' ? `> ${entry.question}` : '(no question marker found)');
  console.log('\nPreview:\n');
  const lines = content.split('\n').slice(0, RANDOM_PREVIEW_LINE_LIMIT);
  console.log(lines.join('\n'));
}

function printNamedExample(entries: readonly ExampleEntry[], name: string): void {
  const entry = entries.find((item) => item.name === name);
  if (!entry) {
    console.error(`feynman examples: unknown example '${name}'`);
    process.exit(2);
  }
  const content = fs.readFileSync(entry.path, 'utf8');
  console.log(`\n[${entry.name}] ${entry.title}\n`);
  console.log(content);
}

function printExampleList(entries: readonly ExampleEntry[]): void {
  console.log('Available examples:\n');
  for (const entry of entries) {
    const suffix = entry.question !== '' ? ` — ${entry.question}` : '';
    console.log(`- ${entry.name}`);
    console.log(`  ${entry.title}${suffix}`);
  }
}

function renderExamples(
  parsed: Extract<ExampleArguments, { readonly kind: 'list' | 'random' | 'named' }>,
  entries: readonly ExampleEntry[],
): void {
  if (parsed.kind === 'random') {
    printRandomExample(entries);
    return;
  }
  if (parsed.kind === 'named') {
    printNamedExample(entries, parsed.name);
    return;
  }
  printExampleList(entries);
}

export function cmdExamples(args: readonly string[]): void {
  const parsed = parseExampleArguments(args);
  if (parsed.kind === 'help') exitWithHelp(EXAMPLES_HELP);
  if (parsed.kind === 'error') exitWithErrors(parsed.messages);

  const entries = examplesIndex();
  if (entries.length === 0) {
    console.log('No examples found under examples/.');
    process.exit(0);
  }
  renderExamples(parsed, entries);
  process.exit(0);
}
