import { runDocsCheck } from '../../scripts/checks/docs.ts';

export function docsResult(root?: string): { status: number; stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const status = runDocsCheck(root, {
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
  });
  return { status, stdout, stderr };
}
