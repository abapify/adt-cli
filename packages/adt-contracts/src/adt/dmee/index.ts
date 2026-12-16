/**
 * DMEE format trees — `client.adt.dmee.*`.
 *
 * Read-only slice: the active format tree is downloaded as raw XML via the
 * standard `MANAGE_OUTGOING_FORMAT_SRV` OData service. Upload/write-back is
 * intentionally not part of this contract.
 */

import { treeContent, type TreeContentContract } from './tree-content';

export * from './schema';
export type { TreeContentContract } from './tree-content';

export interface DmeeContract {
  getXmlTreeContent: TreeContentContract['getXmlTreeContent'];
}

export const dmeeContract: DmeeContract = {
  // Lazy accessor: the contracts barrel is evaluated through the base
  // module cycle, so the endpoint binding must not be dereferenced while
  // this module initializes.
  get getXmlTreeContent() {
    return treeContent.getXmlTreeContent;
  },
};
