import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const action = readFileSync('actions/cache-artifacts/action.yaml', 'utf8');

test('only restore walks the lockfiles and every lookup uses that digest', () => {
    const walk = "hashFiles('**/package-lock.json', '**/bun.lock', '**/pnpm-lock.yaml', '**/go.sum', '**/Cargo.lock')";
    assert.equal(action.split(walk).length - 1, 1);
    assert.ok(action.includes("inputs.phase == 'restore' && " + walk));
    const prefix = 'artifacts-${{ runner.os }}-${{ runner.arch }}-${{ steps.phase.outputs.lock-hash }}-';
    const branch = prefix + '${{ github.ref_name }}';
    assert.deepEqual(action.split('\n').map(line => line.trim()).filter(line => line.includes('artifacts-')), [
        'key: ' + branch, branch + '-', prefix,
    ]);
    assert.ok(action.includes('key: ${{ inputs.key }}-${{ github.run_id }}'));
});

test('the phase step carries the restore digest and leaves save independent of it', t => {
    const dir = mkdtempSync(join(tmpdir(), 'cache-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const script = action.split('run: |\n')[1].split('\n    - name:')[0];
    const output = join(dir, 'output');
    const run = (phase, key) => spawnSync('bash', ['-e', '-c', script], {
        env: { ...process.env, GITHUB_OUTPUT: output, PHASE: phase, KEY: key, LOCK_HASH: 'abc' },
    }).status;
    assert.equal(run('restore', ''), 0);
    assert.equal(run('save', 'primary-key'), 0);
    assert.equal(run('save', ''), 0);
    assert.equal(run('unexpected', ''), 1);
    assert.equal(readFileSync(output, 'utf8'), 'lock-hash=abc\nskip=true\n');
});
