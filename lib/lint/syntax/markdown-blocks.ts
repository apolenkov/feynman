// Detect a rewrite that changes Markdown block kinds rather than diagram geometry.
import {
  advanceFence,
  containerLine,
  type FenceState,
  opensHtmlBlock,
  splitLines,
} from './fences.ts';

const THEMATIC = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/u;

function tableCells(text: string): readonly string[] {
  return text
    .replace(/^\|/u, '')
    .replace(/\|$/u, '')
    .split(/(?<!\\)\|/u);
}

function startsTable(previous: string, text: string): boolean {
  if (!previous.includes('|') || !text.includes('-')) return false;
  const cells = tableCells(text);
  return (
    cells.length === tableCells(previous).length &&
    cells.every((cell) => /^:?-+:?$/u.test(cell.trim()))
  );
}

// A spaced rule looks like nested bullets. Inspect the last run of markers
// together with the content left after removing the containers.
function thematicBreak(line: string, text: string): boolean {
  if (THEMATIC.test(text)) return true;
  if (!/^(?:-{1,2}|\*{1,2})$/u.test(text)) return false;
  const markers = line.replaceAll(/[ \t]/gu, '');
  return markers.endsWith('***') || markers.endsWith('---');
}

function continuation(previous: string, text: string): string | undefined {
  if (previous === '') return undefined;
  if (/^(?:=+|--)$/u.test(text)) return 'Setext headings';
  if (startsTable(previous, text)) return 'Markdown tables';
  return undefined;
}

// Only ASCII spaces and tabs separate Markdown fields here. A GitHub footnote
// can contain prose after the colon, unlike a bare reference destination.
const LINK_DEFINITION =
  /^\[(?:\^[^\] \t]+\]:|(?:\\.|[^\]\\[])+\]:[ \t]*(?:$|<|[^ \t]+(?:$|[ \t]+["'(])))/u;

function blockKind(line: string, text: string, previous: string): string | undefined {
  if (opensHtmlBlock(text)) return 'HTML blocks';
  if (/^#{1,6}(?:[ \t]|$)/u.test(text)) return 'Markdown headings';
  if (thematicBreak(line, text)) return 'Markdown thematic breaks';
  if (LINK_DEFINITION.test(text)) return 'link definitions';
  return continuation(previous, text);
}

interface BlockScan {
  readonly fence: FenceState;
  readonly previous: string;
  readonly blocks: string;
}

// Keep the order of block markers, ignoring literal lines inside fences.
function scanLine({ fence, previous, blocks }: BlockScan, line: string): BlockScan {
  const step = advanceFence(fence, line);
  if (step.fenceLine) {
    return { fence: step.state, previous: '', blocks: blocks + '\nMarkdown fences:' + line };
  }
  if (step.state.ticks !== 0) return { fence: step.state, previous: '', blocks };
  const { text } = containerLine(line);
  const kind = blockKind(line, text, previous);
  if (kind === undefined) return { fence: step.state, previous: text, blocks };
  const marker = kind + ':' + line.replaceAll(/\s/gu, '');
  return { fence: step.state, previous: '', blocks: blocks + '\n' + marker };
}

function blockLines(text: string, fence: FenceState): readonly string[] {
  return splitLines(text)
    .reduce<BlockScan>(scanLine, { fence, previous: '', blocks: '' })
    .blocks.split('\n');
}

export function blockChange(before: string, after: string, fence: FenceState): string | undefined {
  const original = blockLines(before, fence);
  const candidate = blockLines(after, fence);
  const index = candidate.findIndex((block, i) => block !== original[i]);
  const changed = index < 0 ? original[candidate.length] : candidate[index];
  return changed?.split(':')[0];
}
