import type { WriteSafetyPolicy } from '@abapify/adt-services';

/**
 * Legacy behavior tests intentionally run in a write-enabled posture. The
 * write-safety enforcement tests separately prove the safe default.
 */
export const WRITE_ENABLED_TEST_POLICY: WriteSafetyPolicy = {
  readOnly: false,
  allowWrites: true,
  allowActivation: true,
  allowTransportMutation: true,
  allowDestructiveDelete: true,
  allowExternalSideEffects: true,
};
