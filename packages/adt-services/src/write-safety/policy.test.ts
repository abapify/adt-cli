import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WRITE_SAFETY_POLICY,
  WRITE_SAFETY_POLICY_EVALUATOR_BOUNDARIES,
  WRITE_SAFETY_POLICY_SCHEMA_VERSION,
  WriteSafetyPolicyError,
  evaluateWriteSafetyPolicy,
  matchesWriteSafetyDenyAction,
  matchesWriteSafetyPackagePattern,
  parseWriteSafetyDenyAction,
  resolveWriteSafetyPolicy,
  type WriteSafetyOperationInvocation,
  type WriteSafetyPolicy,
} from './index';

const invocation = (
  operation: string,
  overrides: Partial<WriteSafetyOperationInvocation> = {},
): WriteSafetyOperationInvocation => ({
  surface: 'mcp',
  operation,
  ...overrides,
});

const writesEnabled: WriteSafetyPolicy = {
  readOnly: false,
  allowWrites: true,
};

const allRisksEnabled: WriteSafetyPolicy = {
  ...writesEnabled,
  allowActivation: true,
  allowTransportMutation: true,
  allowDestructiveDelete: true,
  allowExternalSideEffects: true,
};

describe('write-safety policy evaluator', () => {
  it('exposes a versioned safe default posture', () => {
    expect(WRITE_SAFETY_POLICY_EVALUATOR_BOUNDARIES.join(' ')).toContain(
      'Does not enforce decisions',
    );
    expect(WRITE_SAFETY_POLICY_EVALUATOR_BOUNDARIES.join(' ')).toContain(
      'SAP permissions',
    );

    expect(DEFAULT_WRITE_SAFETY_POLICY).toMatchObject({
      schemaVersion: WRITE_SAFETY_POLICY_SCHEMA_VERSION,
      readOnly: true,
      allowWrites: false,
      allowActivation: false,
      allowTransportMutation: false,
      allowDestructiveDelete: false,
      allowExternalSideEffects: false,
      unknownOperations: 'deny-unless-read-shaped',
    });

    const decision = evaluateWriteSafetyPolicy(invocation('update_source'));
    expect(decision).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_READ_ONLY_MODE',
      policyVersion: WRITE_SAFETY_POLICY_SCHEMA_VERSION,
      unknownOperation: false,
      mutationSuppressed: false,
    });
    expect(decision.effectiveRiskClasses).toEqual(['write']);
    expect(decision.matchedEntry?.id).toBe('sap.repository.object.write');
    expect(decision.matchedBinding).toMatchObject({
      surface: 'mcp',
      operation: 'update_source',
    });
  });

  it('allows sparse inventoried reads without applying write-only restrictions', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('get_source', {
        objectType: 'CLAS',
        packageName: 'APACKAGE',
        transportRequest: 'A0000000001',
      }),
      {
        allowObjectTypes: ['INTF'],
        allowPackagePatterns: ['Z*'],
        allowTransports: ['B0000000001'],
      },
    );
    expect(decision).toMatchObject({
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED_READ',
      unknownOperation: false,
    });
    expect(decision.effectiveRiskClasses).toEqual(['read']);
  });

  it('keeps read-only mode as a hard kill switch even when writes are enabled', () => {
    const decision = evaluateWriteSafetyPolicy(invocation('update_source'), {
      ...allRisksEnabled,
      readOnly: true,
    });
    expect(decision.reasonCode).toBe('WRITE_SAFETY_READ_ONLY_MODE');
  });

  it('requires the general write opt-in after read-only mode is disabled', () => {
    const decision = evaluateWriteSafetyPolicy(invocation('update_source'), {
      readOnly: false,
    });
    expect(decision).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_WRITES_NOT_ENABLED',
    });
  });

  it('allows a plain source write when writes are explicitly enabled', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('update_source'),
      writesEnabled,
    );
    expect(decision).toMatchObject({
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED',
    });
    expect(decision.effectiveRiskClasses).toEqual(['write']);
  });

  it('adds conditional activation risk only for boolean activate=true input', () => {
    const withActivation = evaluateWriteSafetyPolicy(
      invocation('update_source', { input: { activate: true } }),
      writesEnabled,
    );
    expect(withActivation.effectiveRiskClasses).toEqual([
      'write',
      'activation',
    ]);
    expect(withActivation.reasonCode).toBe(
      'WRITE_SAFETY_ACTIVATION_NOT_ENABLED',
    );

    const withoutActivation = evaluateWriteSafetyPolicy(
      invocation('update_source', { input: { activate: false } }),
      writesEnabled,
    );
    expect(withoutActivation.effectiveRiskClasses).toEqual(['write']);
    expect(withoutActivation.decision).toBe('allow');

    const stringInput = evaluateWriteSafetyPolicy(
      invocation('update_source', { input: { activate: 'true' } }),
      writesEnabled,
    );
    expect(stringInput.effectiveRiskClasses).toEqual(['write']);
  });

  it('gates direct activation operations independently', () => {
    const denied = evaluateWriteSafetyPolicy(
      invocation('activate_object'),
      writesEnabled,
    );
    expect(denied.reasonCode).toBe('WRITE_SAFETY_ACTIVATION_NOT_ENABLED');

    const allowed = evaluateWriteSafetyPolicy(invocation('activate_object'), {
      ...writesEnabled,
      allowActivation: true,
    });
    expect(allowed.decision).toBe('allow');
  });

  it('gates transport mutation independently', () => {
    const denied = evaluateWriteSafetyPolicy(
      invocation('cts_update_transport', { transportRequest: 'NPLK900001' }),
      writesEnabled,
    );
    expect(denied.reasonCode).toBe(
      'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    );

    const allowed = evaluateWriteSafetyPolicy(
      invocation('cts_update_transport', { transportRequest: 'NPLK900001' }),
      { ...writesEnabled, allowTransportMutation: true },
    );
    expect(allowed.decision).toBe('allow');
  });

  it('gates destructive deletion independently', () => {
    const denied = evaluateWriteSafetyPolicy(
      invocation('delete_object', { objectType: 'CLAS' }),
      writesEnabled,
    );
    expect(denied.reasonCode).toBe(
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );

    const allowed = evaluateWriteSafetyPolicy(
      invocation('delete_object', { objectType: 'CLAS' }),
      { ...writesEnabled, allowDestructiveDelete: true },
    );
    expect(allowed.decision).toBe('allow');
  });

  it('gates external execution and preserves dynamic REST as high risk', () => {
    const atcDenied = evaluateWriteSafetyPolicy(
      invocation('atc_run'),
      writesEnabled,
    );
    expect(atcDenied.reasonCode).toBe(
      'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
    );

    const dynamicFetch = evaluateWriteSafetyPolicy(
      invocation('fetch', { surface: 'cli' }),
      writesEnabled,
    );
    expect(dynamicFetch.effectiveRiskClasses).toEqual([
      'external_side_effects',
    ]);
    expect(dynamicFetch.inputDependent).toBe(true);
    expect(dynamicFetch.reasonCode).toBe(
      'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
    );
  });

  it('matches object types exactly after case normalization', () => {
    const base = invocation('update_source', { objectType: 'clas' });
    const denied = evaluateWriteSafetyPolicy(base, {
      ...writesEnabled,
      denyObjectTypes: ['CLAS'],
    });
    expect(denied.reasonCode).toBe('WRITE_SAFETY_OBJECT_TYPE_DENIED');

    const allowed = evaluateWriteSafetyPolicy(base, {
      ...writesEnabled,
      allowObjectTypes: ['CLAS'],
    });
    expect(allowed.decision).toBe('allow');

    const outsideAllowList = evaluateWriteSafetyPolicy(base, {
      ...writesEnabled,
      allowObjectTypes: ['INTF'],
    });
    expect(outsideAllowList.reasonCode).toBe(
      'WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED',
    );
  });

  it('makes object deny beat object allow', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('update_source', { objectType: 'CLAS' }),
      {
        ...writesEnabled,
        allowObjectTypes: ['CLAS'],
        denyObjectTypes: ['clas'],
      },
    );
    expect(decision).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_OBJECT_TYPE_DENIED',
    });
  });

  it.each([
    [
      invocation('update_source'),
      { denyObjectTypes: ['CLAS'] },
      'WRITE_SAFETY_OBJECT_TYPE_REQUIRED',
    ],
    [
      invocation('create_package', { objectType: 'DEVC' }),
      { denyPackagePatterns: ['Z*'] },
      'WRITE_SAFETY_PACKAGE_REQUIRED',
    ],
    [
      invocation('cts_update_transport'),
      { denyTransports: ['NPLK900001'], allowTransportMutation: true },
      'WRITE_SAFETY_TRANSPORT_REQUIRED',
    ],
  ] as const)(
    'fails closed when deny scope lacks evaluation context %#',
    (operation, restriction, reasonCode) => {
      const decision = evaluateWriteSafetyPolicy(operation, {
        ...writesEnabled,
        ...restriction,
      });
      expect(decision.reasonCode).toBe(reasonCode);
    },
  );

  it('fails closed when positive object scope lacks object context', () => {
    const decision = evaluateWriteSafetyPolicy(invocation('update_source'), {
      ...writesEnabled,
      allowObjectTypes: ['CLAS'],
    });
    expect(decision.reasonCode).toBe('WRITE_SAFETY_OBJECT_TYPE_REQUIRED');
  });

  it('supports exact and trailing-prefix package patterns deterministically', () => {
    expect(matchesWriteSafetyPackagePattern('Z*', 'zapp')).toBe(true);
    expect(matchesWriteSafetyPackagePattern('Z*', 'Z')).toBe(true);
    expect(matchesWriteSafetyPackagePattern('Z*', 'AZAPP')).toBe(false);
    expect(matchesWriteSafetyPackagePattern('ZAPP', 'zapp')).toBe(true);
    expect(matchesWriteSafetyPackagePattern('ZAPP', 'ZAPP2')).toBe(false);

    const wildcardAllowed = evaluateWriteSafetyPolicy(
      invocation('create_package', {
        objectType: 'DEVC',
        packageName: 'zapp',
      }),
      { ...writesEnabled, allowPackagePatterns: ['Z*'] },
    );
    expect(wildcardAllowed.decision).toBe('allow');

    const outside = evaluateWriteSafetyPolicy(
      invocation('create_package', {
        objectType: 'DEVC',
        packageName: 'AZAPP',
      }),
      { ...writesEnabled, allowPackagePatterns: ['Z*'] },
    );
    expect(outside.reasonCode).toBe('WRITE_SAFETY_PACKAGE_NOT_ALLOWED');
  });

  it('evaluates DEVC package scope as the created object, not an ignored parent input', () => {
    const parentOnlyAllow = evaluateWriteSafetyPolicy(
      invocation('create_object', {
        objectType: 'DEVC',
        objectName: 'ZNEW',
        packageName: 'ZPARENT',
      }),
      { ...writesEnabled, allowPackagePatterns: ['ZPARENT'] },
    );
    expect(parentOnlyAllow.reasonCode).toBe('WRITE_SAFETY_PACKAGE_NOT_ALLOWED');

    const createdPackageAllow = evaluateWriteSafetyPolicy(
      invocation('create_object', {
        objectType: 'DEVC',
        objectName: 'ZNEW',
        packageName: 'ZPARENT',
      }),
      { ...writesEnabled, allowPackagePatterns: ['ZNEW'] },
    );
    expect(createdPackageAllow.decision).toBe('allow');
  });

  it('makes package deny beat package allow', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('create_package', {
        objectType: 'DEVC',
        packageName: 'ZAPP',
      }),
      {
        ...writesEnabled,
        allowPackagePatterns: ['Z*'],
        denyPackagePatterns: ['zapp'],
      },
    );
    expect(decision.reasonCode).toBe('WRITE_SAFETY_PACKAGE_DENIED');
  });

  it('fails closed when positive package scope lacks package context', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('create_package', { objectType: 'DEVC' }),
      { ...writesEnabled, allowPackagePatterns: ['Z*'] },
    );
    expect(decision.reasonCode).toBe('WRITE_SAFETY_PACKAGE_REQUIRED');
  });

  it('rejects malformed package wildcard policy loudly', () => {
    for (const pattern of ['', '*', '*Z', 'Z*X', 'Z**']) {
      expect(() =>
        resolveWriteSafetyPolicy({ allowPackagePatterns: [pattern] }),
      ).toThrow(WriteSafetyPolicyError);
    }
  });

  it('enforces exact case-normalized transport restrictions', () => {
    const operation = invocation('cts_update_transport', {
      transportRequest: 'nplk900001',
    });
    const policy: WriteSafetyPolicy = {
      ...writesEnabled,
      allowTransportMutation: true,
      allowTransports: ['NPLK900001'],
    };
    expect(evaluateWriteSafetyPolicy(operation, policy).decision).toBe('allow');

    const denied = evaluateWriteSafetyPolicy(operation, {
      ...policy,
      denyTransports: ['nplk900001'],
    });
    expect(denied.reasonCode).toBe('WRITE_SAFETY_TRANSPORT_DENIED');

    const outside = evaluateWriteSafetyPolicy(
      invocation('cts_update_transport', { transportRequest: 'NPLK900002' }),
      policy,
    );
    expect(outside.reasonCode).toBe('WRITE_SAFETY_TRANSPORT_NOT_ALLOWED');
  });

  it('fails closed when positive transport scope lacks transport context', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('cts_update_transport'),
      {
        ...writesEnabled,
        allowTransportMutation: true,
        allowTransports: ['NPLK900001'],
      },
    );
    expect(decision.reasonCode).toBe('WRITE_SAFETY_TRANSPORT_REQUIRED');
  });

  it('fails closed for recursive transport-task effects beyond the parent request', () => {
    const policy: WriteSafetyPolicy = {
      ...writesEnabled,
      allowTransportMutation: true,
      allowTransports: ['NPLK900001'],
    };

    const releaseAll = evaluateWriteSafetyPolicy(
      invocation('cts_release_transport', {
        transportRequest: 'NPLK900001',
        input: { releaseAll: true },
      }),
      policy,
    );
    expect(releaseAll.reasonCode).toBe('WRITE_SAFETY_TRANSPORT_REQUIRED');

    const recursiveReassign = evaluateWriteSafetyPolicy(
      invocation('cts_reassign_transport', {
        transportRequest: 'NPLK900001',
        input: { recursive: true },
      }),
      policy,
    );
    expect(recursiveReassign.reasonCode).toBe(
      'WRITE_SAFETY_TRANSPORT_REQUIRED',
    );

    const nonRecursive = evaluateWriteSafetyPolicy(
      invocation('cts_reassign_transport', {
        transportRequest: 'NPLK900001',
        input: { recursive: false },
      }),
      policy,
    );
    expect(nonRecursive.decision).toBe('allow');
  });

  it('denies unknown mutating-shaped and ambiguous operations by default', () => {
    for (const operation of [
      'plugin_delete_everything',
      'plugin_frobnicate',
      'execute_query',
    ]) {
      const decision = evaluateWriteSafetyPolicy(invocation(operation));
      expect(decision).toMatchObject({
        decision: 'deny',
        reasonCode: 'WRITE_SAFETY_UNKNOWN_OPERATION_DENIED',
        unknownOperation: true,
      });
      expect(decision.matchedEntry).toBeUndefined();
    }
  });

  it('allows positive read-shaped unknown operations while marking them unknown', () => {
    for (const operation of ['get_type_info', 'discovery', 'grep_objects']) {
      const decision = evaluateWriteSafetyPolicy(invocation(operation));
      expect(decision).toMatchObject({
        decision: 'allow',
        reasonCode: 'WRITE_SAFETY_ALLOWED_UNKNOWN_READ_SHAPED',
        unknownOperation: true,
      });
      expect(decision.effectiveRiskClasses).toEqual(['read']);
    }
  });

  it('strictly denies every unknown operation when configured', () => {
    const decision = evaluateWriteSafetyPolicy(invocation('get_type_info'), {
      unknownOperations: 'deny',
    });
    expect(decision).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_UNKNOWN_OPERATION_DENIED',
      unknownOperation: true,
    });
  });

  it('uses exact mixed-action bindings', () => {
    const read = evaluateWriteSafetyPolicy(
      invocation('gcts_config', { action: 'get' }),
    );
    expect(read).toMatchObject({
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED_READ',
    });
    expect(read.matchedEntry?.id).toBe('control.read.gcts_config');
    expect(read.matchedBinding?.action).toBe('get');

    const write = evaluateWriteSafetyPolicy(
      invocation('gcts_config', { action: 'set' }),
    );
    expect(write.matchedEntry?.id).toBe('sap.gcts.config.write');
    expect(write.reasonCode).toBe('WRITE_SAFETY_READ_ONLY_MODE');

    const missingAction = evaluateWriteSafetyPolicy(invocation('gcts_config'));
    expect(missingAction).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_UNKNOWN_OPERATION_DENIED',
      unknownOperation: true,
    });
  });

  it('treats checkin dryRun=true as non-mutating input-suppressed behavior', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('checkin', { input: { dryRun: true, activate: true } }),
    );
    expect(decision).toMatchObject({
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED_READ',
      inputDependent: true,
      mutationSuppressed: true,
    });
    expect(decision.effectiveRiskClasses).toEqual(['read']);
  });

  it('replaces checkin activation risk with write when activate=false', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('checkin', { input: { activate: false } }),
      writesEnabled,
    );
    expect(decision).toMatchObject({
      decision: 'allow',
      inputDependent: true,
      mutationSuppressed: false,
    });
    expect(decision.effectiveRiskClasses).toEqual(['write']);

    const defaultActivation = evaluateWriteSafetyPolicy(
      invocation('checkin'),
      writesEnabled,
    );
    expect(defaultActivation.effectiveRiskClasses).toEqual(['activation']);
    expect(defaultActivation.reasonCode).toBe(
      'WRITE_SAFETY_ACTIVATION_NOT_ENABLED',
    );
  });

  it('does not treat dryRun string input as mutation suppression', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('checkin', { input: { dryRun: 'true' } }),
      writesEnabled,
    );
    expect(decision.mutationSuppressed).toBe(false);
    expect(decision.effectiveRiskClasses).toEqual(['activation']);
  });

  it('rejects null and non-object runtime policy input loudly', () => {
    for (const policy of [null, [], 'unsafe']) {
      expect(() =>
        evaluateWriteSafetyPolicy(invocation('get_source'), policy as never),
      ).toThrow(WriteSafetyPolicyError);
    }
  });

  it('freezes the default policy object and scope arrays', () => {
    expect(Object.isFrozen(DEFAULT_WRITE_SAFETY_POLICY)).toBe(true);
    expect(Object.isFrozen(DEFAULT_WRITE_SAFETY_POLICY.allowObjectTypes)).toBe(
      true,
    );
    expect(Object.isFrozen(DEFAULT_WRITE_SAFETY_POLICY.denyTransports)).toBe(
      true,
    );
  });

  it('recognizes camelCase SDK read names without downgrading mutations', () => {
    for (const operation of [
      'BadiService.getDefinition',
      'BadiService.listImplementations',
      'BadiService.getXMLMetadata',
    ]) {
      const decision = evaluateWriteSafetyPolicy(
        invocation(operation, { surface: 'sdk' }),
      );
      expect(decision.reasonCode).toBe(
        'WRITE_SAFETY_ALLOWED_UNKNOWN_READ_SHAPED',
      );
    }

    const mutation = evaluateWriteSafetyPolicy(
      invocation('BadiService.getAndDeleteDefinition', { surface: 'sdk' }),
    );
    expect(mutation.reasonCode).toBe('WRITE_SAFETY_UNKNOWN_OPERATION_DENIED');
  });

  it('gates export/deploy package-reassignment deletion unless dry-run suppresses mutation', () => {
    const operation = invocation('export', { surface: 'cli' });
    const denied = evaluateWriteSafetyPolicy(operation, {
      ...writesEnabled,
      allowActivation: true,
    });
    expect(denied.effectiveRiskClasses).toEqual([
      'activation',
      'destructive_delete',
    ]);
    expect(denied.reasonCode).toBe(
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );

    const allowed = evaluateWriteSafetyPolicy(operation, {
      ...writesEnabled,
      allowActivation: true,
      allowDestructiveDelete: true,
    });
    expect(allowed.decision).toBe('allow');

    const dryRun = evaluateWriteSafetyPolicy(
      invocation('export', {
        surface: 'cli',
        input: { dryRun: true },
      }),
    );
    expect(dryRun).toMatchObject({
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED_READ',
      mutationSuppressed: true,
    });
  });

  it('rejects unsupported schema versions loudly', () => {
    expect(() =>
      evaluateWriteSafetyPolicy(invocation('get_source'), {
        schemaVersion: 'write-safety-policy/v0' as never,
      }),
    ).toThrow(WriteSafetyPolicyError);
  });

  it('denies an operation-only rule regardless of action and preserves surrounding-space trimming', () => {
    const withoutAction = evaluateWriteSafetyPolicy(
      invocation('update_source'),
      { ...writesEnabled, denyActions: [' update_source '] },
    );
    expect(withoutAction).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
      unknownOperation: false,
    });
    expect(withoutAction.reason).toContain('"update_source"');

    const withActionMetadata = evaluateWriteSafetyPolicy(
      invocation('update_source', { action: 'local-input-action' }),
      { ...writesEnabled, denyActions: ['update_source'] },
    );
    expect(withActionMetadata).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
    });
  });

  it('accepts spaces inside a CLI command-path operation identity', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('source put', { surface: 'cli' }),
      { ...writesEnabled, denyActions: ['source put'] },
    );
    expect(decision).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
    });
  });

  it('targets dotted SDK operation identities through literal-dot escapes', () => {
    expect(parseWriteSafetyDenyAction('CheckinService\\.checkin')).toEqual({
      kind: 'operation',
      operation: 'CheckinService.checkin',
    });
    expect(
      parseWriteSafetyDenyAction('CheckinService\\.checkin.apply'),
    ).toEqual({
      kind: 'exact-action',
      operation: 'CheckinService.checkin',
      action: 'apply',
    });
    expect(
      matchesWriteSafetyDenyAction(
        parseWriteSafetyDenyAction('CheckinService.checkin'),
        { operation: 'CheckinService.checkin' },
      ),
    ).toBe(false);

    const decision = evaluateWriteSafetyPolicy(
      invocation('CheckinService.checkin', { surface: 'sdk' }),
      { denyActions: ['CheckinService\\.checkin'] },
    );
    expect(decision).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
      unknownOperation: false,
    });
    expect(decision.matchedBinding).toMatchObject({
      surface: 'sdk',
      operation: 'CheckinService.checkin',
    });
  });

  it('preserves input-derived evidence on explicit denials', () => {
    const activationDeny = evaluateWriteSafetyPolicy(
      invocation('update_source', { input: { activate: true } }),
      { ...allRisksEnabled, denyActions: ['update_source'] },
    );
    expect(activationDeny).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
      mutationSuppressed: false,
    });
    expect(activationDeny.effectiveRiskClasses).toEqual([
      'write',
      'activation',
    ]);

    const dryRunDeny = evaluateWriteSafetyPolicy(
      invocation('checkin', { input: { dryRun: true } }),
      { ...allRisksEnabled, denyActions: ['checkin'] },
    );
    expect(dryRunDeny).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
      mutationSuppressed: true,
    });
    expect(dryRunDeny.effectiveRiskClasses).toEqual(['read']);

    const materializedDryRunDeny = evaluateWriteSafetyPolicy(
      invocation('checkin', { input: { dryRun: true } }),
      { ...allRisksEnabled, denyActions: ['checkin'] },
      { mutationMaterialized: true },
    );
    expect(materializedDryRunDeny).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
      mutationSuppressed: false,
    });
    expect(materializedDryRunDeny.effectiveRiskClasses).toEqual(['activation']);
  });

  it('matches exact actions case-sensitively without denying sibling actions', () => {
    const policy: WriteSafetyPolicy = {
      ...allRisksEnabled,
      denyActions: ['sap_write.delete_object'],
    };
    const denied = evaluateWriteSafetyPolicy(
      invocation('sap_write', { action: 'delete_object' }),
      policy,
    );
    expect(denied).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
    });

    const sibling = evaluateWriteSafetyPolicy(
      invocation('sap_write', { action: 'update_source' }),
      policy,
    );
    expect(sibling.reasonCode).not.toBe('WRITE_SAFETY_ACTION_DENIED');

    const wrongCase = evaluateWriteSafetyPolicy(
      invocation('sap_write', { action: 'DELETE_OBJECT' }),
      policy,
    );
    expect(wrongCase.reasonCode).not.toBe('WRITE_SAFETY_ACTION_DENIED');

    const fineGrainedOperation = evaluateWriteSafetyPolicy(
      invocation('delete_object'),
      policy,
    );
    expect(fineGrainedOperation).toMatchObject({
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED',
    });
  });

  it('matches an action prefix wildcard only in the action segment', () => {
    const policy: WriteSafetyPolicy = {
      ...allRisksEnabled,
      denyActions: ['sap_admin.gcts_*'],
    };
    const denied = evaluateWriteSafetyPolicy(
      invocation('sap_admin', { action: 'gcts_push' }),
      policy,
    );
    expect(denied.reasonCode).toBe('WRITE_SAFETY_ACTION_DENIED');

    const notMatched = evaluateWriteSafetyPolicy(
      invocation('sap_admin', { action: 'system_info' }),
      policy,
    );
    expect(notMatched.reasonCode).not.toBe('WRITE_SAFETY_ACTION_DENIED');
  });

  it('denies inventoried reads before the read allow shortcut', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('sap_read', { action: 'source' }),
      { denyActions: ['sap_read.source'] },
    );
    expect(decision).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
    });
  });

  it('denies unknown read-shaped operations before the unknown-read allow shortcut', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('get_custom_catalogue', {
        action: 'source',
        surface: 'mcp',
      }),
      { denyActions: ['get_custom_catalogue.source'] },
    );
    expect(decision).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
      unknownOperation: true,
    });
  });

  it('makes explicit denies win over scope allows and every high-risk gate', () => {
    const decision = evaluateWriteSafetyPolicy(
      invocation('delete_object', {
        objectType: 'CLAS',
        packageName: 'ZPACKAGE',
        transportRequest: 'DEVK900001',
      }),
      {
        ...allRisksEnabled,
        allowObjectTypes: ['CLAS'],
        allowPackagePatterns: ['Z*'],
        allowTransports: ['DEVK900001'],
        denyActions: ['delete_object'],
      },
    );
    expect(decision).toMatchObject({
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
    });
  });

  it('matches wildcard-all-actions only when canonical action metadata exists', () => {
    expect(
      matchesWriteSafetyDenyAction(parseWriteSafetyDenyAction('sap_admin.*'), {
        operation: 'sap_admin',
        action: 'connect',
      }),
    ).toBe(true);
    expect(
      matchesWriteSafetyDenyAction(parseWriteSafetyDenyAction('sap_admin.*'), {
        operation: 'sap_admin',
      }),
    ).toBe(false);
    expect(
      matchesWriteSafetyDenyAction(
        parseWriteSafetyDenyAction('sap_admin.connect'),
        { operation: 'sap_admin' },
      ),
    ).toBe(false);
  });

  it.each(['cli', 'mcp', 'sdk', 'rest'] as const)(
    'applies exact operation/action rules independent of invocation surface %s',
    (surface) => {
      const decision = evaluateWriteSafetyPolicy(
        invocation('shared_operation', { surface, action: 'mutate' }),
        { denyActions: ['shared_operation.mutate'] },
      );
      expect(decision).toMatchObject({
        decision: 'deny',
        reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
      });
    },
  );

  it.each([
    '',
    '   ',
    '.delete_object',
    'sap_write.',
    'sap_*write.delete_object',
    'sap_write.delete*_object',
    'sap_write.**',
    'sap_write*',
    'too.many.separators',
    'CheckinService\\q.checkin',
    'CheckinService.checkin\\',
  ])('rejects malformed deny action rule %j fail-closed', (rule) => {
    expect(() => resolveWriteSafetyPolicy({ denyActions: [rule] })).toThrow(
      WriteSafetyPolicyError,
    );
    expect(() =>
      evaluateWriteSafetyPolicy(invocation('get_source'), {
        denyActions: [rule],
      }),
    ).toThrow(WriteSafetyPolicyError);
  });

  it('rejects non-array and non-string denyActions policy values', () => {
    expect(() =>
      resolveWriteSafetyPolicy({ denyActions: 'sap_write' as never }),
    ).toThrow(WriteSafetyPolicyError);
    expect(() =>
      resolveWriteSafetyPolicy({ denyActions: [42] as never }),
    ).toThrow(WriteSafetyPolicyError);
  });

  it('keeps no-rule behavior unchanged and treats duplicate equivalent rules as harmless', () => {
    const baseline = evaluateWriteSafetyPolicy(
      invocation('update_source'),
      writesEnabled,
    );
    expect(baseline).toMatchObject({
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED',
    });

    const duplicateDeny = evaluateWriteSafetyPolicy(
      invocation('update_source'),
      {
        ...writesEnabled,
        denyActions: ['update_source', ' update_source '],
      },
    );
    expect(duplicateDeny.reasonCode).toBe('WRITE_SAFETY_ACTION_DENIED');
  });
});
