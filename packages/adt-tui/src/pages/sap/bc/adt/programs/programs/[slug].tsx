/**
 * Typed read-only ABAP program page.
 */

import { createSourceObjectPage } from '../../../../../_SourceObjectPage';
import { yesNo } from '../../_shared';
import { loadProgram } from './[slug].loader';

export const programPage = createSourceObjectPage({
  objectLabel: 'Program',
  icon: '📜',
  color: 'magenta',
  footer: '[o] raw body | [e] Eclipse ADT | read-only program navigation',
  load: loadProgram,
  extraRows: (program) => [
    ['Program Type', program.programType],
    ['Start Using Variant', yesNo(program.startUsingVariant)],
    ['Locked By Editor', yesNo(program.lockedByEditor)],
    ['Logical Database', program.logicalDatabase?.ref?.name],
    ['Authorization Group', program.authorizationGroup?.ref?.name],
  ],
});

export default programPage;
