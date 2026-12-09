/**
 * Tool: sap_admin – opt-in partial administration facade.
 *
 * This slice intentionally covers only exact MCP session lifecycle control and
 * system-info/service-discovery reads, four read-only FLP queries, two read-only
 * STRUST inventory queries, two typed write-gated STRUST mutations, one typed
 * external-side-effects-gated RFC invocation, six typed read-only gCTS
 * queries, two typed write-gated gCTS config mutations, and three typed
 * transport-mutation-gated gCTS branch mutations, one typed
 * destructive-delete-gated gCTS branch delete, three typed
 * transport-mutation-gated gCTS repository mutations, one typed
 * destructive-delete-gated gCTS repository delete, and two typed
 * external-side-effects-gated gCTS push/commit mutations. It delegates every action to the
 * same operation implementation as the corresponding fine-grained tool.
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
import {
  executeGctsCheckoutBranch,
  executeGctsCloneRepo,
  executeGctsCommit,
  executeGctsConfig,
  executeGctsCreateBranch,
  executeGctsCreateRepo,
  executeGctsDeleteBranch,
  executeGctsDeleteRepo,
  executeGctsGetRepoRead,
  executeGctsListBranchesRead,
  executeGctsListReposRead,
  executeGctsLogRead,
  executeGctsPull,
  executeGctsPush,
  executeGctsSwitchBranch,
} from './gcts-operations';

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
  'gcts_list_repos',
  'gcts_get_repo',
  'gcts_list_branches',
  'gcts_log',
  'gcts_config_get',
  'gcts_config_list',
  'gcts_config_set',
  'gcts_config_unset',
  'gcts_create_branch',
  'gcts_checkout_branch',
  'gcts_switch_branch',
  'gcts_create_repo',
  'gcts_clone_repo',
  'gcts_delete_repo',
  'gcts_pull',
  'gcts_commit',
  'gcts_push',
  'gcts_delete_branch',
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
  gcts_list_repos: z.looseObject(ADMIN_CONNECTION_INPUT_SHAPE),
  gcts_get_repo: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
  }),
  gcts_list_branches: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
  }),
  gcts_log: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
  }),
  gcts_config_get: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
    key: z.string().min(1),
  }),
  gcts_config_list: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
  }),
  gcts_config_set: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
    key: z.string().min(1),
    value: z.string().min(1),
  }),
  gcts_config_unset: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
    key: z.string().min(1),
  }),
  gcts_create_branch: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
    name: z.string().min(1),
    localOnly: z.boolean().optional(),
    symbolic: z.boolean().optional(),
    peeled: z.boolean().optional(),
  }),
  gcts_checkout_branch: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
    branch: z.string().min(1),
    currentBranch: z.string().min(1).optional(),
  }),
  gcts_switch_branch: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
    target: z.string().min(1),
    currentBranch: z.string().min(1).optional(),
  }),
  gcts_create_repo: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
    url: z.string().min(1),
    vsid: z.string().min(1).optional(),
    startingFolder: z.string().min(1).optional(),
    vcsToken: z.string().min(1).optional(),
    role: z.enum(['SOURCE', 'TARGET']).optional(),
    type: z.enum(['GITHUB', 'GIT']).optional(),
  }),
  gcts_clone_repo: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
  }),
  gcts_delete_repo: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
  }),
  gcts_pull: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
  }),
  gcts_commit: z
    .looseObject({
      ...ADMIN_CONNECTION_INPUT_SHAPE,
      rid: z.string().min(1),
      message: z.string().min(1).optional(),
      description: z.string().min(1).optional(),
      corrnr: z.string().min(1).optional(),
      devc: z.string().min(1).optional(),
    })
    .refine(
      (input) => !(input.corrnr !== undefined && input.devc !== undefined),
      {
        message: 'corrnr and devc are mutually exclusive',
        path: ['devc'],
      },
    ),
  gcts_push: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
  }),
  gcts_delete_branch: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    rid: z.string().min(1),
    name: z.string().min(1),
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
  gcts_list_repos: ADMIN_ROUTING_FIELDS,
  gcts_get_repo: [...ADMIN_ROUTING_FIELDS, 'rid'],
  gcts_list_branches: [...ADMIN_ROUTING_FIELDS, 'rid'],
  gcts_log: [...ADMIN_ROUTING_FIELDS, 'rid'],
  gcts_config_get: [...ADMIN_ROUTING_FIELDS, 'rid', 'key'],
  gcts_config_list: [...ADMIN_ROUTING_FIELDS, 'rid'],
  gcts_config_set: [...ADMIN_ROUTING_FIELDS, 'rid', 'key', 'value'],
  gcts_config_unset: [...ADMIN_ROUTING_FIELDS, 'rid', 'key'],
  gcts_create_branch: [
    ...ADMIN_ROUTING_FIELDS,
    'rid',
    'name',
    'localOnly',
    'symbolic',
    'peeled',
  ],
  gcts_checkout_branch: [
    ...ADMIN_ROUTING_FIELDS,
    'rid',
    'branch',
    'currentBranch',
  ],
  gcts_switch_branch: [
    ...ADMIN_ROUTING_FIELDS,
    'rid',
    'target',
    'currentBranch',
  ],
  gcts_create_repo: [
    ...ADMIN_ROUTING_FIELDS,
    'rid',
    'url',
    'vsid',
    'startingFolder',
    'vcsToken',
    'role',
    'type',
  ],
  gcts_clone_repo: [...ADMIN_ROUTING_FIELDS, 'rid'],
  gcts_delete_repo: [...ADMIN_ROUTING_FIELDS, 'rid'],
  gcts_pull: [...ADMIN_ROUTING_FIELDS, 'rid'],
  gcts_commit: [
    ...ADMIN_ROUTING_FIELDS,
    'rid',
    'message',
    'description',
    'corrnr',
    'devc',
  ],
  gcts_push: [...ADMIN_ROUTING_FIELDS, 'rid'],
  gcts_delete_branch: [...ADMIN_ROUTING_FIELDS, 'rid', 'name'],
};

const ADMIN_SYSTEM_DISCOVERY_FIELDS = ['scope', 'filter'] as const;
const ADMIN_FLP_INPUT_FIELDS = ['catalogId', 'tileId'] as const;
const ADMIN_CERTIFICATE_INPUT_FIELDS = ['context', 'applic'] as const;
const ADMIN_CERTIFICATE_MUTATION_FIELDS = ['certId', 'pem'] as const;
const ADMIN_RFC_INPUT_FIELDS = ['functionModule', 'parameters'] as const;
const ADMIN_GCTS_BRANCH_INPUT_FIELDS = [
  'name',
  'branch',
  'target',
  'currentBranch',
  'localOnly',
  'symbolic',
  'peeled',
] as const;
const ADMIN_GCTS_REPOSITORY_INPUT_FIELDS = [
  'url',
  'vsid',
  'role',
  'type',
  'startingFolder',
  'vcsToken',
] as const;
const ADMIN_GCTS_COMMIT_INPUT_FIELDS = [
  'message',
  'description',
  'corrnr',
  'devc',
] as const;
const ADMIN_GCTS_NON_RID_INPUT_FIELDS = [
  'key',
  'value',
  ...ADMIN_GCTS_BRANCH_INPUT_FIELDS,
] as const;
const ADMIN_GCTS_INPUT_FIELDS = [
  'rid',
  ...ADMIN_GCTS_NON_RID_INPUT_FIELDS,
  ...ADMIN_GCTS_REPOSITORY_INPUT_FIELDS,
  ...ADMIN_GCTS_COMMIT_INPUT_FIELDS,
] as const;
const ADMIN_GCTS_COMMIT_IRRELEVANT_FIELDS = [
  ...ADMIN_GCTS_NON_RID_INPUT_FIELDS,
  ...ADMIN_GCTS_REPOSITORY_INPUT_FIELDS,
] as const;
const ADMIN_GCTS_CREATE_BRANCH_IRRELEVANT_FIELDS = [
  'key',
  'value',
  'branch',
  'target',
  'currentBranch',
  ...ADMIN_GCTS_REPOSITORY_INPUT_FIELDS,
  ...ADMIN_GCTS_COMMIT_INPUT_FIELDS,
] as const;
const ADMIN_GCTS_DELETE_BRANCH_IRRELEVANT_FIELDS = [
  ...ADMIN_GCTS_CREATE_BRANCH_IRRELEVANT_FIELDS,
  'localOnly',
  'symbolic',
  'peeled',
] as const;
const ADMIN_GCTS_CHECKOUT_BRANCH_IRRELEVANT_FIELDS = [
  'key',
  'value',
  'name',
  'target',
  'localOnly',
  'symbolic',
  'peeled',
  ...ADMIN_GCTS_REPOSITORY_INPUT_FIELDS,
  ...ADMIN_GCTS_COMMIT_INPUT_FIELDS,
] as const;
const ADMIN_GCTS_SWITCH_BRANCH_IRRELEVANT_FIELDS = [
  'key',
  'value',
  'name',
  'branch',
  'localOnly',
  'symbolic',
  'peeled',
  ...ADMIN_GCTS_REPOSITORY_INPUT_FIELDS,
  ...ADMIN_GCTS_COMMIT_INPUT_FIELDS,
] as const;
const ADMIN_GCTS_REPOSITORY_MUTATION_IRRELEVANT_FIELDS = [
  ...ADMIN_GCTS_NON_RID_INPUT_FIELDS,
  ...ADMIN_GCTS_REPOSITORY_INPUT_FIELDS,
  ...ADMIN_GCTS_COMMIT_INPUT_FIELDS,
] as const;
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
    ...ADMIN_GCTS_INPUT_FIELDS,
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
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  system_info: [
    'filter',
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  discovery: [
    'scope',
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  flp_list_catalogs: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  flp_list_groups: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  flp_list_tiles: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    'tileId',
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  flp_get_tile: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    'catalogId',
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  certificates_list_pses: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  certificates_list: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  certificates_upload: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    'certId',
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  certificates_delete: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    'pem',
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  rfc: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_list_repos: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_get_repo: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_NON_RID_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_list_branches: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_NON_RID_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_log: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_NON_RID_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_config_get: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    'value',
    ...ADMIN_GCTS_BRANCH_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_config_list: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    'key',
    'value',
    ...ADMIN_GCTS_BRANCH_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_config_set: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_BRANCH_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_config_unset: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    'value',
    ...ADMIN_GCTS_BRANCH_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_create_branch: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_CREATE_BRANCH_IRRELEVANT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_checkout_branch: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_CHECKOUT_BRANCH_IRRELEVANT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_switch_branch: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_SWITCH_BRANCH_IRRELEVANT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_create_repo: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_NON_RID_INPUT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_clone_repo: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_REPOSITORY_MUTATION_IRRELEVANT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_delete_repo: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_REPOSITORY_MUTATION_IRRELEVANT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_pull: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_REPOSITORY_MUTATION_IRRELEVANT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_commit: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_COMMIT_IRRELEVANT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_push: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_REPOSITORY_MUTATION_IRRELEVANT_FIELDS,
    ...ADMIN_RAW_URI_FIELDS,
  ],
  gcts_delete_branch: [
    ...ADMIN_SYSTEM_DISCOVERY_FIELDS,
    ...ADMIN_FLP_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_INPUT_FIELDS,
    ...ADMIN_CERTIFICATE_MUTATION_FIELDS,
    ...ADMIN_RFC_INPUT_FIELDS,
    ...ADMIN_GCTS_DELETE_BRANCH_IRRELEVANT_FIELDS,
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

const executeAdminGctsListRepos = createAdminAction(
  'gcts_list_repos',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_list_repos,
  (ctx, args, extra) =>
    executeGctsListReposRead(ctx, facadeConnectionArgs(args), extra),
);

const executeAdminGctsGetRepo = createAdminAction(
  'gcts_get_repo',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_get_repo,
  (ctx, args, extra, input) =>
    executeGctsGetRepoRead(
      ctx,
      { ...facadeConnectionArgs(args), rid: input.rid },
      extra,
    ),
);

const executeAdminGctsListBranches = createAdminAction(
  'gcts_list_branches',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_list_branches,
  (ctx, args, extra, input) =>
    executeGctsListBranchesRead(
      ctx,
      { ...facadeConnectionArgs(args), rid: input.rid },
      extra,
    ),
);

const executeAdminGctsLog = createAdminAction(
  'gcts_log',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_log,
  (ctx, args, extra, input) =>
    executeGctsLogRead(
      ctx,
      { ...facadeConnectionArgs(args), rid: input.rid },
      extra,
    ),
);

const executeAdminGctsConfigGet = createAdminAction(
  'gcts_config_get',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_config_get,
  (ctx, args, extra, input) =>
    executeGctsConfig(
      ctx,
      {
        ...facadeConnectionArgs(args),
        rid: input.rid,
        key: input.key,
        action: 'get',
      },
      extra,
    ),
);

const executeAdminGctsConfigList = createAdminAction(
  'gcts_config_list',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_config_list,
  (ctx, args, extra, input) =>
    executeGctsConfig(
      ctx,
      {
        ...facadeConnectionArgs(args),
        rid: input.rid,
        action: 'list',
      },
      extra,
    ),
);

const executeAdminGctsConfigSet = createAdminAction(
  'gcts_config_set',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_config_set,
  (ctx, args, extra, input) =>
    executeGctsConfig(
      ctx,
      {
        ...facadeConnectionArgs(args),
        rid: input.rid,
        key: input.key,
        value: input.value,
        action: 'set',
      },
      extra,
    ),
);

const executeAdminGctsConfigUnset = createAdminAction(
  'gcts_config_unset',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_config_unset,
  (ctx, args, extra, input) =>
    executeGctsConfig(
      ctx,
      {
        ...facadeConnectionArgs(args),
        rid: input.rid,
        key: input.key,
        action: 'unset',
      },
      extra,
    ),
);

const executeAdminGctsCreateBranch = createAdminAction(
  'gcts_create_branch',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_create_branch,
  (ctx, args, extra, input) =>
    executeGctsCreateBranch(
      ctx,
      {
        ...facadeConnectionArgs(args),
        rid: input.rid,
        name: input.name,
        ...(input.localOnly !== undefined
          ? { localOnly: input.localOnly }
          : {}),
        ...(input.symbolic !== undefined ? { symbolic: input.symbolic } : {}),
        ...(input.peeled !== undefined ? { peeled: input.peeled } : {}),
      },
      extra,
    ),
);

const executeAdminGctsCheckoutBranch = createAdminAction(
  'gcts_checkout_branch',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_checkout_branch,
  (ctx, args, extra, input) =>
    executeGctsCheckoutBranch(
      ctx,
      {
        ...facadeConnectionArgs(args),
        rid: input.rid,
        branch: input.branch,
        ...(input.currentBranch !== undefined
          ? { currentBranch: input.currentBranch }
          : {}),
      },
      extra,
    ),
);

const executeAdminGctsSwitchBranch = createAdminAction(
  'gcts_switch_branch',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_switch_branch,
  (ctx, args, extra, input) =>
    executeGctsSwitchBranch(
      ctx,
      {
        ...facadeConnectionArgs(args),
        rid: input.rid,
        target: input.target,
        ...(input.currentBranch !== undefined
          ? { currentBranch: input.currentBranch }
          : {}),
      },
      extra,
    ),
);

const executeAdminGctsCreateRepo = createAdminAction(
  'gcts_create_repo',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_create_repo,
  (ctx, args, extra, input) =>
    executeGctsCreateRepo(
      ctx,
      {
        ...facadeConnectionArgs(args),
        rid: input.rid,
        url: input.url,
        ...(input.vsid !== undefined ? { vsid: input.vsid } : {}),
        ...(input.startingFolder !== undefined
          ? { startingFolder: input.startingFolder }
          : {}),
        ...(input.vcsToken !== undefined ? { vcsToken: input.vcsToken } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
      },
      extra,
    ),
);

const executeAdminGctsCloneRepo = createAdminAction(
  'gcts_clone_repo',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_clone_repo,
  (ctx, args, extra, input) =>
    executeGctsCloneRepo(
      ctx,
      { ...facadeConnectionArgs(args), rid: input.rid },
      extra,
    ),
);

const executeAdminGctsDeleteRepo = createAdminAction(
  'gcts_delete_repo',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_delete_repo,
  (ctx, args, extra, input) =>
    executeGctsDeleteRepo(
      ctx,
      { ...facadeConnectionArgs(args), rid: input.rid },
      extra,
    ),
);

const executeAdminGctsPull = createAdminAction(
  'gcts_pull',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_pull,
  (ctx, args, extra, input) =>
    executeGctsPull(
      ctx,
      { ...facadeConnectionArgs(args), rid: input.rid },
      extra,
    ),
);

const executeAdminGctsCommit = createAdminAction(
  'gcts_commit',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_commit,
  (ctx, args, extra, input) =>
    executeGctsCommit(
      ctx,
      {
        ...facadeConnectionArgs(args),
        rid: input.rid,
        ...(input.message !== undefined ? { message: input.message } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.corrnr !== undefined ? { corrnr: input.corrnr } : {}),
        ...(input.devc !== undefined ? { devc: input.devc } : {}),
      },
      extra,
    ),
);

const executeAdminGctsPush = createAdminAction(
  'gcts_push',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_push,
  (ctx, args, extra, input) =>
    executeGctsPush(
      ctx,
      { ...facadeConnectionArgs(args), rid: input.rid },
      extra,
    ),
);

const executeAdminGctsDeleteBranch = createAdminAction(
  'gcts_delete_branch',
  ADMIN_ACTION_INPUT_SCHEMAS.gcts_delete_branch,
  (ctx, args, extra, input) =>
    executeGctsDeleteBranch(
      ctx,
      { ...facadeConnectionArgs(args), rid: input.rid, name: input.name },
      extra,
    ),
);

async function executeAdminGctsAction(
  ctx: ToolContext,
  args: AdminActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'gcts_list_repos':
      return executeAdminGctsListRepos(ctx, args, extra);
    case 'gcts_get_repo':
      return executeAdminGctsGetRepo(ctx, args, extra);
    case 'gcts_list_branches':
      return executeAdminGctsListBranches(ctx, args, extra);
    case 'gcts_log':
      return executeAdminGctsLog(ctx, args, extra);
    case 'gcts_config_get':
      return executeAdminGctsConfigGet(ctx, args, extra);
    case 'gcts_config_list':
      return executeAdminGctsConfigList(ctx, args, extra);
    case 'gcts_config_set':
      return executeAdminGctsConfigSet(ctx, args, extra);
    case 'gcts_config_unset':
      return executeAdminGctsConfigUnset(ctx, args, extra);
    case 'gcts_create_branch':
      return executeAdminGctsCreateBranch(ctx, args, extra);
    case 'gcts_checkout_branch':
      return executeAdminGctsCheckoutBranch(ctx, args, extra);
    case 'gcts_switch_branch':
      return executeAdminGctsSwitchBranch(ctx, args, extra);
    case 'gcts_create_repo':
      return executeAdminGctsCreateRepo(ctx, args, extra);
    case 'gcts_clone_repo':
      return executeAdminGctsCloneRepo(ctx, args, extra);
    case 'gcts_delete_repo':
      return executeAdminGctsDeleteRepo(ctx, args, extra);
    case 'gcts_pull':
      return executeAdminGctsPull(ctx, args, extra);
    case 'gcts_commit':
      return executeAdminGctsCommit(ctx, args, extra);
    case 'gcts_push':
      return executeAdminGctsPush(ctx, args, extra);
    case 'gcts_delete_branch':
      return executeAdminGctsDeleteBranch(ctx, args, extra);
    default:
      return errorResult(`Unknown sap_admin action: ${String(args.action)}`);
  }
}

async function executeAdminAction(
  ctx: ToolContext,
  args: AdminActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  if (args.action.startsWith('gcts_')) {
    return executeAdminGctsAction(ctx, args, extra);
  }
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

const SAP_ADMIN_CONNECTION_SCHEMA_FIELDS = {
  baseUrl: sessionOrConnectionShape.baseUrl.describe(
    'SAP system base URL. Accepted for connect/system_info/discovery/FLP/certificate/RFC/gCTS routing; rejected by disconnect.',
  ),
  client: sessionOrConnectionShape.client.describe(
    'SAP client number. Accepted for connect/system_info/discovery/FLP/certificate/RFC/gCTS routing; for rfc it is also the exact sap-client query override. Rejected by disconnect.',
  ),
  username: sessionOrConnectionShape.username.describe(
    'Username for basic auth. Accepted for connect/system_info/discovery/FLP/certificate/RFC/gCTS routing; rejected by disconnect.',
  ),
  password: sessionOrConnectionShape.password.describe(
    'Password for basic auth. Accepted for connect/system_info/discovery/FLP/certificate/RFC/gCTS routing; rejected by disconnect.',
  ),
  systemId: sessionOrConnectionShape.systemId.describe(
    'Logical system id. Accepted for connect/system_info/discovery/FLP/certificate/RFC/gCTS routing; rejected by disconnect.',
  ),
  action: z
    .enum(SAP_ADMIN_ACTIONS)
    .describe(
      'Administration action to execute. This partial facade implements exactly connect, disconnect, system_info, discovery, flp_list_catalogs, flp_list_groups, flp_list_tiles, flp_get_tile, certificates_list_pses, certificates_list, certificates_upload, certificates_delete, rfc, gcts_list_repos, gcts_get_repo, gcts_list_branches, gcts_log, gcts_config_get, gcts_config_list, gcts_config_set, gcts_config_unset, gcts_create_branch, gcts_checkout_branch, gcts_switch_branch, gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, gcts_push, and gcts_delete_branch.',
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
};

const SAP_ADMIN_CERTIFICATE_RFC_SCHEMA_FIELDS = {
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
};

const SAP_ADMIN_GCTS_REPOSITORY_SCHEMA_FIELDS = {
  rid: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is gcts_get_repo, gcts_list_branches, gcts_log, gcts_config_get, gcts_config_list, gcts_config_set, gcts_config_unset, gcts_create_branch, gcts_checkout_branch, gcts_switch_branch, gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, gcts_push, or gcts_delete_branch. gCTS repository id. This non-empty requirement is facade-only validation hardening because the fine-grained schemas only require a string. Except for the exact gcts_commit package fallback documented on devc, it is ancillary-service routing input, not SAP object/package/transport policy evidence. Rejected by gcts_list_repos and every non-gCTS action.',
    ),
  url: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is gcts_create_repo. External Git URL for the gCTS repository. This non-empty requirement is facade-only validation hardening because the fine-grained schema only requires a string. It is ancillary-service invocation input, not SAP object/package/transport policy evidence. Rejected by every other action.',
    ),
  vsid: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional non-empty only for gcts_create_repo: virtual system id overriding the exact 6IT default. Empty strings are rejected as facade-only validation hardening because the fine-grained schema only requires a string when present. It is ancillary-service invocation input, not SAP object/package/transport policy evidence. Rejected by every other action.',
    ),
  startingFolder: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional non-empty only for gcts_create_repo: repository start directory included as VCS_TARGET_DIR config only when truthy. Empty strings are rejected as facade-only validation hardening because the fine-grained schema only requires a string when present. It is ancillary-service invocation input, not SAP object/package/transport policy evidence. Rejected by every other action.',
    ),
  vcsToken: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional non-empty only for gcts_create_repo: VCS authentication token included as CLIENT_VCS_AUTH_TOKEN config only when truthy. Empty strings are rejected as facade-only validation hardening because the fine-grained schema only requires a string when present. This secret-sensitive ancillary-service invocation input is never copied into write-safety or audit evidence. Rejected by every other action.',
    ),
  role: z
    .enum(['SOURCE', 'TARGET'])
    .optional()
    .describe(
      'Optional only for gcts_create_repo: repository role overriding the exact SOURCE default. Rejected by every other action.',
    ),
  type: z
    .enum(['GITHUB', 'GIT'])
    .optional()
    .describe(
      'Optional only for gcts_create_repo: repository type overriding the exact GITHUB default. Rejected by every other action.',
    ),
};

const SAP_ADMIN_GCTS_COMMIT_CONFIG_BRANCH_SCHEMA_FIELDS = {
  message: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional non-empty only for gcts_commit: exact commit message overriding the generated default. Empty strings are rejected as facade-only validation hardening because the fine-grained schema only requires a string when present. It is commit metadata, never copied into write-safety or audit input evidence. Rejected by every other action.',
    ),
  description: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional non-empty only for gcts_commit: long commit description included only when truthy. Empty strings are rejected as facade-only validation hardening because the fine-grained schema only requires a string when present. It is commit metadata, never copied into write-safety or audit input evidence. Rejected by every other action.',
    ),
  corrnr: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional non-empty only for gcts_commit: transport number committed as the exact TRANSPORT object. Mutually exclusive with devc; strict facade validation rejects calls supplying both before client resolution. Empty strings are rejected as facade-only validation hardening because the fine-grained schema only requires a string when present. It is exact transport policy evidence. Rejected by every other action.',
    ),
  devc: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional non-empty only for gcts_commit: ABAP package committed as FULL_PACKAGE when corrnr is absent; rid is the exact package fallback. Mutually exclusive with corrnr; strict facade validation rejects calls supplying both before client resolution. Empty strings are rejected as facade-only validation hardening because the fine-grained schema only requires a string when present. It is exact package policy evidence only when corrnr is absent. Rejected by every other action.',
    ),
  key: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is gcts_config_get, gcts_config_set, or gcts_config_unset. gCTS repository configuration key. This non-empty requirement is facade-only validation hardening because the fine-grained gcts_config schema only requires a string when key is present or checks missing values later. It is ancillary-service invocation input, not SAP object/package/transport policy evidence. Rejected by every other action, including gcts_config_list.',
    ),
  value: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is gcts_config_set and rejected by gcts_config_unset. gCTS repository configuration value. This non-empty requirement is facade-only validation hardening because the fine-grained gcts_config compatibility operation checks a missing or empty value later. It is ancillary-service invocation input, not SAP object/package/transport policy evidence, may be secret, and is never copied into write-safety or audit evidence. Rejected by every other action.',
    ),
  name: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is gcts_create_branch or gcts_delete_branch. gCTS branch name. This non-empty requirement is facade-only validation hardening because the fine-grained schema only requires a string. It is ancillary-service invocation input, not SAP object/package/transport policy evidence. Rejected by every other action.',
    ),
  branch: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is gcts_checkout_branch. Target branch for checkout. This non-empty requirement is facade-only validation hardening because the fine-grained schema only requires a string. It is ancillary-service invocation input, not SAP object/package/transport policy evidence. Rejected by every other action.',
    ),
  target: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional at the transport-schema level because the requirement is action-conditional; required non-empty when action is gcts_switch_branch. Target branch for switch. This non-empty requirement is facade-only validation hardening because the fine-grained schema only requires a string. It is ancillary-service invocation input, not SAP object/package/transport policy evidence. Rejected by every other action.',
    ),
  currentBranch: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Optional non-empty only for gcts_checkout_branch and gcts_switch_branch: current branch overriding repository auto-detection. Empty strings are rejected as facade-only validation hardening because fine-grained compatibility behavior treats empty currentBranch as absent. It is ancillary-service invocation input, not SAP object/package/transport policy evidence. Rejected by every other action.',
    ),
  localOnly: z
    .boolean()
    .optional()
    .describe(
      'Optional only for gcts_create_branch: create a local branch only. Rejected by every other action.',
    ),
  symbolic: z
    .boolean()
    .optional()
    .describe(
      'Optional only for gcts_create_branch: create a symbolic branch reference. Rejected by every other action.',
    ),
  peeled: z
    .boolean()
    .optional()
    .describe(
      'Optional only for gcts_create_branch: create a peeled branch reference. Rejected by every other action.',
    ),
};

const SAP_ADMIN_INPUT_SCHEMA = z.strictObject({
  ...SAP_ADMIN_CONNECTION_SCHEMA_FIELDS,
  ...SAP_ADMIN_CERTIFICATE_RFC_SCHEMA_FIELDS,
  ...SAP_ADMIN_GCTS_REPOSITORY_SCHEMA_FIELDS,
  ...SAP_ADMIN_GCTS_COMMIT_CONFIG_BRANCH_SCHEMA_FIELDS,
  objectUri: z.never().optional(),
  objectUris: z.never().optional(),
});

export function registerSapAdminTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.registerTool(
    'sap_admin',
    {
      description:
        'EXPERIMENTAL partial administration facade: manage MCP transport session lifecycle, inspect SAP system information, discover ADT services, read Fiori Launchpad catalogs/groups/tiles, read or mutate STRUST PSE/certificate inventory, invoke one RFC function module, run typed read-only gCTS queries, mutate gCTS repository configuration, mutate gCTS branches, create/clone/delete/pull/push gCTS repositories, commit gCTS repository state, or delete a gCTS branch through one explicit administration action. Only connect, disconnect, system_info, discovery, flp_list_catalogs, flp_list_groups, flp_list_tiles, flp_get_tile, certificates_list_pses, certificates_list, certificates_upload, certificates_delete, rfc, gcts_list_repos, gcts_get_repo, gcts_list_branches, gcts_log, gcts_config_get, gcts_config_list, gcts_config_set, gcts_config_unset, gcts_create_branch, gcts_checkout_branch, gcts_switch_branch, gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, gcts_push, and gcts_delete_branch are implemented in this slice; coarse gcts, coarse certificates dispatch, generic operation dispatch, unlisted mutating gCTS actions, and all other administration actions are not implemented and fail closed. Certificate mutations, RFC invocation, and typed gCTS actions reuse the exact fine-grained operations and perform no confirmation, activation, or rollback.',
      inputSchema: SAP_ADMIN_INPUT_SCHEMA,
    },
    async (args, extra) =>
      executeAdminAction(
        ctx,
        args as Record<string, unknown> & { action: SapAdminAction },
        extra ?? {},
      ),
  );
}
