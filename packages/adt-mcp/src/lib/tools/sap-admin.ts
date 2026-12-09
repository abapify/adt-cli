/**
 * Tool: sap_admin – opt-in partial administration facade.
 *
 * This slice intentionally covers only exact MCP session lifecycle control and
 * system-info/service-discovery reads, four read-only FLP queries, two read-only
 * STRUST inventory queries, two typed write-gated STRUST mutations, and one
 * typed external-side-effects-gated RFC invocation. It delegates every action
 * to the same operation implementation as the corresponding fine-grained tool.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  errorResult,
  executeDiscoveryRead,
  executeSystemInfoRead,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import { systemInfoReadInputShape } from './system-info';
import {
  facadeConnectionArgs,
  validateFacadeActionInput,
} from './facade-validation';
import {
  executeSessionConnect,
  executeSessionDisconnect,
} from './session-control-operations';
import {
  executeGetFlpTileRead,
  executeListFlpCatalogsRead,
  executeListFlpGroupsRead,
  executeListFlpTilesRead,
} from './flp-operations';
import {
  executeDeleteCertificateMutation,
  executeListCertificatesRead,
  executeListPsesRead,
  executeUploadCertificateMutation,
} from './certificate-operations';
import { executeRfcCall } from './rfc-operations';

export const SAP_ADMIN_ACTIONS = [
  'connect',
  'disconnect',
  'system_info',
  'discovery',
  'flp_list_catalogs',
  'flp_list_groups',
  'flp_list_tiles',
  'flp_get_tile',
  'certificates_list_pses',
  'certificates_list',
  'certificates_upload',
  'certificates_delete',
  'rfc',
] as const;

export type SapAdminAction = (typeof SAP_ADMIN_ACTIONS)[number];

const ADMIN_CONNECTION_INPUT_SHAPE = {
  destination: z.string().optional(),
  baseUrl: sessionOrConnectionShape.baseUrl,
  client: sessionOrConnectionShape.client,
  username: sessionOrConnectionShape.username,
  password: sessionOrConnectionShape.password,
  systemId: sessionOrConnectionShape.systemId,
} as const;

const ADMIN_ACTION_INPUT_SCHEMAS = {
  connect: z.looseObject(ADMIN_CONNECTION_INPUT_SHAPE),
  disconnect: z.looseObject({
    destination: z.string().optional(),
  }),
  system_info: z.looseObject({
    scope: systemInfoReadInputShape.scope,
  }),
  discovery: z.looseObject({
    filter: z.string().optional(),
  }),
  flp_list_catalogs: z.looseObject(ADMIN_CONNECTION_INPUT_SHAPE),
  flp_list_groups: z.looseObject(ADMIN_CONNECTION_INPUT_SHAPE),
  flp_list_tiles: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    catalogId: z.string().min(1).optional(),
  }),
  flp_get_tile: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    tileId: z.string().min(1),
  }),
  certificates_list_pses: z.looseObject(ADMIN_CONNECTION_INPUT_SHAPE),
  certificates_list: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    context: z.string().min(1),
    applic: z.string().min(1),
  }),
  certificates_upload: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    context: z.string().min(1),
    applic: z.string().min(1),
    pem: z.string().min(1),
  }),
  certificates_delete: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    context: z.string().min(1),
    applic: z.string().min(1),
    certId: z.string().min(1),
  }),
  rfc: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    functionModule: z.string().min(1),
    parameters: z.record(z.string(), z.unknown()).optional(),
  }),
} as const;

const ADMIN_ROUTING_FIELDS = [
  'action',
  'destination',
  'baseUrl',
  'client',
  'username',
  'password',
  'systemId',
] as const;

const ADMIN_ACTION_ALLOWED_FIELDS: Record<SapAdminAction, readonly string[]> = {
  connect: ADMIN_ROUTING_FIELDS,
  disconnect: ['action', 'destination'],
  system_info: [...ADMIN_ROUTING_FIELDS, 'scope'],
  discovery: [...ADMIN_ROUTING_FIELDS, 'filter'],
  flp_list_catalogs: ADMIN_ROUTING_FIELDS,
  flp_list_groups: ADMIN_ROUTING_FIELDS,
  flp_list_tiles: [...ADMIN_ROUTING_FIELDS, 'catalogId'],
  flp_get_tile: [...ADMIN_ROUTING_FIELDS, 'tileId'],
  certificates_list_pses: ADMIN_ROUTING_FIELDS,
  certificates_list: [...ADMIN_ROUTING_FIELDS, 'context', 'applic'],
  certificates_upload: [...ADMIN_ROUTING_FIELDS, 'context', 'applic', 'pem'],
  certificates_delete: [...ADMIN_ROUTING_FIELDS, 'context', 'applic', 'certId'],
  rfc: [...ADMIN_ROUTING_FIELDS, 'functionModule', 'parameters'],
};

const ADMIN_SYSTEM_DISCOVERY_FIELDS = ['scope', 'filter'] as const;
const ADMIN_FLP_INPUT_FIELDS = ['catalogId', 'tileId'] as const;
const ADMIN_CERTIFICATE_INPUT_FIELDS = ['context', 'applic'] as const;
const ADMIN_CERTIFICATE_MUTATION_FIELDS = ['certId', 'pem'] as const;
const ADMIN_RFC_INPUT_FIELDS = ['functionModule', 'parameters'] as const;
const ADMIN_RAW_URI_FIELDS = ['objectUri', 'objectUris'] as const;

const ADMIN_ACTION_IRRELEVANT_FIELDS: Record<
  SapAdminAction,
  readonly string[]
> = {
  connect: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  disconnect: [
    'baseUrl',
    'client',
    'username',
    'password',
    'systemId',
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  system_info: [
    'filter',
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  discovery: [
    'scope',
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  flp_list_catalogs: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  flp_list_groups: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  flp_list_tiles: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    'tileId',
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  flp_get_tile: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    'catalogId',
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  certificates_list_pses: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  certificates_list: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  certificates_upload: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    'certId',
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  certificates_delete: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    'pem',
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  rfc: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
};

function validateAdminActionInput<Schema extends z.ZodType>(
  action: SapAdminAction,
  schema: Schema,
  args: unknown,
) {
  return validateFacadeActionInput({
    toolName: 'sap_admin',
    action,
    schema,
    args,
    irrelevantFields: ADMIN_ACTION_IRRELEVANT_FIELDS[action],
    allowedFields: ADMIN_ACTION_ALLOWED_FIELDS[action],
  });
}

type AdminActionArgs = Record<string, unknown> & {
  action: SapAdminAction;
};

type AdminActionExecutor<Schema extends z.ZodType> = (
  ctx: ToolContext,
  args: AdminActionArgs,
  extra: ToolExtra,
  input: z.output<Schema>,
) => Promise<TextToolResult>;

/**
 * Shared validation seam for facade actions. The public dispatch below stays
 * explicit and static; this helper only removes repeated validation plumbing.
 */
