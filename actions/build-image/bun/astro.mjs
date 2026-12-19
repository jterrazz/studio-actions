import { build } from 'astro';
import { readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { relative } from 'node:path';

// invariant: only the client tree is public. Import the generated server by its
// build path, before Bun replaces import.meta.url with a virtual location.
const specifier = (file) => JSON.stringify('./' + relative(process.cwd(), fileURLToPath(file)));
const name = 'studio-bun';
let server, client;
await build({
    adapter: {
        name,
        hooks: {
            'astro:config:setup'({ updateConfig }) {
                updateConfig({ build: { redirects: false } });
            },
            'astro:config:done'({ setAdapter, config }) {
                setAdapter({
                    name,
                    entrypointResolution: 'auto',
                    serverEntrypoint: fileURLToPath(new URL('./render.mjs', import.meta.url)),
                    adapterFeatures: { buildOutput: 'server', middlewareMode: 'classic' },
                    supportedAstroFeatures: {
                        hybridOutput: 'stable', staticOutput: 'stable', serverOutput: 'stable',
                        envGetSecret: 'stable', sharpImageService: 'experimental',
                    },
                });
                server = specifier(new URL(config.build.serverEntry, config.build.server));
                client = config.build.client;
            },
        },
    },
});
const imports = [];
const assets = [];
for (const file of await readdir(client, { recursive: true, withFileTypes: true })) {
    if (file.isSymbolicLink()) throw new Error('Links in public assets are unsupported');
    if (!file.isFile()) continue;
    const path = relative(fileURLToPath(client), file.parentPath + '/' + file.name);
    const id = 'file' + imports.length;
    const source = './' + relative(process.cwd(), file.parentPath + '/' + file.name);
    imports.push('import ' + id + ' from ' + JSON.stringify(source) + ' with { type: "file" };');
    assets.push('[' + JSON.stringify('/' + path) + ', ' + id + ']');
}
await writeFile('studio-site.mjs', [
    'import { render } from ' + server + ';',
    'import { serve } from "./studio-bun/serve.mjs";',
    ...imports,
    'serve(render, new Map([' + assets.join(',') + ']));',
].join('\n'));
