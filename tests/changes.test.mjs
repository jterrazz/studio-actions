import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

test('a PR keeps the check name and skips only irrelevant work', t => {
    const cwd = mkdtempSync(join(tmpdir(), 'changes-'));
    t.after(() => rmSync(cwd, { force: true, recursive: true }));
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', ...args], {cwd, encoding:'utf8'}).trim();
    const flags = BASE => execFileSync(resolve('scripts/changes.sh'), {cwd, env:{...process.env, BASE}, encoding:'utf8'}).match(/true|false/g);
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
    assert.deepEqual(flags(base), ['false','false','false','false']);
    for (const missing of ['', '0'.repeat(40)]) assert.deepEqual(flags(missing), Array(4).fill('true'));
    const alert = commit('.infrastructure/rule.yaml');
    assert.deepEqual(flags(base), ['true','false','false','true']);
    renameSync(join(cwd,'src/app.ts'),join(cwd,'docs/app.ts'));
    const moved = commit();
    assert.deepEqual(flags(alert), ['true','true','false','false']);
    commit('actions/scan-image/action.yaml');
    assert.deepEqual(flags(moved), ['true','true','true','false']);
    commit('src/a\nb.ts');
    assert.deepEqual(flags(base), Array(4).fill('true'));
});
