/**
 * Select the typed page for a route, falling back to the generic object page
 * when the typed parser declines a malformed or unsupported payload.
 */

import { genericPage } from '../pages/GenericPage';
import { matchRoute } from '../pages/_routes';
import type { PageProps, PageResult } from './types';

export function selectPageResult(props: PageProps): PageResult {
  const fileRoute = matchRoute(props.url);
  const pageFn = fileRoute?.page ?? genericPage;
  return pageFn(props) ?? genericPage(props);
}