function createAdminAction<Schema extends z.ZodType>(
  action: SapAdminAction,
  schema: Schema,
  execute: AdminActionExecutor<Schema>,
) {
  return async (
    ctx: ToolContext,
    args: AdminActionArgs,
    extra: ToolExtra,
  ): Promise<TextToolResult> => {
    const validated = validateAdminActionInput(action, schema, args);
    if (!validated.ok) return validated.result;
    return execute(ctx, args, extra, validated.input);
  };
}

const executeAdminConnect = createAdminAction(
  'connect',
  ADMIN_ACTION_INPUT_SCHEMAS.connect,
  (ctx, args, extra) =>
    executeSessionConnect(ctx, facadeConnectionArgs(args), extra),
);

const executeAdminDisconnect = createAdminAction(
  'disconnect',
  ADMIN_ACTION_INPUT_SCHEMAS.disconnect,
  (ctx, args, extra) =>
    executeSessionDisconnect(ctx, facadeConnectionArgs(args), extra),
);

const executeAdminSystemInfo = createAdminAction(
  'system_info',
  ADMIN_ACTION_INPUT_SCHEMAS.system_info,
  (ctx, args, extra, input) =>
    executeSystemInfoRead(
      ctx,
      {
        ...facadeConnectionArgs(args),
        ...(input.scope !== undefined ? { scope: input.scope } : {}),
      },
      extra,
    ),
);

const executeAdminDiscovery = createAdminAction(
  'discovery',
  ADMIN_ACTION_INPUT_SCHEMAS.discovery,
  (ctx, args, extra, input) =>
    executeDiscoveryRead(
      ctx,
      {
        ...facadeConnectionArgs(args),
        ...(input.filter !== undefined ? { filter: input.filter } : {}),
      },
      extra,
    ),
);

