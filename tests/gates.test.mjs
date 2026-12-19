import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('gate receipts distinguish failure, cached success, explicit skip and broken output', t => {
    const dir = mkdtempSync(join(tmpdir(), 'gates-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const run = (...args) => spawnSync('bash', ['scripts/gate.sh', ...args], {
        env: { ...process.env, PATH: dir + ':' + process.env.PATH, STUDIO_CHECK_DIR: dir },
    }).status;
    assert.equal(run('Test', 'bash', '-c', 'echo fixture-detail; exit 9'), 9);
    assert.equal(run('Lint', 'echo', 'nothing ran'), 0);
    assert.equal(run('--off', 'Install', 'no lockfile'), 0);
    writeFileSync(join(dir, 'tee'), '#!/bin/sh\ncat >/dev/null\nexit 8\n', {mode:0o700});
    assert.notEqual(run('Build', 'echo', 'ok'), 0);
    const lines = readFileSync(join(dir, 'gates.jsonl'), 'utf8');
    assert.doesNotMatch(lines, /fixture-detail/);
    const rows = lines.trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(rows.map(row => row.outcome), ['failure','success','off','failure']);
    assert.equal(rows[1].cached, true);
    assert.equal(rows[2].note, 'no lockfile');
});
