import { createApp } from 'astro/app/entrypoint';
import { setGetEnv } from 'astro/env/setup';

setGetEnv((name) => process.env[name]);
const app = createApp();
export const render = (request, prerenderedErrorPageFetch) =>
    app.render(request, { addCookieHeader: true, prerenderedErrorPageFetch });
