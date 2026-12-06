/**
 * Typed read-only ABAP function group page.
 */

import { createSourceObjectPage } from '../../../../../_SourceObjectPage';
import { loadFunctionGroup } from './[slug].loader';

export const functionGroupPage = createSourceObjectPage({
  objectLabel: 'Function Group',
  icon: 'ƒ',
  color: 'green',
  footer:
    '[o] raw body | [e] Eclipse ADT | read-only function group navigation',
  load: loadFunctionGroup,
});

export default functionGroupPage;
