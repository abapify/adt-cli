/**
 * Typed read-only CDS DDL source page.
 */

import { createSourceObjectPage } from '../../../../../../_SourceObjectPage';
import { loadDdlSource } from './[slug].loader';

export const ddlSourcePage = createSourceObjectPage({
  objectLabel: 'DDL Source',
  icon: '🧩',
  color: 'cyan',
  footer: '[o] raw body | [e] Eclipse ADT | read-only DDL source navigation',
  load: loadDdlSource,
  extraRows: (source) => [
    ['Source Origin', source.source_origin],
    ['Source Type', source.source_type],
  ],
});

export default ddlSourcePage;
