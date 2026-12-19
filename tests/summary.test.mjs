import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { checkReport, readReports, renderCheck } from '../scripts/summary.mjs';

const reports = (name) => readReports(fileURLToPath(new URL(`fixtures/reports/${name}`, import.meta.url)));
test('the check report keeps the gates in order and marks those never reached', () => {
    const lines = ['{"name":"Install","outcome":"success","seconds":3,"cached":false}', '{"name":"Build","outcome":"failure","seconds":5,"cached":false}', ''];
    const check = checkReport(lines, ['Install', 'Build', 'Lint', 'Test', 'Mutation']);

    assert.deepEqual(check.gates.map((gate) => [gate.name, gate.outcome]), [
        ['Install', 'success'],
        ['Build', 'failure'],
        ['Lint', 'not run'],
        ['Test', 'not run'],
        ['Mutation', 'not run'],
    ]);
    assert.doesNotMatch(renderCheck(check), /Check passed/);
});

test('Check fails closed on empty, missing, duplicate and disabled evidence', async t => {
    const { spawnSync } = await import('node:child_process');
    const { mkdtempSync, writeFileSync, rmSync, readFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { assertChecked } = await import('../scripts/summary.mjs');
    const dir = mkdtempSync(tmpdir() + '/checks-');
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const rows = reports('deployed').check.gates;
    const expected = rows.map(row => row.name);
    const needs = {check: {result: 'success', outputs: {report: '123'}}};
    const run = gates => {
        const env = {...process.env, EXPECTED_GATES: expected.join(','), GATES_FILE: dir+'/gates',
            REPORT_FILE: dir+'/report', GITHUB_STEP_SUMMARY: dir+'/summary', SUMMARY:'true'};
        writeFileSync(env.GITHUB_STEP_SUMMARY, '');
        if (gates) writeFileSync(env.GATES_FILE, gates.map(row => JSON.stringify(row)).join('\n'));
        const result = spawnSync(process.execPath, ['scripts/summary.mjs', 'check'], {env});
        const report = JSON.parse(readFileSync(env.REPORT_FILE));
        assert.equal(readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8').includes('Check passed'), result.status === 0);
        if (result.status === 0) assertChecked(report, needs, 'push');
        else assert.throws(() => assertChecked(report, needs, 'push'));
        return result.status;
    };
    for (const invalid of [undefined, [], rows.slice(1), [...rows, rows[1]], rows.filter(r => r.name !== 'Dockerfile'),
        rows.map(row => row.name === 'Build' ? {...row, outcome:'off'} : row)]) {
        assert.equal(run(invalid), 1);
    }
    assert.equal(run(rows), 0);
    assert.throws(() => assertChecked(undefined, needs, 'push'));
    assert.throws(() => assertChecked({expected, gates:rows}, {check:{result:'success'}}, 'push'));
    const skipped = {check:{result:'skipped'}};
    assert.throws(() => assertChecked(undefined, skipped, 'push'));
    assertChecked(undefined, skipped, 'schedule');
});

test('the exact check artifact cannot be shadowed by another file', async t => {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(tmpdir() + '/reports-');
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(dir+'/check');
    writeFileSync(dir+'/check/check.json', '{"gates":[]}');
    assert.deepEqual(readReports(dir).check, {gates:[]});
    writeFileSync(dir+'/check.json', '{}');
    assert.throws(() => readReports(dir), /Duplicate/);
});
