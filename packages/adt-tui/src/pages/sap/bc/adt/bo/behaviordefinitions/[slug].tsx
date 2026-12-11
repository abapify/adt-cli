/**
 * Typed read-only RAP behavior definition page.
 */

import { createSourceObjectPage } from '../../../../../_SourceObjectPage';
import { loadBehaviorDefinition } from './[slug].loader';

export const behaviorDefinitionPage = createSourceObjectPage({
  objectLabel: 'Behavior Definition',
  icon: '🧠',
  color: 'cyan',
  footer:
    '[o] raw body | [e] Eclipse ADT | read-only behavior definition navigation',
  load: loadBehaviorDefinition,
});

export default behaviorDefinitionPage;
