/**
 * Typed read-only ABAP include page.
 */

import { createSourceObjectPage } from '../../../../../_SourceObjectPage';
import { loadInclude } from './[slug].loader';

export const includePage = createSourceObjectPage({
  objectLabel: 'Include',
  icon: '📄',
  color: 'yellow',
  footer: '[o] raw body | [e] Eclipse ADT | read-only include navigation',
  load: loadInclude,
  relatedLinks: (include) =>
    include.contextRef
      ? [
          {
            uri: include.contextRef.uri,
            name: include.contextRef.name,
            label: 'Context',
            icon: '📜',
          },
        ]
      : [],
  extraRows: (include) => [
    ['Context', include.contextRef?.name],
    ['Context Type', include.contextRef?.type],
  ],
});

export default includePage;
