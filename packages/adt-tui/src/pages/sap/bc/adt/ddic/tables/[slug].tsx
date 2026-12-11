/**
 * Typed read-only DDIC database table page.
 */

import { createSourceObjectPage } from '../../../../../_SourceObjectPage';
import { loadTable } from './[slug].loader';

export const tablePage = createSourceObjectPage({
  objectLabel: 'Table',
  icon: '▦',
  color: 'green',
  footer: '[o] raw body | [e] Eclipse ADT | read-only table navigation',
  load: loadTable,
});

export default tablePage;
