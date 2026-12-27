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
            mkdir() { step mkdir && command mkdir "$@"; }
            tar() {
                step tar || return 1
                command mkdir -p "$(dirname "$4/$5")" && touch "$4/$5" && chmod +x "$4/$5"
            }
            source scripts/helm.sh || exit 7
        `], { encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: dir, HELM: '', FAIL: fail } });
        assert.equal(status, fail === 'none' ? 0 : 7, fail + stderr);
        const expected = fail === 'none' ? steps : steps.slice(0, steps.indexOf(fail) + 1);
        assert.deepEqual(stdout.trim().split('\n'), expected);
    }
});

test('a failed extraction cannot supply the next attempt in the same runner directory', t => {
    const dir = mkdtempSync(join(tmpdir(), 'helm retry-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const { status, stdout, stderr } = spawnSync('bash', ['-c', `
        set -uo pipefail
        curl() { echo download; }
        sha256sum() { cat >/dev/null; }
        tar() {
            local binary="$4/$5"
            mkdir -p "$(dirname "$binary")" || return 1
            echo "$PAYLOAD" > "$binary" || return 1
            chmod +x "$binary" || return 1
            [[ "$PAYLOAD" == complete ]]
        }
        PAYLOAD=partial
        if source scripts/helm.sh; then exit 6; fi
        PAYLOAD=complete
        source scripts/helm.sh || exit 7
        cat "$HELM" || exit 8
        unset HELM
        source scripts/helm.sh || exit 9
        cat "$HELM" || exit 10
        HELM="$(command -v bash)"
        source scripts/helm.sh || exit 11
        [[ "$HELM" == "$(command -v bash)" ]]
    `], { encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: dir, HELM: '' } });
    assert.equal(status, 0, stderr);
    assert.deepEqual(stdout.trim().split('\n'), ['download', 'download', 'complete', 'complete']);
});
