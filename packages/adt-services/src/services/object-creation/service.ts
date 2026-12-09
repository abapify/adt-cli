/**
 * ABAP repository object creation via typed ADT contracts.
 *
 * Transport-agnostic service shared by the CLI-adjacent surfaces and the MCP
 * adapter (`create_object`, `clone_object`, and the opt-in `sap_write`
 * facade `create_object_with_source` composite).
 *
 * STATUS (parity note): the original intent of the consolidation PR was to
 * route object CRUD through @abapify/adk so every surface shares the exact
 * save/lock/ETag orchestration used by the CLI object commands. That refactor
 * is still blocked because ADK's full save flow (checkObjectExists +
 * metadata PUT + lock + ETag refresh + source PUT) requires many more
 * mock-server endpoints than currently exist. This service still uses the
 * typed contracts from @abapify/adt-client (schema-driven XML), which gets
 * most of the way to parity without the mock churn.
 *
 * Migrating to AdkClass.create / AdkProgram.create / AdkInterface.create
 * / AdkPackage.create remains blocked until the mock server gains coverage
 * for the full ADK save flow (see packages/adk/AGENTS.md). Do not claim the
 * ADK migration in evidence; this module is the exact pre-existing typed
 * contract behavior.
 */

import type { AdtClient } from '@abapify/adt-client';

export const CREATE_OBJECT_TYPES = [
  'PROG',
  'INCL',
  'CLAS',
  'INTF',
  'FUGR',
  'DEVC',
  'DOMA',
  'DTEL',
  'TABL',
  'STRUCT',
  'DDLS',
  'DCLS',
  'BDEF',
  'SRVD',
  'SRVB',
] as const;

/**
 * Object types whose creation shell is backed by a `/source/main` body and
 * are therefore valid targets of a create + full-source-write composite.
 * This is evidence from the creation dispatch in this module plus the shared source
 * write surface; it is not a claim about mock coverage for every type.
 */
export const SOURCE_BACKED_OBJECT_TYPES = [
  'PROG',
  'INCL',
  'CLAS',
  'INTF',
  'DDLS',
  'DCLS',
  'BDEF',
  'SRVD',
] as const;

export type CreateObjectType = (typeof CREATE_OBJECT_TYPES)[number];
export type SourceBackedObjectType =
  (typeof SOURCE_BACKED_OBJECT_TYPES)[number];

export interface CreateAdtObjectArgs {
  objectType: CreateObjectType;
  objectName: string;
  description: string;
  packageName?: string;
  transport?: string;
}

export function isCreateObjectType(type: string): type is CreateObjectType {
  return CREATE_OBJECT_TYPES.includes(type.toUpperCase() as CreateObjectType);
}

export function isSourceBackedObjectType(
  type: string,
): type is SourceBackedObjectType {
  return SOURCE_BACKED_OBJECT_TYPES.includes(
    type.toUpperCase() as SourceBackedObjectType,
  );
}

// The `as any` casts below are inherited verbatim from the pre-extraction MCP
// implementation: several typed contracts predate strict body typing, while the
// payload shapes are schema-verified. They are intentionally preserved so the
// extraction is behavior- and type-identical.

interface ObjectCreationContext {
  queryOptions: { corrNr?: string };
  commonFields: {
    name: string;
    description: string;
    language: string;
    masterLanguage: string;
    packageRef?: { uri: string };
  };
  objectName: string;
  description: string;
}

type CreateObjectHandler = (
  client: AdtClient,
  context: ObjectCreationContext,
) => Promise<void>;

const CREATE_OBJECT_CREATORS = new Map<CreateObjectType, CreateObjectHandler>([
  [
    'PROG',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.programs.programs.post(queryOptions, {
        abapProgram: { ...commonFields, type: 'PROG' },
      });
    },
  ],
  [
    'INCL',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.programs.includes.post(queryOptions, {
        abapInclude: { ...commonFields, type: 'PROG/I' },
      } as any);
    },
  ],
  [
    'CLAS',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.oo.classes.post(queryOptions, {
        abapClass: { ...commonFields, type: 'CLAS/OC' },
      });
    },
  ],
  [
    'INTF',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.oo.interfaces.post(queryOptions, {
        abapInterface: { ...commonFields, type: 'INTF/OI' },
      });
    },
  ],
  [
    'FUGR',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.functions.groups.post(queryOptions, {
        abapFunctionGroup: { ...commonFields, type: 'FUGR' },
      });
    },
  ],
  [
    'DEVC',
    async (client, { queryOptions, objectName, description }) => {
      await client.adt.packages.post(queryOptions, {
        package: {
          name: objectName,
          type: 'DEVC/K',
          description,
          language: 'EN',
          masterLanguage: 'EN',
          attributes: { packageType: 'development' },
          superPackage: {},
          extensionAlias: {},
          switch: {},
          applicationComponent: {},
          transport: {},
          translation: {},
          useAccesses: {},
          packageInterfaces: {},
          subPackages: {},
        },
      });
    },
  ],
  [
    'DOMA',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.ddic.domains.post(queryOptions, {
        domain: { ...commonFields, type: 'DOMA/DD' },
      } as any);
    },
  ],
  [
    'DTEL',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.ddic.dataelements.post(queryOptions, {
        wbobj: { ...commonFields, type: 'DTEL/DE' },
      } as any);
    },
  ],
  [
    'TABL',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.ddic.tables.post(queryOptions, {
        blueSource: { ...commonFields, type: 'TABL/DT' },
      } as any);
    },
  ],
  [
    'STRUCT',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.ddic.structures.post(queryOptions, {
        blueSource: { ...commonFields, type: 'TABL/DS' },
      } as any);
    },
  ],
  [
    'DDLS',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.ddic.ddl.sources.post(queryOptions, {
        source: { ...commonFields, type: 'DDLS/DF' },
      } as any);
    },
  ],
  [
    'DCLS',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.ddic.dcl.sources.post(queryOptions, {
        source: { ...commonFields, type: 'DCLS/DL' },
      } as any);
    },
  ],
  [
    'BDEF',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.bo.behaviordefinitions.post(queryOptions, {
        blueSource: { ...commonFields, type: 'BDEF/BDO' },
      } as any);
    },
  ],
  [
    'SRVD',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.ddic.srvd.sources.post(queryOptions, {
        source: { ...commonFields, type: 'SRVD/SRV' },
      } as any);
    },
  ],
  [
    'SRVB',
    async (client, { queryOptions, commonFields }) => {
      await client.adt.businessservices.bindings.post(queryOptions, {
        serviceBinding: { ...commonFields, type: 'SRVB/SVB' },
      } as any);
    },
  ],
]);

export async function createAdtObject(
  client: AdtClient,
  args: CreateAdtObjectArgs,
): Promise<void> {
  const packageRef = args.packageName
    ? { uri: `/sap/bc/adt/packages/${args.packageName.toUpperCase()}` }
    : undefined;
  const queryOptions = args.transport ? { corrNr: args.transport } : {};
  const commonFields = {
    name: args.objectName.toUpperCase(),
    description: args.description,
    language: 'EN',
    masterLanguage: 'EN',
    ...(packageRef ? { packageRef } : {}),
  };

  // Preserve the pre-extraction contract exactly: statically impossible
  // runtime types outside the declared union are ignored rather than remapped.
  const creator = CREATE_OBJECT_CREATORS.get(args.objectType);
  if (!creator) return;
  await creator(client, {
    queryOptions,
    commonFields,
    objectName: args.objectName.toUpperCase(),
    description: args.description,
  });
}
