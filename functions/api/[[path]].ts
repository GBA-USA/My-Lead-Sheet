interface Env {
  API: Fetcher;
}

/**
 * The headers every page and API answer carries. Pages applies public/_headers to static files only, never to a
 * Function's response, so the Functions add the same four here; check:security-headers keeps the two the same.
 */
export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy-Report-Only":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
};

/**
 * The Worker's answer with SECURITY_HEADERS added; a header the Worker set itself stays as it set it.
 * A 101 or WebSocket answer comes back as the same object: re-creating it would drop the band chat socket.
 */
export function withSecurityHeaders(response: Response): Response {
  if (response.status === 101 || response.webSocket) return response;
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) if (!secured.headers.has(name)) secured.headers.set(name, value);
  return secured;
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => withSecurityHeaders(await env.API.fetch(request));
