/**
 * Select the typed page for a route, falling back to the generic object page
 * when the typed parser declines a malformed or unsupported payload.
 */

import { genericPage } from '../pages/GenericPage';
import { objectStructurePage } from '../pages/_ObjectStructurePage';
import { transactionPage } from '../pages/_TransactionPage';
import { matchRoute } from '../pages/_routes';
import type { PageProps, PageResult } from './types';

export function selectPageResult(props: PageProps): PageResult {
  const transaction = transactionPage(props);
  if (transaction) return transaction;

  const objectStructure = objectStructurePage(props);
  if (objectStructure) return objectStructure;

  const fileRoute = matchRoute(props.url);
  const pageFn = fileRoute?.page ?? genericPage;
  return pageFn(props) ?? genericPage(props);
}
