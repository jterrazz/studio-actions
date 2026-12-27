import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

test('a PR keeps the check name and skips only irrelevant work', t => {
    const cwd = mkdtempSync(join(tmpdir(), 'changes-'));
    t.after(() => rmSync(cwd, { force: true, recursive: true }));
    // hazard: Git hooks export repository paths that override the fixture directory.
    const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', ...args], {cwd, env, encoding:'utf8'}).trim();
    const names = ['code', 'mutation', 'scan', 'alerts'];
    const expectFlags = (BASE, ...enabled) => {
        const output = execFileSync(resolve('scripts/changes.sh'), {cwd, env:{...env, BASE}, encoding:'utf8'});
        assert.deepEqual(output.trimEnd().split('\n').sort(),
            names.map(name => `${name}=${enabled.includes(name)}`).sort());
    };
    git('init','-q');
    for (const dir of ['docs','.infrastructure','src','actions/scan-image']) mkdirSync(join(cwd, dir), {recursive:true});
    const commit = path => {
        if (path) writeFileSync(join(cwd, path), path);
        git('add','.');
        git('commit','-qm','fixture');
        return git('rev-parse','HEAD');
    };
    const base = commit('src/app.ts');
    commit('docs/page.md');
    commit('README.md');
    expectFlags(base);
    for (const missing of ['', '0'.repeat(40)]) expectFlags(missing, ...names);
    const alert = commit('.infrastructure/rule.yaml');
    expectFlags(base, 'code', 'alerts');
    renameSync(join(cwd,'src/app.ts'),join(cwd,'docs/app.ts'));
    const moved = commit();
    expectFlags(alert, 'code', 'mutation');
    const scan = commit('actions/scan-image/action.yaml');
    expectFlags(moved, 'code', 'mutation', 'scan');
    mkdirSync(join(cwd, 'src/a\n.github'));
    commit('src/a\n.github/workflow.yaml');
    expectFlags(scan, 'code', 'mutation');
    expectFlags(base, ...names);
});
