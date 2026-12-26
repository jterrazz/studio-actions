import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const action = readFileSync('actions/check/action.yaml', 'utf8');
const install = action.split('    - name: Install Playwright browsers')[1].split('    - name: Build')[0].split('run: |\n')[1];

test('the browser always installs and only a confirmed dependency check skips apt', t => {
    const dir = mkdtempSync(join(tmpdir(), 'browser-deps-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const stub = (name, body) => writeFileSync(join(dir, name), '#!/bin/sh\n' + body, { mode: 0o700 });
    stub('timeout', 'shift 3; exec "$@"');
    stub('npx', `echo "$*" >> calls
case "$*" in
    "playwright install chromium"|"playwright install --only-shell chromium") exit "$BROWSER_STATUS" ;;
    "playwright install-deps chromium --dry-run") echo "$PROBE"; exit "$PROBE_STATUS" ;;
    *) exit 99 ;;
esac`);
    stub('sudo', `case "$*" in
    "env "*" install-deps chromium") echo apt >> calls; exit "$INSTALL_STATUS" ;;
    "dpkg --configure -a") echo repair >> calls ;;
    *) exit 90 ;;
esac`);
    const ok = 'All system dependencies are installed.';
    const run = (probe, status, installStatus = 0, browserStatus = 0, runner = 'self-hosted') => {
        writeFileSync(join(dir, 'calls'), '');
        const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', install], {
            cwd: dir,
            env: {
                PATH: dir + ':' + process.env.PATH,
                RUNNER_KIND: runner,
                BROWSER_STATUS: String(browserStatus),
                INSTALL_STATUS: String(installStatus),
                PROBE: probe,
                PROBE_STATUS: String(status),
            },
        });
        const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n');
        assert.match(calls.shift(), /^playwright install (?:--only-shell )?chromium$/);
        if (browserStatus === 0 && runner === 'self-hosted') {
            assert.equal(calls.shift(), 'playwright install-deps chromium --dry-run');
        }
        return [result.status, calls];
    };

    assert.deepEqual(run(ok, 0, 0, 0, 'github-hosted'), [0, ['apt']]);
    assert.deepEqual(run(ok, 0), [0, []]);
    assert.deepEqual(run('Missing system dependencies', 1), [0, ['apt']]);
    assert.deepEqual(run('apt-get install -s', 0), [0, ['apt']]);
    assert.deepEqual(run(ok, 124), [0, ['apt']]);
    assert.deepEqual(run(ok, 0, 0, 23), [23, []]);
    assert.deepEqual(run('', 1, 1), [1, ['apt', 'repair', 'apt', 'repair', 'apt', 'repair']]);
});
