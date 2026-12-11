/**
 * Resolve ADT hypermedia hrefs for navigation.
 *
 * ADT object documents use object-relative links such as `objectstructure` and
 * `includes/definitions`. Unlike file-style URL resolution, the current object
 * URL is the resource root even when it has no trailing slash. Some modern
 * source-object documents instead use collection-relative `./<object>/...`
 * links; those are normalized narrowly so the object segment is not duplicated.
 */
function segmentKey(segment: string): string {
  try {
    return decodeURIComponent(segment).toLowerCase();
  } catch {
    return segment.toLowerCase();
  }
}

function resolveCollectionRelativeHref(
  currentPath: string,
  href: string,
): string | undefined {
  if (!href.startsWith('./')) return undefined;
  const segments = currentPath.split('/').filter(Boolean);
  const objectSegment = segments.at(-1);
  const separator = href.indexOf('/', 2);
  if (!objectSegment || separator === -1) return undefined;
  const hrefObjectSegment = href.slice(2, separator);
  if (segmentKey(hrefObjectSegment) !== segmentKey(objectSegment)) {
    return undefined;
  }

  const collectionRoot = `/${segments.slice(0, -1).join('/')}/`;
  const resolved = new URL(
    href.slice(2),
    `https://adt.invalid${collectionRoot}`,
  );
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

export function resolveAdtHref(currentUrl: string, href: string): string {
  if (!href || href.startsWith('/')) return href;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return href;

  try {
    const currentPath = new URL(currentUrl, 'https://adt.invalid').pathname;
    const resourceRoot = currentPath.endsWith('/')
      ? currentPath
      : `${currentPath}/`;
    const collectionResolved = resolveCollectionRelativeHref(currentPath, href);
    if (collectionResolved) return collectionResolved;
    const resolved = new URL(href, `https://adt.invalid${resourceRoot}`);
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return href;
  }
}
