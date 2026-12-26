import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

const action = readFileSync('actions/check/action.yaml', 'utf8');
const script = action.split('- name: Prepare\n')[1].split('    - name:')[0].split('run: |\n')[1];

function prepare(t, files, browsers = false) {
    const cwd = mkdtempSync(join(tmpdir(), 'prepare-'));
    t.after(() => rmSync(cwd, { force: true, recursive: true }));
    for (const [file, text] of Object.entries(files)) {
        const path = join(cwd, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, text);
    }
    const output = join(cwd, 'output');
    const run = spawnSync('bash', ['-c', script], {
        cwd, encoding: 'utf8',
        env: {
            ...process.env, RUNNER_TEMP: cwd, GITHUB_ENV: join(cwd, 'env'), GITHUB_OUTPUT: output,
            WORKING_DIRECTORY: '.', DOCKERFILE: '', MANIFEST: '', BROWSERS: String(browsers),
        },
    });
    if (run.status !== 0) return run;
    return { ...run, output: readFileSync(output, 'utf8') };
}

test('the lock hash includes unusual paths in order and excludes installed dependencies', t => {
    const files = {
        'z/my app/package-lock.json': 'second',
        "a/new\nline's/Cargo.lock": 'first',
        'a/node_modules/dep/go.sum': 'ignored',
        'node_modules/bun.lock': 'ignored',
    };
    for (const [input, text] of [[files, 'firstsecond'], [{}, '']]) {
        const run = prepare(t, input);
        assert.equal(run.status, 0, run.stderr);
        const digest = createHash('sha256').update(text).digest('hex').slice(0, 16);
        assert.ok(run.output.split('\n').includes('lock-hash=' + digest));
    }
});

test('a Bun resolution takes precedence over a later pnpm match', t => {
    const run = prepare(t, {
        'package.json': '{}', 'bun.lock': '["playwright@1.2.3","playwright@1.2.4"]',
        'pnpm-lock.yaml': '  playwright@1.2.5:\n',
    }, true);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.output, /^playwright=1\.2\.3$/m);
});

test('a Bun lock with no Playwright lets pnpm supply the first matching version', t => {
    const run = prepare(t, {
        'package.json': '{}', 'bun.lock': '{}',
        'pnpm-lock.yaml': '  playwright@1.2.3:\n  playwright@1.2.4:\n',
    }, true);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.output, /^playwright=1\.2\.3$/m);
});

test('each missing browser version reaches the diagnostic', t => {
    for (const name of ['bun.lock', 'pnpm-lock.yaml']) {
        const run = prepare(t, { 'package.json': '{}', [name]: '{}' }, true);
        assert.equal(run.status, 1);
        assert.match(run.stdout, /^::error::browsers: true but no lockfile .* names a playwright version$/m);
    }
});
