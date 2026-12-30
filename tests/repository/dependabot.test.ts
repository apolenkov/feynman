// Dependabot schedule and pull-request limit contract for .github/dependabot.yml.
// Mirrors openspec/specs/dependabot-updates/spec.md: the shared PR limit sits on the
// multi-ecosystem group, never on a member entry of that group.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readRepoText } from '../helpers/test-utils.ts';

const CONFIG_PATH = '.github/dependabot.yml';
const SHARED_GROUP = 'all-dependencies';
const MAX_OPEN_PULL_REQUESTS = 1;
const SCHEDULE_PATTERN =
  /^ {4}schedule:\n {6}interval: cron\n {6}cronjob: '0 9 1,15 \* \*'\n {6}timezone: UTC$/m;

function configText(): string {
  return readRepoText(CONFIG_PATH);
}

/** The `multi-ecosystem-groups:` mapping, up to the `updates:` section. */
function groupsSection(text: string): string {
  const start = text.indexOf('\nmulti-ecosystem-groups:\n');
  const end = text.indexOf('\nupdates:\n');
  assert.notEqual(start, -1, `${CONFIG_PATH} must declare multi-ecosystem-groups`);
  assert.ok(end > start, `${CONFIG_PATH} must declare an updates section after the groups`);
  return text.slice(start, end);
}

/** The members of `updates:`, one string per package-ecosystem entry. */
function updateEntries(text: string): readonly string[] {
  const updates = text.slice(text.indexOf('\nupdates:\n') + '\nupdates:\n'.length);
  return updates.split(/\n {2}- /).filter((entry) => entry.trim() !== '');
}

function limitValues(text: string): readonly number[] {
  return [...text.matchAll(/^ *open-pull-requests-limit: (\d+)$/gm)].map((match) =>
    Number(match[1]),
  );
}

test('dependabot config: declares version 2 and the twice-monthly UTC schedule', () => {
  const text = configText();
  assert.match(text, /^version: 2$/m);
  assert.match(groupsSection(text), SCHEDULE_PATTERN);
});

test('dependabot config: every member joins the shared group on the same schedule', () => {
  const entries = updateEntries(configText());
  assert.equal(
    entries.length,
    3,
    'npm root, npm /tools/codex and github-actions members are expected',
  );
  for (const entry of entries) {
    assert.match(entry, new RegExp(`multi-ecosystem-group: ${SHARED_GROUP}`));
    assert.match(entry, SCHEDULE_PATTERN);
    assert.match(entry, /cooldown:\n {6}default-days: 7(?:\n|$)/);
    assert.match(
      entry,
      /groups:\n {6}security-updates:\n {8}applies-to: security-updates\n {8}patterns:\n {10}- '\*'/,
    );
  }
});

test('dependabot config: keeps the bounded PR limit on the group, not on a member', () => {
  const text = configText();
  for (const entry of updateEntries(text)) {
    assert.doesNotMatch(
      entry,
      /open-pull-requests-limit/,
      'members share the group limit; a member-level limit overrides it',
    );
  }
  const groupLimits = limitValues(groupsSection(text));
  assert.deepEqual(groupLimits, [MAX_OPEN_PULL_REQUESTS]);
  for (const value of limitValues(text)) {
    assert.ok(
      value <= MAX_OPEN_PULL_REQUESTS,
      `open-pull-requests-limit ${String(value)} exceeds the allowed maximum`,
    );
  }
});
