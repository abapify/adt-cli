import type { ControlPlaneValidationCheck } from './types';

export function workflowCheck(
  code: string,
  status: 'pass' | 'fail' | 'unenforced',
  message: string,
  evidenceClass: 'static' | 'mock' | 'deployment_rehearsal' = 'static',
): ControlPlaneValidationCheck {
  return Object.freeze({ code, status, message, evidenceClass });
}