const executeAdminFlpListCatalogs = createAdminAction(
  'flp_list_catalogs',
  ADMIN_ACTION_INPUT_SCHEMAS.flp_list_catalogs,
  (ctx, args, extra) =>
    executeListFlpCatalogsRead(ctx, facadeConnectionArgs(args), extra),
);

const executeAdminFlpListGroups = createAdminAction(
  'flp_list_groups',
  ADMIN_ACTION_INPUT_SCHEMAS.flp_list_groups,
  (ctx, args, extra) =>
    executeListFlpGroupsRead(ctx, facadeConnectionArgs(args), extra),
);

const executeAdminFlpListTiles = createAdminAction(
  'flp_list_tiles',
  ADMIN_ACTION_INPUT_SCHEMAS.flp_list_tiles,
  (ctx, args, extra, input) =>
    executeListFlpTilesRead(
      ctx,
      {
        ...facadeConnectionArgs(args),
        ...(input.catalogId !== undefined
          ? { catalogId: input.catalogId }
          : {}),
      },
      extra,
    ),
);

const executeAdminFlpGetTile = createAdminAction(
  'flp_get_tile',
  ADMIN_ACTION_INPUT_SCHEMAS.flp_get_tile,
  (ctx, args, extra, input) =>
    executeGetFlpTileRead(
      ctx,
      { ...facadeConnectionArgs(args), tileId: input.tileId },
      extra,
    ),
);

const executeAdminCertificatesListPses = createAdminAction(
  'certificates_list_pses',
  ADMIN_ACTION_INPUT_SCHEMAS.certificates_list_pses,
  (ctx, args, extra) =>
    executeListPsesRead(ctx, facadeConnectionArgs(args), extra),
);

const executeAdminCertificatesList = createAdminAction(
  'certificates_list',
  ADMIN_ACTION_INPUT_SCHEMAS.certificates_list,
  (ctx, args, extra, input) =>
    executeListCertificatesRead(
      ctx,
      {
        ...facadeConnectionArgs(args),
        context: input.context,
        applic: input.applic,
      },
      extra,
    ),
);

const executeAdminCertificatesUpload = createAdminAction(
  'certificates_upload',
  ADMIN_ACTION_INPUT_SCHEMAS.certificates_upload,
  (ctx, args, extra, input) =>
    executeUploadCertificateMutation(
      ctx,
      {
        ...facadeConnectionArgs(args),
        context: input.context,
        applic: input.applic,
        pem: input.pem,
      },
      extra,
    ),
);

const executeAdminCertificatesDelete = createAdminAction(
  'certificates_delete',
  ADMIN_ACTION_INPUT_SCHEMAS.certificates_delete,
  (ctx, args, extra, input) =>
    executeDeleteCertificateMutation(
      ctx,
      {
        ...facadeConnectionArgs(args),
        context: input.context,
        applic: input.applic,
        certId: input.certId,
      },
      extra,
    ),
);

const executeAdminRfc = createAdminAction(
  'rfc',
  ADMIN_ACTION_INPUT_SCHEMAS.rfc,
  (ctx, args, extra, input) =>
    executeRfcCall(
      ctx,
      {
        ...facadeConnectionArgs(args),
        functionModule: input.functionModule,
        ...(input.parameters !== undefined
          ? { parameters: input.parameters }
          : {}),
      },
      extra,
    ),
);

async function executeAdminAction(
  ctx: ToolContext,
  args: AdminActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'connect':
      return executeAdminConnect(ctx, args, extra);
    case 'disconnect':
      return executeAdminDisconnect(ctx, args, extra);
    case 'system_info':
      return executeAdminSystemInfo(ctx, args, extra);
    case 'discovery':
      return executeAdminDiscovery(ctx, args, extra);
    case 'flp_list_catalogs':
      return executeAdminFlpListCatalogs(ctx, args, extra);
    case 'flp_list_groups':
      return executeAdminFlpListGroups(ctx, args, extra);
    case 'flp_list_tiles':
      return executeAdminFlpListTiles(ctx, args, extra);
    case 'flp_get_tile':
      return executeAdminFlpGetTile(ctx, args, extra);
    case 'certificates_list_pses':
      return executeAdminCertificatesListPses(ctx, args, extra);
    case 'certificates_list':
      return executeAdminCertificatesList(ctx, args, extra);
    case 'certificates_upload':
      return executeAdminCertificatesUpload(ctx, args, extra);
    case 'certificates_delete':
      return executeAdminCertificatesDelete(ctx, args, extra);
    case 'rfc':
      return executeAdminRfc(ctx, args, extra);
    default:
      return errorResult(`Unknown sap_admin action: ${String(args.action)}`);
  }
}

