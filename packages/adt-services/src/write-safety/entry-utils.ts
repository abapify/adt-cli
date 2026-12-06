import type {
  WriteSafetyEvidence,
  WriteSafetySurface,
  WriteSafetySurfaceBinding,
} from './types';

export const bind = (
  surface: WriteSafetySurface,
  operations: readonly string[],
  action?: string,
): WriteSafetySurfaceBinding[] =>
  operations.map((operation) => ({
    surface,
    operation,
    ...(action ? { action } : {}),
  }));

export const cli = (operations: readonly string[], action?: string) =>
  bind('cli', operations, action);
export const dynamicCli = (operations: readonly string[], action?: string) =>
  bind('cli', operations, action).map((binding) => ({
    ...binding,
    availability: 'dynamic-plugin' as const,
  }));
export const mcp = (operations: readonly string[], action?: string) =>
  bind('mcp', operations, action);
export const sdk = (operations: readonly string[]) =>
  bind('sdk', operations).map((binding) => ({
    ...binding,
    availability: 'programmatic' as const,
  }));

export const ev = (
  surface: WriteSafetyEvidence['surface'],
  file: string,
  symbol: string,
  note?: string,
): WriteSafetyEvidence => ({
  surface,
  file,
  symbol,
  ...(note ? { note } : {}),
});

export const OBJECT_CREATE_CLI_COMMANDS = [
  'class create',
  'program create',
  'interface create',
  'include create',
  'function group create',
  'function module create',
  'domain create',
  'dataelement create',
  'table create',
  'structure create',
  'ddl create',
  'dcl create',
  'bdef create',
  'badi create',
  'srvd create',
  'srvb create',
] as const;

export const SOURCE_WRITE_CLI_COMMANDS = [
  'source put',
  'class write',
  'program write',
  'interface write',
  'include write',
  'function group write',
  'function module write',
  'table write',
  'structure write',
  'ddl write',
  'dcl write',
  'bdef write',
  'badi write',
  'srvd write',
] as const;

export const OBJECT_ACTIVATE_CLI_COMMANDS = [
  'class activate',
  'program activate',
  'interface activate',
  'include activate',
  'function group activate',
  'function module activate',
  'domain activate',
  'dataelement activate',
  'table activate',
  'structure activate',
  'ddl activate',
  'dcl activate',
  'bdef activate',
  'badi activate',
  'srvd activate',
  'srvb activate',
  'package activate',
] as const;

export const OBJECT_DELETE_CLI_COMMANDS = [
  'class delete',
  'program delete',
  'interface delete',
  'include delete',
  'function group delete',
  'function module delete',
  'domain delete',
  'dataelement delete',
  'table delete',
  'structure delete',
  'ddl delete',
  'dcl delete',
  'bdef delete',
  'badi delete',
  'srvd delete',
  'srvb delete',
  'package delete',
] as const;

export const CHECKOUT_OBJECT_CLI_COMMANDS = [
  'checkout class',
  'checkout interface',
  'checkout program',
  'checkout domain',
  'checkout dataelement',
  'checkout table',
  'checkout functiongroup',
  'checkout ddl',
  'checkout dcl',
] as const;
