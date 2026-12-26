import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('browser jobs cache the shell separately and still install the Chromium system libraries', t => {
    const dir = mkdtempSync(join(tmpdir(), 'browsers-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const program of ['npx', 'sudo']) {
        writeFileSync(join(dir, program), '#!/bin/sh\necho "$@"\n', { mode: 0o700 });
    }
    const action = readFileSync('actions/check/action.yaml', 'utf8');
    const setup = action.split('- name: Install Playwright browsers')[1].split('    - name:')[0];
    const run = spawnSync('/bin/bash', ['-e', '-c', setup.split('run: |\n')[1]], {
        cwd: dir, encoding: 'utf8', env: { PATH: dir },
    });
    assert.equal(run.status, 0, run.stderr);
    const [download, libraries] = run.stdout.trim().split('\n');
    assert.equal(download, 'playwright install --only-shell chromium');
    assert.match(libraries, / npx playwright install-deps chromium$/);
    assert.ok(action.includes('key: playwright-shell-${{ runner.os }}-${{ runner.arch }}-${{ steps.prepare.outputs.playwright }}'));
    assert.ok(setup.includes("if: inputs.browsers == 'true'"));
});
