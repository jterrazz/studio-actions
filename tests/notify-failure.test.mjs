import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { notify } from '../scripts/notify-failure.mjs';

const env = {
    GITHUB_EVENT_NAME: 'workflow_run', GITHUB_REF: 'refs/heads/main',
    GITHUB_REPOSITORY: 'a/b', ALERTS_WARNING_WEBHOOK_URL: 'https://hooks.slack.com/services/fixture',
};
const run = { name: 'Deploy', event: 'push', head_branch: 'main', conclusion: 'failure', id: 42, head_repository: { full_name: 'a/b' } };

test('only failed main runs on the same repository reach Slack', async () => {
    const messages = [];
    const send = async (url, options) => {
        assert.equal(url, env.ALERTS_WARNING_WEBHOOK_URL);
        assert.equal(options.method, 'POST');
        assert.equal(options.redirect, 'error');
        messages.push(JSON.parse(options.body));
        return new Response('ok');
    };
    for (const other of [{ event: 'pull_request' }, { event: 'pull_request_target' }, { conclusion: 'success' },
        { conclusion: 'cancelled' }, { head_branch: 'test' }, { head_repository: { full_name: 'fork/b' } }]) {
        assert.equal(await notify({ workflow_run: { ...run, ...other } }, env, send), false);
    }
    assert.equal(await notify({ workflow_run: run }, env, send), true);
    assert.deepEqual(messages, [{ text: 'CI · b · Deploy failed on main. <https://github.com/a/b/actions/runs/42|Open the failed run>' }]);
});

test('a workflow name cannot mention the channel or replace the run link', async () => {
    for (const name of [undefined, '', '<!channel>', 'Test\n<https://example.org|run>']) {
        const messages = [];
        await notify({ workflow_run: { ...run, name } }, env, async (_, options) => {
            messages.push(JSON.parse(options.body).text);
            return new Response('ok');
        });
        assert.deepEqual(messages, [
            'CI · b · Workflow failed on main. <https://github.com/a/b/actions/runs/42|Open the failed run>',
        ]);
    }
});

test('accept only the expected Slack origin and HTTP 200 with ok', async () => {
    const event = { workflow_run: run };
    for (const url of ['', 'https://hooks.slack.com.example/services/test']) {
        await assert.rejects(notify(event, { ...env, ALERTS_WARNING_WEBHOOK_URL: url }, assert.fail), /Missing/);
    }
    for (const [status, body] of [[503, 'ok'], [201, 'ok'], [200, 'no']]) {
        await assert.rejects(notify(event, env, async () => new Response(body, { status })), /delivery failed/);
    }
});

test('only the first explicit dispatch from studio-actions main can send a marked test', async () => {
    const dispatch = {
        ...env, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_RUN_ATTEMPT: '1',
        GITHUB_REPOSITORY: 'jterrazz/studio-actions', GITHUB_RUN_ID: '17',
    };
    const event = { inputs: { test: 'true' } };
    assert.equal(await notify({}, dispatch, assert.fail), false);
    for (const change of [{ GITHUB_RUN_ATTEMPT: '2' }, { GITHUB_REF: 'refs/heads/test' }, { GITHUB_REPOSITORY: 'a/b' }]) {
        assert.equal(await notify(event, { ...dispatch, ...change }, assert.fail), false);
    }
    const messages = [];
    await notify(event, dispatch, async (_, options) => {
        messages.push(JSON.parse(options.body).text);
        return new Response('ok');
    });
    assert.deepEqual(messages, ['CI · studio-actions · Warn [TEST] Controlled failure. No action needed. <https://github.com/jterrazz/studio-actions/actions/runs/17|Open the test run>']);
});

test('each OIDC step exports only the key its job consumes', () => {
    for (const [action, keys] of [
        ['notify-failure', ['ALERTS_WARNING_WEBHOOK_URL']],
        ['connect-infra', ['REGISTRY_PUSH_USERNAME', 'REGISTRY_PUSH_PASSWORD']],
    ]) {
        const source = readFileSync(`actions/${action}/action.yaml`, 'utf8');
        const steps = source.split('uses: Infisical/secrets-action@').slice(1);
        assert.deepEqual(steps.map(step => step.match(/secret-name: (\w+)/)?.[1]), keys);
        for (const step of steps) assert.match(step, /method: oidc/);
    }
});

test('a failed job reports its own main run without reading the event payload', async () => {
    const current = {
        ...env, FAILED_RUN: 'true', GITHUB_EVENT_NAME: 'push',
        GITHUB_WORKFLOW: 'Main', GITHUB_RUN_ID: '99',
    };
    for (const change of [
        { GITHUB_REF: 'refs/heads/topic' },
        { GITHUB_EVENT_NAME: 'pull_request' },
        { GITHUB_EVENT_NAME: 'workflow_run' },
        { FAILED_RUN: 'false' },
        { FAILED_RUN: '' },
    ]) {
        assert.equal(await notify({}, { ...current, ...change }, assert.fail), false);
    }
    const messages = [];
    for (const trigger of ['push', 'schedule', 'workflow_dispatch']) {
        const sent = await notify({ workflow_run: run }, { ...current, GITHUB_EVENT_NAME: trigger }, async (_, options) => {
            messages.push(JSON.parse(options.body).text);
            return new Response('ok');
        });
        assert.equal(sent, true);
    }
    assert.deepEqual(messages,
        Array(3).fill('CI · b · Main failed on main. <https://github.com/a/b/actions/runs/99|Open the failed run>'));
});
