const HERE = "https://verbatim.invalid";

/**
 * The page a sign-in goes back to. The address comes from a link anyone can write, so only a path on this
 * site passes, and never one of the sign-in routes.
 */
export function returnPath(asked: string | null | undefined): string {
  const url = asked?.startsWith("/") ? URL.parse(asked, HERE) : null;
  if (!url || url.origin !== HERE) return "/";
  // "/.//host" resolves to "//host", which a browser reads as another site.
  if (url.pathname.startsWith("//") || /^\/auth(\/|$)/i.test(url.pathname)) return "/";
  url.searchParams.delete("login");
  return url.pathname + url.search;
}

/** The same page, asking the site to say that the sign-in failed. */
export function failedPath(path: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}login=failed`;
}
