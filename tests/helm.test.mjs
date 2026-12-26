import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('Manifest stops at the failed Helm installation step even when source is conditional', t => {
    const dir = mkdtempSync(join(tmpdir(), 'helm-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const steps = ['curl', 'sha256sum', 'mkdir', 'tar'];
    for (const fail of [...steps, 'none']) {
        const { status, stdout, stderr } = spawnSync('bash', ['-c', `
            set -uo pipefail
            step() { echo "$1"; [[ "$FAIL" != "$1" ]]; }
            curl() { step curl; }
            sha256sum() { cat >/dev/null; step sha256sum; }
            mkdir() { step mkdir; }
            tar() { step tar; }
            source scripts/helm.sh || exit 7
        `], { encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: dir, HELM: '', FAIL: fail } });
        assert.equal(status, fail === 'none' ? 0 : 7, fail + stderr);
        const expected = fail === 'none' ? steps : steps.slice(0, steps.indexOf(fail) + 1);
        assert.deepEqual(stdout.trim().split('\n'), expected);
    }
});
