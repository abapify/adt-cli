import { cli, mcp, ev } from './entry-utils';
import type { WriteSafetyInventoryEntry } from './types';

export const WRITE_SAFETY_GCTS_ENTRIES: readonly WriteSafetyInventoryEntry[] = [
  {
    id: 'sap.gcts.repository.create',
    title: 'Create a gCTS repository registration',
    riskClass: 'transport_mutation',
    mutationKind: 'create',
    surfaceBindings: [
      ...mcp(['gcts_create_repo']),
      ...mcp(['sap_admin'], 'gcts_create_repo'),
      ...cli(['gcts repo create']),
    ],
    objectRelevance: 'none',
    packageRelevance: 'none',
    transportRelevance: 'derived',
    sideEffects: ['sap_transport', 'external_git', 'external_network'],
    evidence: [
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsCreateRepoTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsCreateRepo',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsCreateRepo',
      ),
      ev(
        'plugin',
        'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
        'gctsCommand',
      ),
    ],
    confidence: 'source-backed',
    notes:
      'The sap_admin gcts_create_repo facade binding is an exact typed alias over the same shared repository-create operation and does not create a divergent identity. rid, url, vsid, role, type, startingFolder, and vcsToken are ancillary-service invocation input, not SAP object/package/transport policy evidence; vcsToken is secret-sensitive and is excluded from write-safety and audit input evidence.',
  },
  {
    id: 'sap.gcts.repository.clone',
    title: 'Clone a gCTS repository into SAP',
    riskClass: 'transport_mutation',
    mutationKind: 'repository_sync',
    surfaceBindings: [
      ...mcp(['gcts_clone_repo']),
      ...mcp(['sap_admin'], 'gcts_clone_repo'),
      ...cli(['gcts repo clone']),
    ],
    objectRelevance: 'none',
    packageRelevance: 'none',
    transportRelevance: 'derived',
    sideEffects: ['sap_transport', 'external_git', 'external_network'],
    evidence: [
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsCloneRepoTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsCloneRepo',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsCloneRepo',
      ),
      ev(
        'plugin',
        'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
        'gctsCommand',
      ),
    ],
    confidence: 'source-backed',
    notes:
      'The sap_admin gcts_clone_repo facade binding is an exact typed alias over the same shared repository-clone operation and does not create a divergent identity. rid is ancillary-service invocation input, not SAP object/package/transport policy evidence.',
  },
  {
    id: 'sap.gcts.repository.pull',
    title: 'Pull external Git content into a gCTS repository/SAP system',
    riskClass: 'transport_mutation',
    mutationKind: 'repository_sync',
    surfaceBindings: [
      ...mcp(['gcts_pull']),
      ...mcp(['sap_admin'], 'gcts_pull'),
      ...cli(['gcts repo pull']),
    ],
    objectRelevance: 'derived',
    packageRelevance: 'derived',
    transportRelevance: 'derived',
    sideEffects: [
      'sap_repository',
      'sap_transport',
      'external_git',
      'external_network',
    ],
    evidence: [
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsPullTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsPull',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsPull',
      ),
      ev(
        'plugin',
        'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
        'gctsCommand',
      ),
    ],
    confidence: 'source-backed',
    notes:
      'The sap_admin gcts_pull facade binding is an exact typed alias over the same shared repository-pull operation and does not create a divergent identity. rid is ancillary-service invocation input, not SAP object/package/transport policy evidence.',
  },
  {
    id: 'sap.gcts.repository.push',
    title: 'Push a gCTS repository to external Git',
    riskClass: 'external_side_effects',
    mutationKind: 'repository_sync',
    surfaceBindings: [
      ...mcp(['gcts_push']),
      ...mcp(['sap_admin'], 'gcts_push'),
      ...cli(['gcts repo push']),
    ],
    objectRelevance: 'none',
    packageRelevance: 'none',
    transportRelevance: 'derived',
    sideEffects: ['external_git', 'external_network'],
    evidence: [
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsPushTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsPush',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsPush',
      ),
      ev(
        'plugin',
        'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
        'gctsCommand',
      ),
    ],
    confidence: 'source-backed',
    notes:
      'The sap_admin gcts_push facade binding is an exact typed alias over the same shared repository-push operation and does not create a divergent identity. rid is ancillary-service invocation input, not SAP object/package/transport policy evidence.',
  },
  {
    id: 'sap.gcts.branch.write',
    title: 'Create, switch, or check out a gCTS branch',
    riskClass: 'transport_mutation',
    mutationKind: 'branch_mutation',
    surfaceBindings: [
      ...mcp([
        'gcts_create_branch',
        'gcts_checkout_branch',
        'gcts_switch_branch',
      ]),
      ...mcp(['sap_admin'], 'gcts_create_branch'),
      ...mcp(['sap_admin'], 'gcts_checkout_branch'),
      ...mcp(['sap_admin'], 'gcts_switch_branch'),
      ...cli([
        'gcts branch create',
        'gcts branch switch',
        'gcts repo checkout',
      ]),
    ],
    objectRelevance: 'none',
    packageRelevance: 'none',
    transportRelevance: 'derived',
    sideEffects: ['sap_transport', 'external_git', 'external_network'],
    evidence: [
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsCreateBranchTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsCheckoutBranchTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsSwitchBranchTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsCreateBranch',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsCheckoutBranch',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsSwitchBranch',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsCreateBranch',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsCheckoutBranch',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsSwitchBranch',
      ),
      ev(
        'plugin',
        'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
        'gctsCommand',
      ),
    ],
    confidence: 'source-backed',
    notes:
      'The sap_admin gcts_create_branch/gcts_checkout_branch/gcts_switch_branch facade bindings are exact typed aliases over the same shared branch operations and do not create a divergent identity. Repository ids, branch names, and currentBranch are ancillary-service invocation input, not SAP object/package/transport policy evidence; they are suppressed from write-safety selector and input evidence while audit recording remains active.',
  },
  {
    id: 'sap.gcts.branch.delete',
    title: 'Delete a gCTS branch',
    riskClass: 'destructive_delete',
    mutationKind: 'delete',
    surfaceBindings: [
      ...mcp(['gcts_delete_branch']),
      ...mcp(['sap_admin'], 'gcts_delete_branch'),
      ...cli(['gcts branch delete']),
    ],
    objectRelevance: 'none',
    packageRelevance: 'none',
    transportRelevance: 'derived',
    sideEffects: ['sap_transport', 'external_git'],
    evidence: [
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsDeleteBranchTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsDeleteBranch',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsDeleteBranch',
      ),
      ev(
        'plugin',
        'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
        'gctsCommand',
      ),
    ],
    confidence: 'source-backed',
    notes:
      'The sap_admin gcts_delete_branch facade binding is an exact typed alias over the same shared branch-delete operation and does not create a divergent identity. rid and branch name are ancillary-service invocation input, not SAP object/package/transport policy evidence.',
  },
  {
    id: 'sap.gcts.commit',
    title: 'Commit gCTS repository state',
    riskClass: 'external_side_effects',
    mutationKind: 'repository_sync',
    surfaceBindings: [
      ...mcp(['gcts_commit']),
      ...mcp(['sap_admin'], 'gcts_commit'),
      ...cli(['gcts commit']),
    ],
    objectRelevance: 'derived',
    packageRelevance: 'derived',
    transportRelevance: 'derived',
    sideEffects: ['sap_transport', 'external_git'],
    evidence: [
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsCommitTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsCommit',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsCommit',
      ),
      ev(
        'plugin',
        'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
        'gctsCommand',
      ),
    ],
    confidence: 'source-backed',
    notes:
      'The sap_admin gcts_commit facade binding is an exact typed alias over the same shared commit operation and does not create a divergent identity. corrnr is exact transport evidence; without corrnr the runtime target package evidence is devc ?? rid, and with corrnr package evidence remains absent. message and description are commit metadata and are never copied into write-safety or audit input evidence; branch/config/repository-create/pull fields are never evidence.',
  },
  {
    id: 'sap.gcts.repository.delete',
    title: 'Delete a gCTS repository registration',
    riskClass: 'destructive_delete',
    mutationKind: 'delete',
    surfaceBindings: [
      ...mcp(['gcts_delete_repo']),
      ...mcp(['sap_admin'], 'gcts_delete_repo'),
      ...cli(['gcts repo delete']),
    ],
    objectRelevance: 'none',
    packageRelevance: 'none',
    transportRelevance: 'derived',
    sideEffects: ['sap_transport', 'external_git'],
    evidence: [
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsDeleteRepoTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsDeleteRepo',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsDeleteRepo',
      ),
      ev(
        'plugin',
        'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
        'gctsCommand',
      ),
    ],
    confidence: 'source-backed',
    notes:
      'The sap_admin gcts_delete_repo facade binding is an exact typed alias over the same shared repository-delete operation and does not create a divergent identity. rid is ancillary-service invocation input, not SAP object/package/transport policy evidence.',
  },
  {
    id: 'sap.gcts.config.write',
    title: 'Set or unset gCTS repository configuration',
    riskClass: 'write',
    mutationKind: 'configure',
    surfaceBindings: [
      ...mcp(['gcts_config'], 'set'),
      ...mcp(['gcts_config'], 'unset'),
      ...mcp(['sap_admin'], 'gcts_config_set'),
      ...mcp(['sap_admin'], 'gcts_config_unset'),
      ...cli(['gcts config'], 'set'),
      ...cli(['gcts config'], 'unset'),
      ...cli(['gcts config'], 'delete'),
    ],
    objectRelevance: 'none',
    packageRelevance: 'none',
    transportRelevance: 'derived',
    sideEffects: ['sap_transport', 'external_git'],
    evidence: [
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
        'registerGctsConfigTool',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
        'executeGctsConfig',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsConfigSet',
      ),
      ev(
        'mcp',
        'packages/adt-mcp/src/lib/tools/sap-admin.ts',
        'executeAdminGctsConfigUnset',
      ),
      ev(
        'plugin',
        'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
        'gctsCommand',
      ),
    ],
    confidence: 'source-backed',
    notes:
      'The sap_admin gcts_config_set/gcts_config_unset facade bindings are exact typed aliases over the same shared mixed-action implementation and do not create a divergent identity. Repository ids, configuration keys, and configuration values are ancillary-service invocation input, not SAP object/package/transport policy evidence; configuration values may be secrets and are excluded from write-safety and audit input evidence.',
  },
];
