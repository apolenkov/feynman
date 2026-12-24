import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import {
  bootstrapExitCode,
  failNewDirectoryRead,
  priorExport,
  trackOutCreation,
} from '../helpers/bootstrap-publication.ts';

test('bootstrap publication recovery: keeps a prior export usable after destination identity inspection fails', (t) => {
  const bootstrap = bootstrapExitCode;
  const { home, out, args, keep, version } = priorExport(t, bootstrap);
  const originalVersion = version();
  const marker = path.join(out, 'feynman-bootstrap.json');
  const originalMarker = fs.readFileSync(marker);
  const failure = failNewDirectoryRead(t, out);
  assert.throws(
    () => bootstrap([...args, '--force']),
    (error) => error === failure,
  );
  assert.deepEqual(fs.readFileSync(marker), originalMarker);
  assert.equal(fs.readFileSync(keep, 'utf8'), 'prior bytes');
  assert.equal(version(), originalVersion);

  assert.equal(bootstrap(args), 0);
  assert.equal(version(), originalVersion);
  assert.deepEqual(fs.readFileSync(marker), originalMarker);
  assert.equal(bootstrap([...args, '--force']), 0);
  assert.equal(version(), originalVersion);
  assert.equal(fs.existsSync(keep), false);
  assert.deepEqual(fs.readdirSync(home), ['out']);
});

function injectPublicationFault(
  t: Parameters<typeof priorExport>[0],
  out: string,
  method: 'openSync' | 'fstatSync' | 'closeSync',
): Error {
  const fault = Object.assign(new Error(`injected ${method} failure`), { code: 'EIO' });
  const operation = fs[method];
  const isCreated = trackOutCreation(t, out);
  let fired = false;
  t.mock.method(fs, method, (...params: unknown[]): unknown => {
    if (isCreated() && !fired) {
      fired = true;
      if (method === 'closeSync') Reflect.apply(operation, fs, params);
      throw fault;
    }
    return Reflect.apply(operation, fs, params);
  });
  return fault;
}

for (const method of ['openSync', 'fstatSync', 'closeSync'] as const) {
  test(`bootstrap publication recovery: restores the prior export after a publication ${method} failure`, (t) => {
    const { home, out, args, keep, version } = priorExport(t, bootstrapExitCode);
    const originalVersion = version();
    const fault = injectPublicationFault(t, out, method);
    assert.throws(
      () => bootstrapExitCode([...args, '--force']),
      (error) => error === fault,
    );
    assert.equal(fs.readFileSync(keep, 'utf8'), 'prior bytes');
    assert.equal(version(), originalVersion);
    assert.equal(bootstrapExitCode(args), 0);
    assert.equal(bootstrapExitCode([...args, '--force']), 0);
    assert.equal(version(), originalVersion);
    if (method === 'openSync') {
      const staging = fs.readdirSync(home).find((entry) => entry.startsWith('.feynman-bootstrap-'));
      assert.ok(staging !== undefined);
      assert.deepEqual(fs.readdirSync(path.join(home, staging)), ['unidentified']);
      assert.deepEqual(fs.readdirSync(path.join(home, staging, 'unidentified')), []);
    } else assert.deepEqual(fs.readdirSync(home), ['out']);
  });
}

test('bootstrap publication recovery: preserves an empty concurrent destination when identity inspection fails', (t) => {
  const bootstrap = bootstrapExitCode;
  const { home, out, args } = priorExport(t, bootstrap);
  const displaced = path.join(home, 'displaced');
  const foreign = path.join(home, 'foreign');
  fs.mkdirSync(foreign);
  const inode = fs.lstatSync(foreign, { bigint: true }).ino;
  failNewDirectoryRead(t, out, () => {
    fs.renameSync(out, displaced);
    fs.renameSync(foreign, out);
  });
  assert.throws(() => bootstrap([...args, '--force']), AggregateError);
  assert.equal(fs.lstatSync(out, { bigint: true }).ino, inode);
  assert.deepEqual(fs.readdirSync(out), []);
  const staging = fs.readdirSync(home).find((entry) => entry.startsWith('.feynman-bootstrap-'));
  assert.ok(staging !== undefined);
  assert.equal(
    fs.readFileSync(path.join(home, staging, 'previous', 'keep'), 'utf8'),
    'prior bytes',
  );
  assert.deepEqual(fs.readdirSync(displaced), []);
});
