import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { serve } from '../actions/build-image/bun/serve.mjs';

function scratch(t) {
    const dir = mkdtempSync(join(tmpdir(), 'compiled-'));
    t.after(() => rmSync(dir, { force: true, recursive: true }));
    return dir;
}

test('the project selects trim and bytecode independently and cannot add build arguments', t => {
    const output = join(scratch(t), 'outputs');
    const recipe = (entry) => spawnSync('bash', ['scripts/build-recipe.sh'], {
        env: {
            ...process.env, GITHUB_ACTION_PATH: '/action', GITHUB_OUTPUT: output, ENTRY: entry,
            HEALTH: '/', CONTENT: 'content', TRIM: 'false', BYTECODE: 'true', DOCKERFILE: 'app/Dockerfile',
        },
    });
    assert.equal(recipe('').status, 0);
    assert.equal(readFileSync(output, 'utf8'), 'file=app/Dockerfile\n');
    assert.equal(recipe('astro').status, 0);
    assert.match(readFileSync(output, 'utf8'), /BUN_TRIM=false\nBUN_BYTECODE=true/);
    assert.notEqual(recipe('astro\nEND\nfile=other').status, 0);
});

test('both lock formats require every external name and version in the scan', t => {
    const cwd = scratch(t);
    const script = resolve('scripts/lock-coverage.mjs');
    for (const [file, packages] of [
        ['bun.lock', { app: ['app@workspace:app'], nested: ['@studio/util@2.0.0'] }],
        ['package-lock.json', { 'node_modules/app': { link: true }, 'node_modules/a/node_modules/@studio/util': { version: '2.0.0' } }],
    ]) {
        writeFileSync(join(cwd, file), JSON.stringify({ packages }));
        const verify = (Version) => {
            writeFileSync(join(cwd, 'report'), JSON.stringify({ Results: [
                { Target: file, Packages: [{ Name: '@studio/util', Version }] },
            ] }));
            return spawnSync(process.execPath, [script, file, 'report'], { cwd }).status;
        };
        assert.equal(verify('2.0.0'), 0);
        assert.notEqual(verify('1.0.0'), 0);
    }
});

test('Astro serves only indexed files and delegates SSR, writes and misses', async t => {
    let dispatch;
    t.after(() => { delete globalThis.Bun; });
    globalThis.Bun = { serve({ fetch }) { dispatch = fetch; }, file: path => path };
    serve(() => new Response('rendered'), new Map([
        ['/index.html', 'home'], ['/docs/index.html', 'docs'], ['/about.html', 'about'], ['/_astro/a.css', 'styles'],
    ]));
    const get = (path, method = 'GET') => dispatch(new Request('https://site.test' + path, { method }));
    for (const [path, body] of [['/', 'home'], ['/docs', 'docs'], ['/docs/', 'docs'], ['/about', 'about'],
        ['/content/private.md', 'rendered'], ['/missing', 'rendered']]) {
        assert.equal(await get(path).text(), body);
    }
    assert.equal(await get('/docs', 'POST').text(), 'rendered');
    assert.equal(get('/%ZZ').status, 400);
    assert.match(get('/_astro/a.css', 'HEAD').headers.get('cache-control'), /immutable/);
});
