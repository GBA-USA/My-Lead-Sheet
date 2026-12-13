import { withSecurityHeaders } from "../api/[[path]]";

interface Env {
  API: Fetcher;
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => withSecurityHeaders(await env.API.fetch(request));
