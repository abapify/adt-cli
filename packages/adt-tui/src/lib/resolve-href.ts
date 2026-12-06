/**
 * Resolve ADT hypermedia hrefs for navigation.
 *
 * ADT object documents use object-relative links such as `objectstructure` and
 * `includes/definitions`. Unlike file-style URL resolution, the current object
 * URL is the resource root even when it has no trailing slash.
 */
export function resolveAdtHref(currentUrl: string, href: string): string {
  if (!href || href.startsWith('/')) return href;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return href;

  try {
    const currentPath = new URL(currentUrl, 'https://adt.invalid').pathname;
    const resourceRoot = currentPath.endsWith('/')
      ? currentPath
      : `${currentPath}/`;
    const resolved = new URL(href, `https://adt.invalid${resourceRoot}`);
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return href;
  }
}
