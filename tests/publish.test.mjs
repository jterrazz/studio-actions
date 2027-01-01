import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const workflow = readFileSync('.github/workflows/publish-npm.yaml', 'utf8');
const script = readFileSync('scripts/publish-npm.sh', 'utf8');
const action = readFileSync('actions/publish-npm/action.yaml', 'utf8');

function publish(t, { directory = '.', privateRepo = false, tag = 'v1.2.3', fail = false, broken = false }) {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'publish-')));
    t.after(() => rmSync(base, { recursive: true, force: true }));
    const repo = join(base, 'repo');
    const assembled = join(repo, '.artifacts/my package');
    mkdirSync(assembled, { recursive: true });
    symlinkSync(base, join(repo, 'escape'));
    const manifest = (name, version = '1.2.3') => JSON.stringify({ name, version });
    writeFileSync(join(repo, 'package.json'), manifest('root'));
    writeFileSync(join(assembled, 'package.json'), broken ? '{"private":true}' : manifest('@example/kit'));
    writeFileSync(join(base, 'package.json'), manifest('outside'));
    const record = join(base, 'record');
    const summary = join(base, 'summary');
    writeFileSync(join(base, 'npm'), '#!/bin/sh\nprintf "%s\\n" "$PWD" "$@" > "$RECORD"\nexit "$CODE"\n', { mode: 0o755 });
    const run = spawnSync('bash', ['-c', script], {
        cwd: repo, encoding: 'utf8',
        env: {
            PATH: base + ':' + process.env.PATH, GITHUB_STEP_SUMMARY: summary, GITHUB_WORKSPACE: repo,
            RECORD: record, CODE: fail ? '1' : '0', PUBLISH_DIRECTORY: directory, PRIVATE_REPOSITORY: String(privateRepo), GITHUB_REF_NAME: tag,
        },
    });
    const read = path => existsSync(path) ? readFileSync(path, 'utf8').trim() : '';
    return { ...run, summary: read(summary), record: read(record).replace(repo, '.') };
}

test('the publish job takes a directory and visibility from the caller without shell interpolation', () => {
    assert.match(workflow, /package-directory:[^\n]*\n\s+description:.*\n\s+default: "\."/u);
    assert.ok(workflow.includes('uses: $/actions/publish-npm'));
    assert.ok(workflow.includes('package-directory: ${{ inputs.package-directory }}'));
    assert.ok(action.includes('PUBLISH_DIRECTORY: ${{ inputs.package-directory }}'));
    assert.ok(action.includes('PRIVATE_REPOSITORY: ${{ github.event.repository.private }}'));
    assert.ok(!script.includes('${{'));
});

test('public callers publish the root with provenance by default', t => {
    const run = publish(t, {});
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.record, '.\npublish\n--access\npublic\n--provenance');
    assert.match(run.summary, /root@1\.2\.3/u);
});

test('an assembled package in a private repository reads the name and version it actually publishes', t => {
    const run = publish(t, { directory: '.artifacts/my package', privateRepo: true });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.record, './.artifacts/my package\npublish\n--access\npublic\n--provenance=false');
    assert.match(run.summary, /@example\/kit@1\.2\.3/u);
});

test('a missing or escaped directory, a bad manifest or a mismatched release never invokes npm', t => {
    for (const options of [{ directory: 'missing' }, { directory: '..' }, { directory: 'escape' }, { directory: '.artifacts/my package', broken: true }, { directory: '.artifacts/my package', tag: 'v1.0.0' }]) {
        const run = publish(t, options);
        assert.notEqual(run.status, 0);
        assert.equal(run.record, '');
        assert.equal(run.summary, '');
    }
});

test('a registry failure leaves no success summary', t => {
    const run = publish(t, { fail: true });
    assert.notEqual(run.status, 0);
    assert.equal(run.summary, '');
});
