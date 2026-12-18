import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('an environment requests only the deploy tag on main and on releases', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'credential-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const action = readFileSync('actions/connect-infra/action.yaml', 'utf8');
    const script = action.split('IN_ENVIRONMENT:')[1].split('run: |')[1].split('- name: Connect Tailscale')[0];
    for (const REF of ['refs/heads/main', 'refs/tags/v1']) {
        for (const IN_ENVIRONMENT of ['true', 'false']) {
            const GITHUB_OUTPUT = join(dir, REF.split('/').pop() + IN_ENVIRONMENT);
            const result = spawnSync('bash', ['-c', script], {
                encoding: 'utf8',
                env: {
                    REF, IN_ENVIRONMENT, GITHUB_OUTPUT,
                    MAIN_ID: 'main', MAIN_AUDIENCE: 'main', RELEASE_ID: 'release', RELEASE_AUDIENCE: 'release',
                    ENVIRONMENT_ID: 'deploy', ENVIRONMENT_AUDIENCE: 'deploy',
                },
            });
            assert.equal(result.status, 0, result.stderr);
            assert.deepEqual(readFileSync(GITHUB_OUTPUT, 'utf8').match(/^tags=.*$/gm), [IN_ENVIRONMENT === 'true' ? 'tags=tag:ci-deploy' : 'tags=tag:ci']);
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
    assert.equal(run(route('websecure', '/api/wrong')).status, 1);
    assert.deepEqual(readFileSync(join(dir, 'calls'), 'utf8').match(/https:\/\/\S+/g), ['https://tunnel.example/public']);
});
