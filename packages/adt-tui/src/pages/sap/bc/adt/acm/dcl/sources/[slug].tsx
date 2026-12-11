/**
 * Typed read-only CDS access control source page.
 */

import { createSourceObjectPage } from '../../../../../../_SourceObjectPage';
import { loadDclSource } from './[slug].loader';

export const dclSourcePage = createSourceObjectPage({
  objectLabel: 'DCL Source',
  icon: '🛡️',
  color: 'cyan',
  footer: '[o] raw body | [e] Eclipse ADT | read-only DCL source navigation',
  load: loadDclSource,
});

export default dclSourcePage;
