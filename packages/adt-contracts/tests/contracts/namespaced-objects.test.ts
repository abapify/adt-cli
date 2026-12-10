/**
 * Namespaced Object Contract Scenarios
 *
 * Every repository contract that relies on the default `crud()` name
 * transform must keep a namespaced object name (`/NS/CL_DEMO`) ONE encoded
 * path segment (`%2Fns%2Fcl_demo`). A raw leading slash would split the URL
 * into extra segments and make SAP ADT answer 404/400.
 */

import { describe, it } from 'vitest';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';
import { classesContract } from '../../src/adt/oo/classes';
import { interfacesContract } from '../../src/adt/oo/interfaces';
import { classrunContract } from '../../src/adt/oo/classrun';
import { programsContract } from '../../src/adt/programs/programs';
import { includesContract } from '../../src/adt/programs/includes';
import { functionGroupsContract } from '../../src/adt/functions/groups';
import { domainsContract } from '../../src/adt/ddic/domains';
import { dataelementsContract } from '../../src/adt/ddic/dataelements';
import { tablesettingsContract } from '../../src/adt/ddic/tablesettings';
import { tabletypesContract } from '../../src/adt/ddic/tabletypes';
import { tablesContract } from '../../src/adt/ddic/tables';
import { enhoxhhContract } from '../../src/adt/enhancements/enhoxhh';

const CLASSES_BASE = '/sap/bc/adt/oo/classes';
const INTERFACES_BASE = '/sap/bc/adt/oo/interfaces';
const CLASSRUN_BASE = '/sap/bc/adt/oo/classrun';
const PROGRAMS_BASE = '/sap/bc/adt/programs/programs';
const PROGRAM_INCLUDES_BASE = '/sap/bc/adt/programs/includes';
const FUNCTION_GROUPS_BASE = '/sap/bc/adt/functions/groups';
const DOMAINS_BASE = '/sap/bc/adt/ddic/domains';
const DATAELEMENTS_BASE = '/sap/bc/adt/ddic/dataelements';
const TABLESETTINGS_BASE = '/sap/bc/adt/ddic/db/settings';
const TABLETYPES_BASE = '/sap/bc/adt/ddic/tabletypes';
const ENHOXHH_BASE = '/sap/bc/adt/enhancements/enhoxhh';

class NamespacedClassesScenario extends ContractScenario {
  readonly name = 'Namespaced OO Classes';

  readonly operations: ContractOperation[] = [
    {
      name: 'encodes a namespaced class name as one metadata path segment',
      contract: () => classesContract.get('/NS/CL_DEMO'),
      method: 'GET',
      path: `${CLASSES_BASE}/%2Fns%2Fcl_demo`,
    },
    {
      name: 'encodes a namespaced class name on the main source endpoint',
      contract: () => classesContract.source.main.get('/NS/CL_DEMO'),
      method: 'GET',
      path: `${CLASSES_BASE}/%2Fns%2Fcl_demo/source/main`,
    },
    {
      name: 'encodes a namespaced class name on a class include endpoint',
      contract: () => classesContract.includes.definitions.get('/NS/CL_DEMO'),
      method: 'GET',
      path: `${CLASSES_BASE}/%2Fns%2Fcl_demo/includes/definitions`,
    },
    {
      name: 'encodes a namespaced class name on the generic include endpoint',
      contract: () => classesContract.includes.get('/NS/CL_DEMO', 'macros'),
      method: 'GET',
      path: `${CLASSES_BASE}/%2Fns%2Fcl_demo/includes/macros`,
    },
    {
      name: 'encodes a namespaced class name on the objectstructure endpoint',
      contract: () => classesContract.objectstructure('/NS/CL_DEMO'),
      method: 'GET',
      path: `${CLASSES_BASE}/%2Fns%2Fcl_demo/objectstructure`,
    },
  ];
}

class NamespacedRepositoryObjectsScenario extends ContractScenario {
  readonly name = 'Namespaced Repository Objects';

