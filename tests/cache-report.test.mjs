import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

function receipt(t, gate, output, status = 0) {
    const dir = mkdtempSync(join(tmpdir(), 'cached-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const result = spawnSync('bash', [
        'scripts/gate.sh', gate, 'bash', '-c', 'echo "$1"; exit "$2"', '_', output, String(status),
    ], { env: { ...process.env, STUDIO_CHECK_DIR: dir } });
    assert.equal(result.status, status);
    assert.equal(readFileSync(join(dir, gate + '.log'), 'utf8'), output + '\n');
    return JSON.parse(readFileSync(join(dir, 'gates.jsonl'), 'utf8'));
}

test('cache receipts recognize a proof for the gate that just succeeded', t => {
    for (const [gate, stage] of [['Test', 'test'], ['Lint', 'check'], ['Mutation', 'mutation']]) {
        const output = 'npx typescript ' + stage + '\n▸ typescript ' + stage + ', proven green\npass  ✓ cached';
        assert.equal(receipt(t, gate, output).cached, true);
    }
    const local = '\x1b[46m\x1b[1;30m TYPESCRIPT \x1b[0m \x1b[0;32m✓ Proven green: this tree passed `typescript check` at 2026-12-01 on a laptop (file); nothing ran, and --cold runs it again\x1b[0m';
    assert.equal(receipt(t, 'Lint', local).cached, true);
    assert.equal(receipt(t, 'Test', local).cached, false);
});

test('a fixture, another stage and a failed gate cannot claim a hit', t => {
    const hit = '▸ typescript test, proven green';
    for (const line of ['assertion passed, test fixture contains "nothing ran"', 'message: ' + hit,
        'example\nnothing ran\ntests passed', '▸ typescript check, proven green']) {
        assert.equal(receipt(t, 'Test', line).cached, false);
    }
    assert.equal(receipt(t, 'Build', hit).cached, false);
    assert.equal(receipt(t, 'Test', hit, 3).cached, false);
});
