import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const push = { REGISTRY_PUSH_USERNAME: 'new-user', REGISTRY_PUSH_PASSWORD: 'new' };
const legacy = { DOCKER_REGISTRY_USERNAME: 'old-user', DOCKER_REGISTRY_PASSWORD: 'old' };

for (const [name, keys, expected, password = expected] of [
    ['both', { ...legacy, ...push }, 'new'],
    ['new only', push, 'new'],
    ['old only', legacy, 'old'],
    ['empty new keys', { ...legacy, REGISTRY_PUSH_USERNAME: '', REGISTRY_PUSH_PASSWORD: '' }, 'old'],
    ['new username only alongside old keys', { ...legacy, REGISTRY_PUSH_USERNAME: push.REGISTRY_PUSH_USERNAME }, 'new', 'old'],
    ['neither', {}],
    ['missing username', { REGISTRY_PUSH_PASSWORD: 'new' }],
    ['missing password', { REGISTRY_PUSH_USERNAME: 'new-user' }],
]) {
    test(`registry account for curl and Helm with ${name}`, (t) => {
        const dir = mkdtempSync(join(tmpdir(), 'registry-'));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        const helm = join(dir, 'helm');
        // invariant: stop at login with a distinct status so the test never pulls a chart.
        writeFileSync(helm, `#!/usr/bin/env bash
[[ "$*" == "registry login example.invalid --username $EXPECTED-user --password-stdin" ]] || exit 2
[[ "$(cat)" == "$EXPECTED_INPUT" ]] || exit 2
exit 42
`, { mode: 0o700 });
        const env = { PATH: process.env.PATH, REGISTRY: 'example.invalid', HELM: helm, EXPECTED: expected ?? 'absent', EXPECTED_INPUT: password ?? 'absent', ...keys };
        const netrc = spawnSync('bash', ['-euc', `
            source scripts/registry.sh
            [[ "$(cat "$REGISTRY_NETRC")" == "$(printf 'machine %s\\nlogin %s\\npassword %s' "$REGISTRY" "$EXPECTED-user" "$EXPECTED_INPUT")" ]] || exit 2
        `], { env });
        const stage = spawnSync('bash', ['scripts/stage.sh', env.REGISTRY, 'digest', dir], { env });

        assert.equal(netrc.status, expected ? 0 : 1);
        assert.equal(stage.status, expected ? 42 : 1);
    });
}
