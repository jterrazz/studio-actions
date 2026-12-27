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

test('Check builds once and still runs each dependent make target and its own prerequisites', t => {
    const dir = mkdtempSync(join(tmpdir(), 'gates-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'Makefile'), [
        '.PHONY: build lint test mutation prepare',
        'build prepare:',
        '\t@echo $@ >> calls',
        'mutation: build prepare',
        'lint test: build prepare',
        'lint test mutation:',
        '\t@echo $@ >> calls',
        '',
    ].join('\n'));
    const action = readFileSync('actions/check/action.yaml', 'utf8');
    const gates = [...action.matchAll(/run: exec (".*?\/scripts\/(?:gate|mutation)\.sh".*)$/gm)]
        .map(([, command]) => command)
        .filter(command => / (Build|Lint|Test) make |\/mutation\.sh"/.test(command));
    for (const command of gates) {
        const run = spawnSync('bash', ['-c', command], {
            cwd: dir,
            encoding: 'utf8',
            env: {
                ...process.env, GITHUB_ACTION_PATH: join(process.cwd(), 'actions/check'),
                BASE: '', BEFORE: '', MUTATION: 'true', STUDIO_CHECK_DIR: dir,
            },
        });
        assert.equal(run.status, 0, run.stderr);
    }
    assert.equal(readFileSync(join(dir, 'calls'), 'utf8'),
        'build\nprepare\nlint\nprepare\ntest\nprepare\nmutation\n');
    const gatesRun = readFileSync(join(dir, 'gates.jsonl'), 'utf8').trim().split('\n');
    assert.deepEqual(gatesRun.map(row => JSON.parse(row).name), ['Build', 'Lint', 'Test', 'Mutation']);
});

test('Pipeline checks requires both dry jobs on branches and neither on tags', () => {
    const source = readFileSync('.github/workflows/self-test.yaml', 'utf8');
    const required = source.split('\n  required:')[1];
    const filter = required.match(/jq -e '([^']+)' <<< "\$RESULTS"/)[1];
    const jobs = required.match(/needs: \[([^\]]+)\]/)[1].split(', ');
    const results = Object.fromEntries(jobs.map(job => [job, { result: 'success' }]));
    results.scripts.outputs = { scan: 'true' };
    results['check-failing'].outputs = { outcome: 'failure' };
    const accepted = ref => spawnSync('jq', ['-e', filter], {
        env: { ...process.env, GITHUB_REF: ref },
        input: JSON.stringify(results),
    }).status;
    const branch = 'refs/heads/main';
    const tag = 'refs/tags/v1.2.3';
    assert.equal(accepted(branch), 0);
    assert.equal(accepted(tag), 1);
    results.deploy.result = 'skipped';
    assert.equal(accepted(tag), 1);
    results['deploy-assert'].result = 'skipped';
    assert.equal(accepted(branch), 1);
    assert.equal(accepted(tag), 0);
    results.scan.result = 'skipped';
    assert.equal(accepted(tag), 1);
    results.scripts.outputs.scan = 'false';
    assert.equal(accepted(tag), 0);
    results.workflow.result = 'failure';
    assert.equal(accepted(tag), 1);
});
