/**
 * Typed read-only XSLT/Simple Transformation page.
 */

import { createSourceObjectPage } from '../../../../../_SourceObjectPage';
import { yesNo } from '../../_shared';
import { loadTransformation } from './[slug].loader';

export const transformationPage = createSourceObjectPage({
  objectLabel: 'Transformation',
  icon: '🔄',
  color: 'cyan',
  footer:
    '[o] raw body | [e] Eclipse ADT | read-only transformation navigation',
  load: loadTransformation,
  requireDeclaredSourceUri: true,
  extraRows: (transformation) => [
    ['Transformation Type', transformation.transformationType],
    ['Generated', yesNo(transformation.isGenerated)],
  ],
});

export default transformationPage;
