/**
 * Typed read-only DDIC structure page.
 */

import { createSourceObjectPage } from '../../../../../_SourceObjectPage';
import { loadStructure } from './[slug].loader';

export const structurePage = createSourceObjectPage({
  objectLabel: 'Structure',
  icon: '▧',
  color: 'cyan',
  footer: '[o] raw body | [e] Eclipse ADT | read-only structure navigation',
  load: loadStructure,
});

export default structurePage;
