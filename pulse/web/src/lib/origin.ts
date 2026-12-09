/** The address the browser actually used (localhost vs 127.0.0.1 vs the
 *  production domain). `request.url` can be rewritten by the server to its
 *  own hostname, which would bounce a signed-in visitor to an address where
 *  their login cookie doesn't exist. */
export function originOf(request: Request): string {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  if (site && /^https?:\/\//.test(site)) return new URL(site).origin;
  const h = request.headers;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return new URL(request.url).origin;
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") || host.startsWith("[::1]") ? "http" : "https");
  return `${proto}://${host}`;
}
