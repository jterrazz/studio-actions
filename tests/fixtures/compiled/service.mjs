import lodash from 'lodash';

Bun.serve({
    port: Number(process.env.PORT),
    fetch(request) {
        const path = new URL(request.url).pathname;
        return new Response(lodash.upperFirst('ready'), { status: path === '/ready' ? 200 : 404 });
    },
});