export function registerSapAdminTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.registerTool(
    'sap_admin',
    {
      description:
        'EXPERIMENTAL partial administration facade: manage MCP transport session lifecycle, inspect SAP system information, discover ADT services, read Fiori Launchpad catalogs/groups/tiles, read or mutate STRUST PSE/certificate inventory, or invoke one RFC function module through one explicit administration action. Only connect, disconnect, system_info, discovery, flp_list_catalogs, flp_list_groups, flp_list_tiles, flp_get_tile, certificates_list_pses, certificates_list, certificates_upload, certificates_delete, and rfc are implemented in this slice; gcts, coarse certificates dispatch, generic operation dispatch, and all other administration actions are not implemented. Certificate mutations and RFC invocation reuse the exact fine-grained operations and perform no confirmation, activation, or rollback.',
      inputSchema: z.strictObject({
        baseUrl: sessionOrConnectionShape.baseUrl.describe(
          'SAP system base URL. Accepted for connect/system_info/discovery/FLP/certificate/RFC routing; rejected by disconnect.',
        ),
        client: sessionOrConnectionShape.client.describe(
          'SAP client number. Accepted for connect/system_info/discovery/FLP/certificate/RFC routing; for rfc it is also the exact sap-client query override. Rejected by disconnect.',
        ),
        username: sessionOrConnectionShape.username.describe(
          'Username for basic auth. Accepted for connect/system_info/discovery/FLP/certificate/RFC routing; rejected by disconnect.',
        ),
        password: sessionOrConnectionShape.password.describe(
          'Password for basic auth. Accepted for connect/system_info/discovery/FLP/certificate/RFC routing; rejected by disconnect.',
        ),
        systemId: sessionOrConnectionShape.systemId.describe(
          'Logical system id. Accepted for connect/system_info/discovery/FLP/certificate/RFC routing; rejected by disconnect.',
        ),
        action: z
          .enum(SAP_ADMIN_ACTIONS)
          .describe(
            'Administration action to execute. This partial facade implements exactly connect, disconnect, system_info, discovery, flp_list_catalogs, flp_list_groups, flp_list_tiles, flp_get_tile, certificates_list_pses, certificates_list, certificates_upload, certificates_delete, and rfc.',
          ),
        scope: systemInfoReadInputShape.scope.describe(
          'Optional only for system_info: what to retrieve (default: both). Rejected by every other action.',
        ),
        filter: z
          .string()
          .optional()
          .describe(
            'Optional only for discovery: filter workspaces by title substring. Rejected by every other action.',
          ),
        catalogId: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Optional only for flp_list_tiles: non-empty catalog id selecting catalog-bound tiles. Empty strings are rejected as facade validation hardening; rejected by every other action.',
          ),
        tileId: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is flp_get_tile. Full CHIP id. Rejected by every other action.',
          ),
        context: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is certificates_list, certificates_upload, or certificates_delete. STRUST PSE context (for example SSLC). Rejected by every other action, including certificates_list_pses.',
          ),
        applic: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is certificates_list, certificates_upload, or certificates_delete. STRUST PSE application (for example DFAULT). Rejected by every other action, including certificates_list_pses.',
          ),
        pem: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is certificates_upload. PEM-encoded certificate text. Never copied into write-safety or audit evidence. Rejected by every other action.',
          ),
        certId: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is certificates_delete. Certificate id. Rejected by every other action.',
          ),
        functionModule: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is rfc. RFC function module name. This non-empty requirement is facade-only validation hardening because fine-grained call_rfc only requires a string. Rejected by every other action.',
          ),
        parameters: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            'Optional only for rfc: object-valued flat RFC parameter map. Malformed non-object values are rejected before client resolution. RFC payload values are never copied into write-safety or audit evidence. Rejected by every other action.',
          ),
        objectUri: z.never().optional(),
        objectUris: z.never().optional(),
      }),
    },
    async (args, extra) =>
      executeAdminAction(
        ctx,
        args as Record<string, unknown> & { action: SapAdminAction },
        extra ?? {},
      ),
  );
}
