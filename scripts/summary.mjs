#!/usr/bin/env node
// invariant: jobs exchange receipts. Only fixed labels and counts go into summaries.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function checkReport(lines, expected) {
    const gates = lines.filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
    const recorded = new Set(gates.map((gate) => gate.name));
    const missing = expected.filter((name) => !recorded.has(name)).map((name) => ({ name, outcome: 'not run' }));
    const order = (gate) => {
        const index = expected.indexOf(gate.name);
        return index === -1 ? expected.length : index;
    };
    return { expected, gates: [...gates, ...missing].sort((a, b) => order(a) - order(b)) };
}

const required = ['Install', 'Build', 'Lint', 'Test', 'Mutation'];
const disabled = {
    Install: ['no lockfile'],
    Mutation: ['off on this run', 'no mutation target', 'only Markdown and docs/ changed'],
};

export function validCheck(check) {
    const { expected, gates } = check ?? {};
    return Array.isArray(expected) && Array.isArray(gates) &&
        required.every(name => expected.includes(name)) &&
        expected.every(name => [...required, 'Dockerfile', 'Manifest'].includes(name)) &&
        new Set(expected).size === expected.length && gates.length === expected.length &&
        expected.every((name, index) => {
            const gate = gates[index];
            return gate?.name === name && (gate.outcome === 'success' ||
                (gate.outcome === 'off' && disabled[name]?.includes(gate.note)));
        });
}

export function assertChecked(check, needs, event) {
    if (event === 'schedule' && needs.check?.result === 'skipped') return;
    if (needs.check?.result !== 'success' || !needs.check.outputs?.report || !validCheck(check)) {
        throw new Error('Missing, duplicate or unsuccessful check evidence');
    }
}

export function renderCheck(check) {
    if (!validCheck(check)) return '## Check incomplete or failed\n';
    const cached = check.gates.filter(g => g.cached && g.outcome === 'success').length;
    const off = check.gates.filter(g => g.outcome === 'off').length;
    return `## Check passed\n\n${check.gates.length - off} passed (${cached} cached), ${off} off.\n`;
}

/** Every report a directory holds, by kind. */
export function readReports(directory) {
    const files = readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        if (entry.isFile()) return entry.name.endsWith('.json') ? [entry.name] : [];
        const contents = readdirSync(join(directory, entry.name));
        if (contents.length !== 1 || contents[0] !== entry.name + '.json') throw new Error('Unexpected artifact contents');
        return [join(entry.name, contents[0])];
    });
    const names = files.map(file => file.split('/').pop());
    if (new Set(names).size !== files.length) throw new Error('Duplicate report');
    const lookup = name => files[names.indexOf(name)];
    const read = (name) => JSON.parse(readFileSync(join(directory, lookup(name)), 'utf8'));
    const of = (prefix) => names.filter((name) => name.startsWith(`${prefix}-`)).map(read);
    return {
        plan: names.includes('plan.json') ? read('plan.json') : undefined,
        check: names.includes('check.json') ? read('check.json') : undefined,
        builds: of('build'),
        scans: of('scan'),
        deploys: of('deploy'),
        verifies: of('verify'),
    };
}

function mainCheck() {
    const env = process.env;
    const lines = existsSync(env.GATES_FILE) ? readFileSync(env.GATES_FILE, 'utf8').split('\n') : [];
    const check = checkReport(lines, env.EXPECTED_GATES.split(','));
    if (!validCheck(check)) process.exitCode = 1;
    writeFileSync(env.REPORT_FILE, `${JSON.stringify(check, null, 2)}\n`);
    if (env.SUMMARY === 'true' && env.GITHUB_STEP_SUMMARY) {
        writeFileSync(env.GITHUB_STEP_SUMMARY, renderCheck(check), { flag: 'a' });
    }
}

// invariant: an empty deployment plan can be intentional. A planned environment cannot disappear.
export function assertDelivered({plan, builds, scans, deploys, verifies}, needs) {
    if (needs.plan?.result !== 'success') throw new Error('Unsuccessful plan');
    if (!Array.isArray(plan?.deployments)) throw new Error('Missing plan report');
    for (const [rows, key] of [[builds,'tag'],[scans,'tag'],[deploys,'env'],[verifies,'env']]) {
        if (rows && new Set(rows.map(row => row[key])).size !== rows.length) throw new Error('Duplicate delivery evidence');
    }
    for (const target of plan.deployments) {
        const build = builds.find(item => item.sha === target.sha && item.tag === target.tag);
        const scan = scans?.find(item => item.tag === target.tag);
        const deploy = deploys.find(item => item.env === target.env && item.tag === target.tag);
        const verify = verifies.find(item => item.env === target.env);
        if (!['build','scan','deploy','verify'].every(stage => needs[stage]?.result === 'success') ||
            !build?.digest || scan?.image !== `${build.image}@${build.digest}` ||
            !['clean','findings'].includes(scan.outcome) || !scan.enforced ||
            deploy?.digest !== build.digest || verify?.digest !== build.digest ||
            deploy.outcome !== 'success' || verify.outcome !== 'success' || verify.superseded) {
            throw new Error('Incomplete delivery. Inspect the plan, rollout and verification digests.');
        }
    }
}

function main() {
    const env = process.env;
    let verdict;
    try {
        const reports = readReports(env.REPORT_DIR);
        const needs = JSON.parse(env.NEEDS);
        assertChecked(reports.check, needs, env.EVENT);
        assertDelivered(reports, needs);
        const count = reports.plan.deployments.length;
        verdict = count ? `Verified deployments: ${count}` : 'No deployment planned';
    } catch {
        verdict = 'Delivery incomplete. Check the job results and report artifacts.';
        console.log('::error::' + verdict);
        process.exitCode = 1;
    }
    if (env.GITHUB_STEP_SUMMARY) writeFileSync(env.GITHUB_STEP_SUMMARY, `## ${verdict}\n`, { flag: 'a' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.argv[2] === 'check') mainCheck();
    else main();
}