  readonly operations: ContractOperation[] = [
    {
      name: 'encodes a namespaced interface name',
      contract: () => interfacesContract.get('/NS/IF_DEMO'),
      method: 'GET',
      path: `${INTERFACES_BASE}/%2Fns%2Fif_demo`,
    },
    {
      name: 'encodes a namespaced interface name on the source endpoint',
      contract: () => interfacesContract.source.main.get('/NS/IF_DEMO'),
      method: 'GET',
      path: `${INTERFACES_BASE}/%2Fns%2Fif_demo/source/main`,
    },
    {
      name: 'encodes a namespaced program name',
      contract: () => programsContract.get('/NS/Z_DEMO_PROG'),
      method: 'GET',
      path: `${PROGRAMS_BASE}/%2Fns%2Fz_demo_prog`,
    },
    {
      name: 'encodes a namespaced program include name',
      contract: () => includesContract.get('/NS/Z_DEMO_INCL'),
      method: 'GET',
      path: `${PROGRAM_INCLUDES_BASE}/%2Fns%2Fz_demo_incl`,
    },
    {
      name: 'encodes a namespaced function group name',
      contract: () => functionGroupsContract.get('/NS/SAPLZ_DEMO_GROUP'),
      method: 'GET',
      path: `${FUNCTION_GROUPS_BASE}/%2Fns%2Fsaplz_demo_group`,
    },
    {
      name: 'encodes a namespaced domain name',
      contract: () => domainsContract.get('/NS/Z_DEMO_DOMA'),
      method: 'GET',
      path: `${DOMAINS_BASE}/%2Fns%2Fz_demo_doma`,
    },
    {
      name: 'encodes a namespaced data element name',
      contract: () => dataelementsContract.get('/NS/Z_DEMO_DTEL'),
      method: 'GET',
      path: `${DATAELEMENTS_BASE}/%2Fns%2Fz_demo_dtel`,
    },
    {
      name: 'encodes a namespaced table type name',
      contract: () => tabletypesContract.get('/NS/Z_DEMO_TTYP'),
      method: 'GET',
      path: `${TABLETYPES_BASE}/%2Fns%2Fz_demo_ttyp`,
    },
    {
      name: 'encodes a namespaced enhancement implementation name',
      contract: () => enhoxhhContract.get('/NS/ZE_DEMO_ENH'),
      method: 'GET',
      path: `${ENHOXHH_BASE}/%2Fns%2Fze_demo_enh`,
    },
    {
      name: 'encodes a namespaced class name on the classrun endpoint',
      contract: () => classrunContract.post('/NS/CL_DEMO_APP'),
      method: 'POST',
      path: `${CLASSRUN_BASE}/%2Fns%2Fcl_demo_app`,
    },
    {
      name: 'encodes a namespaced name on the table settings endpoint',
      contract: () => tablesettingsContract.get('/NS/Z_DEMO_TABL'),
      method: 'GET',
      path: `${TABLESETTINGS_BASE}/%2Fns%2Fz_demo_tabl`,
    },
    {
      name: 'encodes a namespaced name exactly once on an explicit-nameTransform contract',
      contract: () => tablesContract.get('/NS/Z_DEMO_TABL'),
      method: 'GET',
      path: `/sap/bc/adt/ddic/tables/%2Fns%2Fz_demo_tabl`,
    },
  ];
}

describe('Namespaced object contract scenarios', () => {
  describe('Namespaced OO Classes', () => {
    const scenario = new NamespacedClassesScenario();
    for (const op of scenario.operations) {
      it(op.name, async () => {
        await checkContractOperation(op);
      });
    }
  });

  describe('Namespaced Repository Objects', () => {
    const scenario = new NamespacedRepositoryObjectsScenario();
    for (const op of scenario.operations) {
      it(op.name, async () => {
        await checkContractOperation(op);
      });
    }
  });
});
