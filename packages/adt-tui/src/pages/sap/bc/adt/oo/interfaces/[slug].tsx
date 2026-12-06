/**
 * Typed read-only ABAP interface page.
 */

import { createSourceObjectPage } from '../../../../../_SourceObjectPage';
import { yesNo } from '../../_shared';
import { loadInterface } from './[slug].loader';

export const interfacePage = createSourceObjectPage({
  objectLabel: 'Interface',
  icon: '🔌',
  color: 'cyan',
  footer: '[o] raw body | [e] Eclipse ADT | read-only interface navigation',
  load: loadInterface,
  relatedLinks: (intf) =>
    (intf.interfaceRef ?? []).map((ref) => ({
      uri: ref.uri,
      name: ref.name,
      label: 'Interface',
      icon: '🔌',
    })),
  extraRows: (intf) => [['Modeled', yesNo(intf.modeled)]],
});

export default interfacePage;
