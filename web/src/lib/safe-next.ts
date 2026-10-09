/** Only same-site relative paths may be used as a post-login redirect
 *  (blocks open redirects like ?next=https://evil.example). */
export function safeNext(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
