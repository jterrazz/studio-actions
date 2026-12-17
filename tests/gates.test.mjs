import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('a failed gate closes its group and reports only a location and a trusted command', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gates-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const summary = join(dir, 'summary');
    const result = spawnSync('bash', ['scripts/gate.sh', 'Test', 'bash', '-c', 'echo Makefile:8:1: fixture-detail; exit 9'], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summary, STUDIO_CHECK_DIR: dir },
    });
    assert.equal(result.status, 9);
    assert.match(result.stdout, /::group::Test[\s\S]*::endgroup::\n::error file=Makefile,line=8::/);
    const report = readFileSync(summary, 'utf8');
    assert.match(report, /failed.*make test/);
    assert.doesNotMatch(report, /fixture-detail/);
    assert.equal(JSON.parse(readFileSync(join(dir, 'gates.jsonl'))).outcome, 'failure');
});
