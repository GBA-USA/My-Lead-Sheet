interface Env {
  API: Fetcher;
}

/**
 * The same four headers as functions/api/[[path]].ts and public/_headers; check:security-headers holds all three equal.
 * Kept in this file on purpose: check:codes imports it straight into Node, which cannot resolve an import with no extension,
 * and tsc -p worker refuses one that ends in .ts.
 */
const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy-Report-Only":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
};

/** The Worker's answer with SECURITY_HEADERS added; a 101 or WebSocket answer comes back as the same object. */
function withSecurityHeaders(response: Response): Response {
  if (response.status === 101 || response.webSocket) return response;
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) if (!secured.headers.has(name)) secured.headers.set(name, value);
  return secured;
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => withSecurityHeaders(await env.API.fetch(request));
