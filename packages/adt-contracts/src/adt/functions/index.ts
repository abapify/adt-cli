/**
 * ADT Functions Contracts
 *
 * Structure mirrors URL tree:
 * - /sap/bc/adt/functions/groups → functions.groups
 * - /sap/bc/adt/functions/groups/{group}/fmodules → functions.groups.fmodules
 */

export {
  functionGroupsContract,
  type FunctionGroupsContract,
  type FunctionGroupResponse,
  groupsSchema,
} from './groups';

export {
  functionModulesContract,
  type FunctionModulesContract,
  type FunctionModuleResponse,
} from './fmodules';

export {
  functionIncludesContract,
  type FunctionIncludesContract,
  type FunctionIncludeResponse,
} from './fincludes';

import { functionGroupsContract } from './groups';
import { functionModulesContract } from './fmodules';
import { functionIncludesContract } from './fincludes';

/**
 * Functions Contract type definition
 *
 * Function modules are nested under groups following the SAP URL pattern:
 *   /sap/bc/adt/functions/groups/{groupName}/fmodules/{fmName}
 */
export interface FunctionsContract {
  groups: typeof functionGroupsContract & {
    fmodules: typeof functionModulesContract;
    fincludes: typeof functionIncludesContract;
  };
}

export const functionsContract: FunctionsContract = {
  groups: {
    ...functionGroupsContract,
    fmodules: functionModulesContract,
    fincludes: functionIncludesContract,
  },
};
