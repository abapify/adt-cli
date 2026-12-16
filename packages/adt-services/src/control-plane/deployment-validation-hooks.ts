import { types as utilTypes } from 'node:util';

import {
  CONTROL_PLANE_DEPLOYMENT_VALIDATION_HOOK_LIMIT,
  type ControlPlaneDeploymentValidationHook,
  type ControlPlaneDeploymentValidationHookContext,
  type ControlPlaneDeploymentValidationHookStage,
} from './deployment-validation-types';
import { workflowCheck } from './deployment-validation-check';
import { freezeControlPlaneData } from './runtime-freeze';
import {
  ControlPlaneContractError,
  type ControlPlaneValidationCheck,
} from './types';
import { assertPlainDataArray, isRecord } from './validate-core';

const HOOK_ID_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

function ownDataKeyCount(value: object): number {
  return (
    Object.getOwnPropertyNames(value).length +
    Object.getOwnPropertySymbols(value).length
  );
}

function hookDataPropertyValid(
  descriptor: PropertyDescriptor | undefined,
): boolean {
  if (descriptor?.enumerable !== true) return false;
  if (descriptor.get !== undefined) return false;
  return descriptor.set === undefined;
}

function hookHasClosedShape(
  hook: ControlPlaneDeploymentValidationHook,
): boolean {
  if (!isRecord(hook)) return false;
  const descriptors = Object.getOwnPropertyDescriptors(hook);
  if (ownDataKeyCount(hook) !== 3) return false;
  return [descriptors.hookId, descriptors.stage, descriptors.run].every(
    hookDataPropertyValid,
  );
}

function hookHasValidValues(
  hook: ControlPlaneDeploymentValidationHook,
): boolean {
  if (!hookHasClosedShape(hook)) return false;
  if (typeof hook.hookId !== 'string') return false;
  if (!HOOK_ID_PATTERN.test(hook.hookId)) return false;
  if (typeof hook.run !== 'function') return false;
  return ['canary', 'postflight', 'rollback_rehearsal'].includes(hook.stage);
}

function requireValidHook(hook: ControlPlaneDeploymentValidationHook): void {
  if (hookHasValidValues(hook)) return;
  throw new ControlPlaneContractError(
    'CP_WORKFLOW_HOOK_INVALID',
    'Deployment validation hooks require bounded identifiers, supported stages, and synchronous run functions.',
  );
}

function requireUniqueHook(
  hook: ControlPlaneDeploymentValidationHook,
  identities: Set<string>,
): void {
  const identity = `${hook.stage}:${hook.hookId}`;
  if (identities.has(identity)) {
    throw new ControlPlaneContractError(
      'CP_WORKFLOW_HOOK_DUPLICATE',
      'Deployment validation hook identifiers must be unique within a stage.',
    );
  }
  identities.add(identity);
}

export function validateHooks(
  hooks: readonly ControlPlaneDeploymentValidationHook[] | undefined,
): readonly ControlPlaneDeploymentValidationHook[] {
  if (hooks === undefined) return Object.freeze([]);
  assertPlainDataArray(hooks, 'workflow.hooks');
  if (hooks.length > CONTROL_PLANE_DEPLOYMENT_VALIDATION_HOOK_LIMIT) {
    throw new ControlPlaneContractError(
      'CP_WORKFLOW_HOOK_LIMIT_EXCEEDED',
      'Deployment validation hook count exceeds the bounded rehearsal hook limit.',
    );
  }
  const identities = new Set<string>();
  for (const hook of hooks) {
    requireValidHook(hook);
    requireUniqueHook(hook, identities);
  }
  return Object.freeze(
    hooks.map((hook) =>
      Object.freeze({
        hookId: hook.hookId,
        stage: hook.stage,
        run: hook.run,
      }),
    ),
  );
}

function hookCodes(
  stage: ControlPlaneDeploymentValidationHookStage,
): Record<'failed' | 'exception' | 'invalid' | 'pass' | 'unenforced', string> {
  const prefix =
    stage === 'canary'
      ? 'CP_WORKFLOW_CANARY_HOOK'
      : stage === 'postflight'
        ? 'CP_WORKFLOW_POSTFLIGHT_HOOK'
        : 'CP_WORKFLOW_ROLLBACK_REHEARSAL_HOOK';
  return {
    failed: `${prefix}_FAILED`,
    exception: `${prefix}_EXCEPTION`,
    invalid: `${prefix}_RESULT_INVALID`,
    pass: `${prefix}_PASS`,
    unenforced: `${prefix}_UNENFORCED`,
  };
}

function invalidHookResultCheck(
  stage: ControlPlaneDeploymentValidationHookStage,
): ControlPlaneValidationCheck {
  return workflowCheck(
    hookCodes(stage).invalid,
    'fail',
    'Rehearsal hook returned evidence outside the typed hook contract.',
    'mock',
  );
}

function hookResultObjectShapeValid(result: object): boolean {
  const descriptors = Object.getOwnPropertyDescriptors(result);
  if (ownDataKeyCount(result) !== 1) return false;
  if (!Object.prototype.hasOwnProperty.call(descriptors, 'status'))
    return false;
  return hookDataPropertyValid(descriptors.status);
}

function hookResultObjectValid(result: unknown): result is { status: unknown } {
  if (!isRecord(result)) return false;
  return hookResultObjectShapeValid(result);
}

function hookStatusCheck(
  status: 'pass' | 'fail' | 'unenforced',
  stage: ControlPlaneDeploymentValidationHookStage,
): ControlPlaneValidationCheck {
  const codes = hookCodes(stage);
  if (status === 'pass') {
    return workflowCheck(
      codes.pass,
      'pass',
      'Rehearsal hook completed with pass evidence.',
      'mock',
    );
  }
  if (status === 'unenforced') {
    return workflowCheck(
      codes.unenforced,
      'unenforced',
      'Rehearsal hook explicitly reported unenforced evidence.',
      'mock',
    );
  }
  return workflowCheck(
    codes.failed,
    'fail',
    'Rehearsal hook returned classified failure evidence.',
    'mock',
  );
}

function silenceRejectedPromise(value: unknown): void {
  if (utilTypes.isPromise(value)) {
    value.catch(() => undefined);
  }
}

function hookResultCheck(
  result: unknown,
  stage: ControlPlaneDeploymentValidationHookStage,
): ControlPlaneValidationCheck {
  if (utilTypes.isPromise(result)) {
    silenceRejectedPromise(result);
    return invalidHookResultCheck(stage);
  }
  if (!hookResultObjectValid(result)) return invalidHookResultCheck(stage);
  switch (result.status) {
    case 'pass':
    case 'unenforced':
    case 'fail':
      return hookStatusCheck(result.status, stage);
    default:
      return invalidHookResultCheck(stage);
  }
}

export function runStageHooks(input: {
  readonly hooks: readonly ControlPlaneDeploymentValidationHook[];
  readonly stage: ControlPlaneDeploymentValidationHookStage;
  readonly context: ControlPlaneDeploymentValidationHookContext;
}): readonly ControlPlaneValidationCheck[] {
  const checks: ControlPlaneValidationCheck[] = [];
  const context = freezeControlPlaneData(input.context);
  for (const hook of input.hooks.filter((item) => item.stage === input.stage)) {
    try {
      checks.push(hookResultCheck(hook.run(context), input.stage));
    } catch {
      checks.push(
        workflowCheck(
          hookCodes(input.stage).exception,
          'fail',
          'Rehearsal hook threw; the exception is classified without copying error text.',
          'mock',
        ),
      );
    }
  }
  return Object.freeze(checks);
}
