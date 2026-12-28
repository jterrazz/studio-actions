import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('environment jobs require the dedicated deploy credential on main and releases', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'credential-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const action = readFileSync('actions/connect-infra/action.yaml', 'utf8');
    const workflow = readFileSync('.github/workflows/deploy.yaml', 'utf8');
    const client = 'TV53vwCkzz11CNTRL-kVTbbi1Yob11CNTRL';
    assert.equal(action.split('tailscale-environment-client-id:')[1].match(/default: "([^"]+)"/)[1], client);
    assert.equal(action.split('tailscale-environment-audience:')[1].match(/default: "([^"]+)"/)[1], 'api.tailscale.com/' + client);
    for (const source of [workflow, action]) {
        assert.equal(source.split('tailscale-environment-tag:')[1].match(/default: "([^"]+)"/)[1], 'tag:ci-deploy');
    }
    assert.ok(workflow.includes('tailscale-environment-tag: ${{ inputs.tailscale-environment-tag }}'));
    assert.ok(action.includes('ENVIRONMENT_TAG: ${{ inputs.tailscale-environment-tag }}'));
    const script = action.split('IN_ENVIRONMENT:')[1].split('run: |')[1].split('- name: Connect Tailscale')[0];
    for (const REF of ['refs/heads/main', 'refs/tags/v1']) {
        for (const [IN_ENVIRONMENT, ENVIRONMENT_TAG, expected] of [
            ['true', 'tag:ci', null],
            ['true', 'tag:ci-deploy', 'tag:ci-deploy'],
            ['false', 'tag:ci-deploy', 'tag:ci'],
            ['true', 'tag:ci,tag:ci-deploy', null],
            ['false', 'tag:ci,tag:ci-deploy', 'tag:ci'],
            ['true', 'tag:ci,tag:other', null],
            ['true', 'tag:ci\nextra=value', null],
        ]) {
            const GITHUB_OUTPUT = join(dir, REF.split('/').pop() + IN_ENVIRONMENT + ENVIRONMENT_TAG);
            const result = spawnSync('bash', ['-c', script], {
                encoding: 'utf8',
                env: {
                    REF, IN_ENVIRONMENT, ENVIRONMENT_TAG, GITHUB_OUTPUT,
                    MAIN_ID: 'main', MAIN_AUDIENCE: 'main', RELEASE_ID: 'release', RELEASE_AUDIENCE: 'release',
                    ENVIRONMENT_ID: 'deploy', ENVIRONMENT_AUDIENCE: 'deploy',
                },
            });
            assert.equal(result.status, expected === null ? 1 : 0, result.stderr);
            const output = readFileSync(GITHUB_OUTPUT, 'utf8');
            assert.deepEqual(output.match(/^tags=.*$/gm), expected === null ? null : ['tags=' + expected]);
            const credential = IN_ENVIRONMENT === 'true' ? 'deploy' : REF.startsWith('refs/tags/') ? 'release' : 'main';
            assert.ok(output.includes('client-id=' + credential + '\n'));
            assert.ok(output.includes('audience=' + credential + '\n'));
        }
    }
});

test('only tunnel routes use curl and private routes require matching Kubernetes readiness', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'verify-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const command = (name, body) => writeFileSync(join(dir, name), '#!/bin/sh\n' + body, { mode: 0o700 });
    command('kubectl', 'case "$*" in *ingressroutes*) echo "$ROUTES";; *json*) echo "$SNAPSHOT";; *name*) echo deployment/app;; esac');
    command('curl', 'echo "$*" >> "$CALLS"; echo "200 "');
    command('sleep', 'exit 1');
    const deployment = {
        metadata: { name: 'app', generation: 1 },
        spec: { replicas: 1, template: { spec: { containers: [{ image: 'registry/app@digest', readinessProbe: { httpGet: { path: '/ready' } } }] } } },
        status: { observedGeneration: 1, updatedReplicas: 1, readyReplicas: 1, availableReplicas: 1, replicas: 1 },
    };
    const route = (entry, path) => ({
        metadata: { annotations: { 'studio.jterrazz.com/smoke-path': path } },
        spec: { entryPoints: [entry], routes: [{ match: 'Host(`' + entry + '.example`) && PathPrefix(`/api`)', services: [{ name: 'app' }] }] },
    });
    const run = (...items) => spawnSync('bash', ['scripts/verify.sh'], {
        encoding: 'utf8',
        env: {
            PATH: dir + ':' + process.env.PATH, NAMESPACE: 'demo', ENVIRONMENT: 'prod', REPORT: join(dir, 'report'),
            REGISTRY: 'registry', IMAGE: 'app', DIGEST: 'digest', CALLS: join(dir, 'calls'),
            ROUTES: JSON.stringify({ items }), SNAPSHOT: JSON.stringify({ items: [deployment] }),
        },
    });
    const success = run(route('websecure', '/api/ready'), route('tunnel', '/public'));
    assert.equal(success.status, 0, success.stderr);
    assert.match(success.stdout, /Kubernetes readiness confirmed/);
    const report = JSON.parse(readFileSync(join(dir, 'report'), 'utf8'));
    assert.equal(report.ready, '1/1');
    assert.equal(report.digest, 'digest');
    assert.deepEqual(report.probes, [{
        url: 'https://tunnel.example/public', path: '/public', method: 'GET', expect: [200], status: 200, ok: true,
    }]);
    assert.equal(run(route('websecure', '/api/wrong')).status, 1);
    assert.deepEqual(readFileSync(join(dir, 'calls'), 'utf8').match(/https:\/\/\S+/g), ['https://tunnel.example/public']);
});
