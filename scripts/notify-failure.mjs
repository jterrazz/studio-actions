import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// hazard: workflow_run is privileged. Never check out the failed revision or render arbitrary text from it.
export async function notify(event, env, send = fetch) {
    const repository = env.GITHUB_REPOSITORY;
    const test = env.GITHUB_EVENT_NAME === 'workflow_dispatch';
    const run = event.workflow_run;
    if (env.GITHUB_REF !== 'refs/heads/main') return false;
    if (test) {
        if (repository !== 'jterrazz/studio-actions' || env.GITHUB_RUN_ATTEMPT !== '1' ||
            event.inputs?.test !== 'true') return false;
    } else if (env.GITHUB_EVENT_NAME !== 'workflow_run' || run?.conclusion !== 'failure' ||
        run.head_branch !== 'main' || run.head_repository?.full_name !== repository ||
        !['push', 'schedule', 'workflow_dispatch', 'workflow_run'].includes(run.event)) return false;

    const id = test ? Number(env.GITHUB_RUN_ID) : run.id;
    const url = env.ALERTS_WARNING_WEBHOOK_URL;
    if (!Number.isSafeInteger(id) || id <= 0 || !/^https:\/\/hooks\.slack\.com\/services\//.test(url)) {
        throw new Error('Missing warning webhook or run ID');
    }
    const link = `https://github.com/${repository}/actions/runs/${id}`;
    const text = test
        ? `[TEST] Controlled CI failure on ${repository} main. No action needed. <${link}|Open the test run>`
        : `CI failed on ${repository} main. <${link}|Open the failed run> and inspect the first failing step.`;
    const response = await send(url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
    });
    if (response.status !== 200 || (await response.text()).trim() !== 'ok') throw new Error('Warning delivery failed');
    return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
        if (!await notify(event, process.env)) throw new Error('Unexpected trigger');
        console.log('Slack accepted the warning (HTTP 200, ok)');
    } catch {
        console.error('::error::Check the trigger, warning webhook and Slack availability');
        process.exitCode = 1;
    }
}
