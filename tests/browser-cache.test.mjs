import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import test from 'node:test';

const action = readFileSync('actions/check/action.yaml', 'utf8');
const prepare = action.split('    - name: Prepare')[1].split('    - name:')[0].split('run: |\n')[1];
const cache = action.split('    - name: Cache Playwright browsers')[1].split('    - name:')[0];

test('the same browser version in different runner homes does not share an incompatible archive', t => {
    const dir = mkdtempSync(join(tmpdir(), 'runner-homes-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const layout = (home, workspace) => {
        const cwd = join(dir, workspace);
        const HOME = join(dir, home);
        const output = join(cwd, 'output');
        mkdirSync(cwd, { recursive: true });
        mkdirSync(HOME, { recursive: true });
        writeFileSync(join(cwd, 'package-lock.json'), JSON.stringify({
            packages: { 'node_modules/playwright': { version: '1.63.0' } },
        }));
        const run = spawnSync('bash', ['-c', prepare], {
            cwd,
            encoding: 'utf8',
            env: {
                PATH: process.env.PATH, HOME, WORKING_DIRECTORY: '.', RUNNER_TEMP: cwd,
                GITHUB_OUTPUT: output, GITHUB_ENV: join(cwd, 'env'),
                BROWSERS: 'true', DOCKERFILE: '', MANIFEST: '',
            },
        });
        assert.equal(run.status, 0, run.stderr);
        const outputs = Object.fromEntries(readFileSync(output, 'utf8').trim().split('\n').map(line => line.split('=')));
        assert.equal(outputs.playwright, '1.63.0');
        const input = cache.match(/path: (.+)/)[1].replace(
            /\$\{\{ steps\.prepare\.outputs\.([\w-]+) \}\}/, (_, name) => outputs[name],
        );
        return { cwd, input, folder: join(HOME, '.cache/ms-playwright') };
    };
    const hosted = layout('host/home/ci', 'host/home/ci/work/project/project');
    const custom = layout('guest/home/ci', 'guest/opt/runner/work/project/project');

    // outside: actions/cache versions the path input and archives paths relative to the workspace.
    const entry = relative(hosted.cwd, hosted.folder);
    assert.notEqual(resolve(custom.cwd, entry), custom.folder);
    assert.notEqual(hosted.input, custom.input);
    assert.equal(hosted.input, hosted.folder);
    assert.equal(custom.input, custom.folder);
});
