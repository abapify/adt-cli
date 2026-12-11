/**
 * Typed read-only RAP service definition page.
 */

import { createSourceObjectPage } from '../../../../../../_SourceObjectPage';
import { loadSrvdSource } from './[slug].loader';

export const srvdSourcePage = createSourceObjectPage({
  objectLabel: 'Service Definition',
  icon: '📡',
  color: 'cyan',
  footer:
    '[o] raw body | [e] Eclipse ADT | read-only service definition navigation',
  load: loadSrvdSource,
  extraRows: (source) => [
    ['Source Origin', source.sourceOrigin],
    ['Source Type', source.srvdSourceType],
  ],
});

export default srvdSourcePage;
