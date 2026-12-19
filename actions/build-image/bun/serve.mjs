// hazard: never turn a request into a disk path. Look up exact public names
// only, including Astro's two HTML output formats.
export function serve(render, assets) {
    function lookup(path) {
        const key = path.endsWith('/') ? path + 'index.html' : path;
        const file = assets.get(key) ?? assets.get(path + '/index.html') ?? assets.get(path + '.html');
        if (!file) return;
        const headers = path.startsWith('/_astro/') ? { 'Cache-Control': 'public, max-age=31536000, immutable' } : {};
        return new Response(Bun.file(file), { headers });
    }
    Bun.serve({
        hostname: process.env.HOST ?? '0.0.0.0',
        port: Number(process.env.PORT ?? 3000),
        fetch(request) {
            let path;
            try {
                path = decodeURIComponent(new URL(request.url).pathname);
            } catch {
                return new Response('Bad request', { status: 400 });
            }
            if (request.method === 'GET' || request.method === 'HEAD') {
                const response = lookup(path);
                if (response) return response;
            }
            return render(request, async (url) => lookup(new URL(url).pathname));
        },
    });
}
