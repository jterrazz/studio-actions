import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';

const { BUN_ENTRY, BUN_TRIM, BUN_BYTECODE, BUN_CONTENT } = process.env;
const astro = BUN_ENTRY === 'astro';
const entry = astro ? 'studio-site.mjs' : BUN_ENTRY;
const local = (path) => /^[\w.-]+(?:\/[\w.-]+)*$/.test(path) && !path.split('/').some(part => part === '..' || part === '.');
if (!entry || !local(entry)) throw new Error('Expected an entry relative to the project');
mkdirSync('/out');
if (astro) await import('./astro.mjs');
if (BUN_CONTENT) {
    if (!local(BUN_CONTENT)) throw new Error('Expected a relative content directory');
    cpSync(BUN_CONTENT, '/out/' + BUN_CONTENT, { recursive: true });
}

// invariant: the probe must never start a second listener or initialize the service.
writeFileSync('studio-main.mjs', `
if (process.argv[2] === '--healthcheck') {
    const port = Number(process.env.PORT);
    const path = process.env.HEALTH_PATH || '/healthz';
    const response = await fetch('http://127.0.0.1:' + port + path, {
        redirect: 'manual', signal: AbortSignal.timeout(3000),
    });
    process.exit(response.ok ? 0 : 1);
}
await import(${JSON.stringify('./' + entry)});
`);
const flags = ['build', '--compile', '--format=esm'];
if (BUN_TRIM === 'true') flags.push('--trim');
if (BUN_BYTECODE === 'true') flags.push('--bytecode');
execFileSync('bun', [...flags, 'studio-main.mjs', '--outfile', '/out/server'], { stdio: 'inherit' });
