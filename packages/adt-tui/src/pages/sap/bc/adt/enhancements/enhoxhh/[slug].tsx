/**
 * Typed read-only ENHO/XHH enhancement implementation page.
 */

import { createMetadataPage } from '../../_metadata-page';
import type { PageProps, PageResult } from '../../../../../../lib/types';
import { loadEnhancementImplementation } from './[slug].loader';

const typedEnhancementImplementationPage = createMetadataPage({
  objectLabel: 'Enhancement Implementation (XHH)',
  icon: '◇',
  color: 'cyan',
  footer:
    '[o] raw body | [e] Eclipse ADT | read-only ENHO/XHH metadata; declared links only',
  load: loadEnhancementImplementation,
  extraRows: (object) => [['Master System', object.masterSystem]],
});

function isValidationControlUrl(url: string): boolean {
  const pathname = url.split('?')[0];
  const segment = pathname.slice(pathname.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(segment) === 'validation';
  } catch {
    return segment === 'validation';
  }
}

export function enhancementImplementationPage(
  props: PageProps,
): PageResult | null {
  if (isValidationControlUrl(props.url)) return null;
  return typedEnhancementImplementationPage(props);
}

export default enhancementImplementationPage;
