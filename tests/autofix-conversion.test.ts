// tests/autofix-conversion.test.ts — L11 and L15 frame conversion and the --fix CLI
// Uses node:test + node:assert/strict. Zero deps.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import type { FrameNodeFull } from '../lib/lint/autofix.ts';
import { autofix, autofixFrameToDotLeader, autofixFrameToPlain } from '../lib/lint/autofix.ts';

function lineAt(lines: readonly string[], index: number): string {
  const line = lines[index];
  if (line === undefined) throw new RangeError(`missing line ${index}`);
  return line;
}

// ---------------------------------------------------------------------------
// Helpers — build frame node objects matching the autofix.ts contract.
// A frame node = { kind: 'frame', top, inner, bottom, indent, start, end }
// `top` and `bottom` are the raw border lines (with corners), `inner` is an
// array of raw inner lines (with leading and trailing │ as authored).
// `indent` is the leading-space string of the top line.
// ---------------------------------------------------------------------------
function frameNode(top: string, inner: string[], bottom: string, indent?: string): FrameNodeFull {
  return {
    kind: 'frame',
    top,
    inner,
    bottom,
    indent: indent ?? '',
  };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Shared fixture directory for Pattern D/A/B/C tests
// ---------------------------------------------------------------------------
const fixturesDir = path.resolve(import.meta.dirname, 'fixtures', 'autofix');

describe('autofixFrameToDotLeader — L11 conversion', () => {
  it('exports autofixFrameToDotLeader', () => {
    assert.equal(typeof autofixFrameToDotLeader, 'function');
  });

  it('5-row frame with label/state pattern converts to dot-leader (shape check)', () => {
    const node = {
      kind: 'frame',
      top: '┌──────────────┐',
      inner: [
        '│ a ........ ok    │',
        '│ b ........ wait  │',
        '│ c ........ wip   │',
        '│ d ........ done  │',
        '│ e ........ done  │',
      ],
      bottom: '└──────────────┘',
      indent: '',
    };
    const out = autofixFrameToDotLeader(node);
    const lines = out.split('\n');
    assert.equal(lines.length, 5, '5 output rows');
    for (const ln of lines) {
      // No frame chars
      assert.doesNotMatch(ln, /[│┌┐└┘]/, `row "${ln}" must have no frame chars`);
      // Dot-leader shape: label + spaces + dots(>=3) + spaces + state
      assert.match(ln, / \.{3,} /, `row "${ln}" must be dot-leader`);
    }
    // Column alignment: every row has same dot-count
    const dotCounts = lines.map((ln) => (/\.+/.exec(ln) ?? [''])[0].length);
    assert.equal(new Set(dotCounts).size, 1, `dot-counts must be equal: ${dotCounts.join(',')}`);
    // Content preserved
    assert.ok(out.includes('ok'));
    assert.ok(out.includes('wait'));
    assert.ok(out.includes('done'));
  });

  it('preserves Unicode markers (✓, ✗, ←)', () => {
    const node = {
      kind: 'frame',
      top: '┌──────────────────┐',
      inner: ['│ a ........ ✓ done  │', '│ b ........ ✗ fail  │', '│ c ........ ← готов │'],
      bottom: '└──────────────────┘',
      indent: '',
    };
    const out = autofixFrameToDotLeader(node);
    assert.ok(out.includes('✓ done'), `expected '✓ done' in: ${out}`);
    assert.ok(out.includes('✗ fail'), `expected '✗ fail' in: ${out}`);
    assert.ok(out.includes('← готов'), `expected '← готов' in: ${out}`);
  });

  it('preserves the complete multiword payload after directional status markers', () => {
    for (const payload of ['✓ built successfully', '← готов к запуску']) {
      const node = frameNode('┌─ Deploy ─┐', [`│ api ${payload} │`], '└──────────┘');
      const out = autofixFrameToDotLeader(node);
      assert.ok(out.includes('Deploy'));
      assert.ok(out.includes('api'));
      assert.ok(out.includes(payload), `lost status payload from ${payload}: ${out}`);
    }
  });

  it('starts a `→` state at its shaft and leaves `──` before `✓` or `←` in the label', () => {
    const node = frameNode(
      '┌──────────────────┐',
      ['│ Web ──✓ ok       │', '│ X ──← готов      │', '│ API ──→ Queue    │'],
      '└──────────────────┘',
    );
    assert.equal(
      autofixFrameToDotLeader(node),
      ['Web ── .... ✓ ok', 'X ──   .... ← готов', 'API    .... ──→ Queue'].join('\n'),
    );
  });

  it('preserves the title, labels, and statuses during direct conversion', () => {
    const node = frameNode(
      '┌─ Production ─┐',
      ['│ API ... ok   │', '│ Web ... fail │'],
      '└──────────────┘',
    );
    const out = autofixFrameToDotLeader(node);
    assert.equal(out.split('\n')[0], 'Production');
    for (const content of ['API', 'ok', 'Web', 'fail']) assert.ok(out.includes(content));
  });

  it('preserves a title for the one-item L11 conversion and converges', () => {
    const input = '┌─ Release ─┐\n│ Deploy ... ready │\n└──────────────────┘';
    const options = { processFenced: true, convertL11: true } as const;
    const once = autofix(input, options);
    assert.equal(once.split('\n')[0], 'Release');
    assert.ok(once.includes('Deploy'));
    assert.ok(once.includes('ready'));
    assert.equal(autofix(once, options), once);
  });

  it('preserves a title through the L15 status fallback to L11', () => {
    const input = '┌─ Production ─┐\n│ API ... ok   │\n│ Web ... fail │\n└──────────────┘';
    const options = { processFenced: true, convertL11: true, convertL15: true } as const;
    const once = autofix(input, options);
    assert.equal(once.split('\n')[0], 'Production');
    for (const content of ['API', 'ok', 'Web', 'fail']) assert.ok(once.includes(content));
    assert.equal(autofix(once, options), once);
  });

  it('non-pattern prose emits bullets', () => {
    const node = {
      kind: 'frame',
      top: '┌──────────────────┐',
      inner: ['│ free-form note   │', '│ another sentence │'],
      bottom: '└──────────────────┘',
      indent: '',
    };
    const out = autofixFrameToDotLeader(node);
    const lines = out.split('\n');
    assert.match(lineAt(lines, 0), /^\s*-\s+/);
    assert.match(lineAt(lines, 1), /^\s*-\s+/);
  });

  it('preserves indentation', () => {
    const node = {
      kind: 'frame',
      top: '    ┌──────────┐',
      inner: ['    │ a ... ok   │', '    │ b ... wait │'],
      bottom: '    └──────────┘',
      indent: '    ',
    };
    const out = autofixFrameToDotLeader(node);
    const lines = out.split('\n');
    assert.ok(lineAt(lines, 0).startsWith('    '), 'indentation preserved on row 1');
    assert.ok(lineAt(lines, 1).startsWith('    '), 'indentation preserved on row 2');
  });

  it('idempotency: autofix(autofix(x), CLI opts) is no-op on second pass', () => {
    const input = '┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘';
    const opts = { processFenced: true, convertL11: true };
    const once = autofix(input, opts);
    const twice = autofix(once, opts);
    assert.equal(twice, once, 'second pass must be no-op');
  });

  it('frame with ≥6 inner lines NOT converted (still autofixFrame alignment-only)', () => {
    const input =
      '┌──────────┐\n│ a       │\n│ b       │\n│ c       │\n│ d       │\n│ e       │\n│ f       │\n└──────────┘';
    const out = autofix(input, { processFenced: true, convertL11: true });
    assert.ok(out.includes('┌'), 'frame top corner preserved');
    assert.ok(out.includes('└'), 'frame bottom corner preserved');
  });

  it('frame containing tree NOT converted (whitelist fall-through)', () => {
    const input =
      '┌──────────────┐\n│ root         │\n│ ├── child    │\n│ ├── leaf     │\n└──────────────┘';
    const out = autofix(input, { processFenced: true, convertL11: true });
    assert.ok(out.includes('┌'), 'tree-frame top corner preserved');
    assert.ok(out.includes('├──'), 'tree chars preserved');
  });

  it('frame containing embedded table column NOT converted', () => {
    const input =
      '┌────────────────────────┐\n│ phase │ owner  │ state │\n│ alpha │ tom    │ done  │\n│ beta  │ jules  │ wip   │\n└────────────────────────┘';
    const out = autofix(input, { processFenced: true, convertL11: true });
    assert.ok(out.includes('┌'), 'table-frame preserved');
  });

  it('default autofix() WITHOUT opts still skips fenced content (Phase 8.5 contract)', () => {
    const fenced = '```\n┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘\n```';
    const out = autofix(fenced);
    assert.equal(out, fenced, 'default autofix must NOT touch fenced content');
  });

  it('default autofix() does NOT convert L11 frames (Phase 8.5 alignment-only)', () => {
    // Frame OUTSIDE fences, ≤5 lines. Default autofix must align, not convert.
    const input = '┌──────┐\n│ a ok │\n│ b wait │\n└──────┘';
    const out = autofix(input);
    assert.ok(out.includes('┌'), 'frame must be preserved without convertL11 opt');
  });

  it('CLI opts (processFenced + convertL11) processes fenced content AND converts L11', () => {
    const fenced = '```\n┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘\n```';
    const out = autofix(fenced, { processFenced: true, convertL11: true });
    assert.notEqual(out, fenced, 'CLI opts must transform fenced frame');
    // Frame chars in the body must be gone (fence lines ``` remain).
    const body = out
      .split('\n')
      .filter((l: string) => !/^\s*```/.test(l))
      .join('\n');
    assert.doesNotMatch(body, /[┌┐└┘]/, 'frame corners removed from body');
  });
});

// ---------------------------------------------------------------------------
// False-positive corpus — should-not-touch.md must remain unchanged
// ---------------------------------------------------------------------------
describe('false-positive corpus — autofix must not touch unrelated content', () => {
  it('does not modify should-not-touch.md', () => {
    const text = fs.readFileSync(path.join(fixturesDir, 'should-not-touch.md'), 'utf8').trimEnd();
    assert.equal(autofix(text), text, 'should-not-touch.md was modified by autofix');
  });
});

// ---------------------------------------------------------------------------
// feynman-lint --fix CLI for L11 dot-leader conversion (smoke)
// ---------------------------------------------------------------------------
describe('feynman-lint --fix CLI for L11 dot-leader conversion', () => {
  it('--fix converts L11-eligible frame in file in place', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-l11-'));
    t.after(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const tmp = path.join(dir, 'input.md');
    const input =
      '# title\n\n```\n┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘\n```\n';
    fs.writeFileSync(tmp, input);
    const result = spawnSync(
      process.execPath,
      [path.resolve(import.meta.dirname, '..', 'bin', 'feynman-lint.ts'), '--fix', tmp],
      { encoding: 'utf8' },
    );
    assert.equal(
      result.status,
      0,
      `expected exit 0, got ${String(result.status)}; stderr: ${result.stderr}`,
    );
    const after = fs.readFileSync(tmp, 'utf8');
    assert.notEqual(after, input, 'file must have been modified');
    assert.ok(!after.includes('┌'), 'frame must be removed by L11 dot-leader autofix');
  });

  it('--fix preserves a titled status frame in place', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-l11-'));
    t.after(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const tmp = path.join(dir, 'input.md');
    const input =
      '# Report\n\n```\n┌─ Production ─┐\n│ API ... ok   │\n│ Web ... fail │\n└──────────────┘\n```\n';
    fs.writeFileSync(tmp, input);
    const result = spawnSync(
      process.execPath,
      [path.resolve(import.meta.dirname, '..', 'bin', 'feynman-lint.ts'), '--fix', tmp],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    const after = fs.readFileSync(tmp, 'utf8');
    for (const content of ['Production', 'API', 'ok', 'Web', 'fail'])
      assert.ok(after.includes(content), `lost ${content}: ${after}`);
    assert.doesNotMatch(after, /┌─ Production/);
  });

  it('--fix preserves compact title and complete multiword status payloads', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-l11-'));
    t.after(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const tmp = path.join(dir, 'input.md');
    const input =
      '# Report\n\n```\n┌─Deploy┐\n│ api ✓ built successfully │\n│ web ← готов к запуску │\n└────────┘\n```\n';
    fs.writeFileSync(tmp, input);
    const result = spawnSync(
      process.execPath,
      [path.resolve(import.meta.dirname, '..', 'bin', 'feynman-lint.ts'), '--fix', tmp],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    const after = fs.readFileSync(tmp, 'utf8');
    for (const content of ['Deploy', 'api', '✓ built successfully', 'web', '← готов к запуску'])
      assert.ok(after.includes(content), `lost ${content}: ${after}`);
    assert.equal(
      autofix(after, { processFenced: true, convertL11: true, convertL15: true }),
      after,
    );
  });
});

// ---------------------------------------------------------------------------
// Pattern L15 — homogeneous frame → plain format
// ---------------------------------------------------------------------------
describe('Pattern L15 — homogeneous frame to plain', () => {
  it('converts kv frame to plain key:value lines (fixture)', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'homogeneous-kv-before.md'), 'utf8');
    const after = fs.readFileSync(path.join(fixturesDir, 'homogeneous-kv-after.md'), 'utf8');
    assert.equal(autofix(before, { convertL15: true }), after);
  });

  it('converts bullet frame to plain - item lines (fixture)', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'homogeneous-bullet-before.md'), 'utf8');
    const after = fs.readFileSync(path.join(fixturesDir, 'homogeneous-bullet-after.md'), 'utf8');
    assert.equal(autofix(before, { convertL15: true }), after);
  });

  it('converts prose frame to plain lines (fixture)', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'homogeneous-prose-before.md'), 'utf8');
    const after = fs.readFileSync(path.join(fixturesDir, 'homogeneous-prose-after.md'), 'utf8');
    assert.equal(autofix(before, { convertL15: true }), after);
  });

  it('preserves titled-top title as plain header', () => {
    const node: FrameNodeFull = {
      top: '┌─ Config ─┐',
      inner: ['│ host: localhost │', '│ port: 3000      │'],
      bottom: '└───────────┘',
      indent: '',
    };
    const result = autofixFrameToPlain(node);
    assert.ok(result.startsWith('Config\n'), 'title should appear as first line');
    assert.ok(result.includes('host: localhost'), 'kv lines should be present');
  });

  it('does not convert complex frame (has tree chars)', () => {
    const input = '┌─────────┐\n│ ├── foo │\n│ └── bar │\n└─────────┘\n';
    const result = autofix(input, { convertL15: true });
    assert.ok(result.includes('┌'), 'complex frame must be kept as frame');
  });

  it('does not convert status frame (state markers — left to L11)', () => {
    const input = '┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘\n';
    const result = autofix(input, { convertL15: true });
    assert.ok(result.includes('┌'), 'status frame must not be touched by L15');
  });

  it('does not convert single-inner-line frame (below minimum)', () => {
    const input = '┌─────────────────┐\n│ host: localhost │\n└─────────────────┘\n';
    const result = autofix(input, { convertL15: true });
    assert.ok(result.includes('┌'), 'single-line frame must be kept (L15 requires ≥2 inner lines)');
  });

  it('is idempotent: double pass produces identical output', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'homogeneous-kv-before.md'), 'utf8');
    const once = autofix(before, { convertL15: true });
    const twice = autofix(once, { convertL15: true });
    assert.equal(twice, once, 'L15 autofix must be idempotent');
  });

  it('opts.convertL15=false leaves frame unchanged', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'homogeneous-kv-before.md'), 'utf8');
    const result = autofix(before);
    assert.ok(result.includes('┌'), 'frame must be kept when convertL15 is off');
  });
});
