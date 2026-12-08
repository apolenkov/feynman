// Reads the pull request title from PR_TITLE. Exit code: 0 accepted, 1 rejected, 2 no title.
import { titleProblems } from './pr-title-rules.ts';

const title = (process.env['PR_TITLE'] ?? '').trim();
if (title === '') {
  console.error('PR_TITLE is empty');
  process.exit(2);
}
const problems = titleProblems(title);
for (const problem of problems) console.error(`The pull request title ${problem}.`);
process.exit(problems.length === 0 ? 0 : 1);
