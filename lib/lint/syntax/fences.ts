// One fence model for lint and autofix. Match the opening marker and length;
// tagged code is protected for both CommonMark fence characters. Quoted and
// list-marker fences are conservatively protected even without a language tag.

const CONTAINER_MARKERS = /^(?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])))+/u;
const OPEN_FENCE = /^(`{3,}|~{3,})(.*)$/u;
const CLOSE_FENCE = /^(?:`{3,}|~{3,})$/u;
const TAB_STOP = 4;

export interface FenceState {
  readonly ticks: number;
  readonly marker: string;
  readonly tagged: boolean;
  readonly info: string;
  readonly listIndents: readonly number[];
}

interface FenceStep {
  readonly state: FenceState;
  readonly fenceLine: boolean;
  readonly endedContainer: boolean;
}

interface ContainerLine {
  readonly text: string;
  readonly levels: readonly string[];
}

export const OUTSIDE_FENCE: FenceState = Object.freeze({
  ticks: 0,
  marker: '',
  tagged: false,
  info: '',
  listIndents: [],
});

// Expand only the prefix, before removing the optional space after each quote marker.
function indentLevels(prefix: string): readonly string[] {
  if (prefix === '') return [''];
  const [head = '', ...tail] = prefix.split('\t');
  const expanded = tail.reduce(
    (left, right) => left + ' '.repeat(TAB_STOP - (left.length % TAB_STOP)) + right,
    head,
  );
  return expanded
    .split('>')
    .map((part, depth) => (depth > 0 && part.startsWith(' ') ? part.slice(1) : part));
}

export function containerLine(line: string): ContainerLine {
  const markers = CONTAINER_MARKERS.exec(line)?.[0] ?? '';
  const rest = line.slice(markers.length);
  const whitespace = /^[ \t]*/u.exec(rest)?.[0] ?? '';
  return { text: rest.trim(), levels: indentLevels(markers + whitespace) };
}

// CommonMark block-level HTML tags can start a block even without a closing angle bracket.
const HTML_BLOCK_TAGS = new Set(
  (
    'address article aside base basefont blockquote body caption center col colgroup dd details ' +
    'dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 ' +
    'head header hr html iframe legend li link main menu menuitem nav noframes ol optgroup option ' +
    'p param search section summary table tbody td tfoot th thead title tr track ul'
  ).split(' '),
);

export function opensHtmlBlock(text: string): boolean {
  // A complete tag on its own line can also start a type 7 HTML block.
  if (/^<\/?[a-z][a-z0-9-]*(?:[ \t]+[^<>]*)?\/?>$/iu.test(text)) return true;
  if (/^<(?:!--|(?:script|style|pre|textarea)(?=[ \t>]|$)|\?|![a-z]|!\[CDATA\[)/iu.test(text))
    return true;
  const tag = /^<\/?([a-z][a-z0-9-]*)(?=[ \t]|\/?>|$)/iu.exec(text)?.[1];
  return tag !== undefined && HTML_BLOCK_TAGS.has(tag.toLowerCase());
}

function openFence(line: ContainerLine, endedContainer = false): FenceStep {
  const match = OPEN_FENCE.exec(line.text);
  const [, run = '', rawInfo = ''] = match ?? [];
  const marker = run.charAt(0);
  const info = rawInfo.trim();
  if (match === null || (marker === '`' && info.includes('`'))) {
    return { state: OUTSIDE_FENCE, fenceLine: false, endedContainer };
  }
  const listIndents = line.levels.map((level) => (level.trim() === '' ? 0 : level.length));
  const state = {
    ticks: run.length,
    marker,
    info,
    tagged: info !== '' || listIndents.length > 1 || listIndents.some((indent) => indent > 0),
    listIndents,
  };
  return { state, fenceLine: true, endedContainer };
}

function leavesContainer(state: FenceState, line: ContainerLine): boolean {
  if (line.levels.length < state.listIndents.length) return true;
  return state.listIndents.some((required, depth) => {
    const part = line.levels[depth] ?? '';
    const blank = depth === line.levels.length - 1 && line.text === '' && part.trim() === '';
    return !blank && part.length - part.trimStart().length < required;
  });
}

function closesFence(state: FenceState, line: ContainerLine): boolean {
  return (
    line.levels.length === state.listIndents.length &&
    line.levels.every((level) => level.trim() === '') &&
    CLOSE_FENCE.test(line.text) &&
    line.text.startsWith(state.marker) &&
    line.text.length >= state.ticks
  );
}

export function advanceFence(state: FenceState, line: string): FenceStep {
  const content = containerLine(line);
  if (state.ticks === 0) return openFence(content);
  if (leavesContainer(state, content)) return openFence(content, true);
  return closesFence(state, content)
    ? { state: OUTSIDE_FENCE, fenceLine: true, endedContainer: false }
    : { state, fenceLine: false, endedContainer: false };
}

export function fenceOpening(line: string): FenceState | undefined {
  const step = advanceFence(OUTSIDE_FENCE, line);
  return step.fenceLine ? step.state : undefined;
}

function isFenceBoundary(state: FenceState, line: string | undefined): boolean {
  if (line === undefined) return false;
  const step = advanceFence(state, line);
  return step.fenceLine || step.endedContainer;
}

// A container boundary can end a code block without consuming the next line.
export function nextFenceLine(lines: readonly string[], from: number, state: FenceState): number {
  for (let k = from; k < lines.length; k++) {
    if (isFenceBoundary(state, lines[k])) return k;
  }
  return lines.length;
}

export function afterFenceLine(lines: readonly string[], close: number, state: FenceState): number {
  const line = lines[close];
  return line !== undefined && !advanceFence(state, line).endedContainer ? close + 1 : close;
}

export function isProtectedFenceBody(state: FenceState, processFenced: boolean): boolean {
  return state.ticks > 0 && (!processFenced || state.tagged);
}

// CRLF, CR and LF each end a line, so width and editor offsets stay consistent.
export function splitLines(text: string): string[] {
  return text.split(/\r\n?|\n/u);
}
