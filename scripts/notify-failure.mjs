import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// hazard: workflow_run is privileged. Never check out the failed revision or render arbitrary text from it.
export async function notify(run, repository, url, send = fetch) {
    if (run?.conclusion !== 'failure' || run.head_branch !== 'main' ||
        run.head_repository?.full_name !== repository ||
        !['push', 'schedule', 'workflow_dispatch', 'workflow_run'].includes(run.event)) return false;
    if (!Number.isSafeInteger(run.id) || !/^https:\/\/hooks\.slack\.com\/services\//.test(url)) {
        throw new Error('Missing warning webhook or run ID');
    }
    const link = `https://github.com/${repository}/actions/runs/${run.id}`;
    const response = await send(url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({text: `CI failed on ${repository} main. <${link}|Open the failed run> and inspect the first failing step.`}),
    });
    if (!response.ok || (await response.text()).trim() !== 'ok') throw new Error('Warning delivery failed');
    return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
    try {
        await notify(event.workflow_run, process.env.GITHUB_REPOSITORY, process.env.ALERTS_WARNING_WEBHOOK_URL);
    } catch {
        console.error('::error::Check the warning webhook and Slack availability');
        process.exitCode = 1;
    }
}
