// A squash merge turns the pull request title into the commit subject on main, where it stays.
// This check keeps internal working notes out of that subject.
import { hash } from 'node:crypto';

// Words of the maintainer's internal process, stored as SHA-256 so that the tree does not repeat them.
const INTERNAL_WORDS: ReadonlySet<string> = new Set([
  'b67edcdb95503aaeb8980b7017c4f7488871ce5908a5c945fb1b6334b808e960',
  '11a612955151cd7a59f06966c9a2bc2a285b69e0141bd7fb219a2719eb98378c',
]);

export function titleProblems(
  title: string,
  internalWords: ReadonlySet<string> = INTERNAL_WORDS,
): readonly string[] {
  const words = title.toLowerCase().match(/\p{L}+/gu) ?? [];
  return [
    ...(/^\s*\[/.test(title) ? ['starts with a tag in square brackets'] : []),
    ...(/\bTASK-\d+/i.test(title) ? ['carries a tracker number'] : []),
    ...words
      .filter((word) => internalWords.has(hash('sha256', word, 'hex')))
      .map((word) => `uses "${word}", a word of the internal process`),
  ];
}
