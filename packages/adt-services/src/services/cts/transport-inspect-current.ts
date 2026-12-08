import type { AdtClient, Transport } from '@abapify/adt-client';
import {
  normalizeTransportFindResponse,
  type CtsReqHeader,
} from '@abapify/adt-contracts';
import {
  readCtsTransportObjects,
  type CtsTransportObjectsPayload,
} from './transport-objects';

export const CTS_INSPECT_CURRENT_OWNER_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/u;

export function isValidCtsInspectCurrentOwnerToken(value: string): boolean {
  return (
    CTS_INSPECT_CURRENT_OWNER_PATTERN.test(value) &&
    !value.startsWith('.') &&
    !value.endsWith('.') &&
    !value.includes('..')
  );
}
export const CTS_INSPECT_CURRENT_TRFUNCTION_PATTERN = /^[KWTSRXQkwtsrxq*]$/u;
export const CTS_INSPECT_CURRENT_STATUS_PATTERN = /^[DOPRLdoprl*]$/u;

const TRANSPORT_FUNCTIONS = new Set(['K', 'W', 'T', 'S', 'R', 'X', 'Q', '*']);
const TRANSPORT_STATUSES = new Set(['D', 'O', 'P', 'R', 'L', '*']);

export type CtsInspectCurrentErrorCode =
  'invalid_input' | 'current_user_unavailable' | 'not_found';

export class CtsInspectCurrentError extends Error {
  constructor(
    readonly code: CtsInspectCurrentErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CtsInspectCurrentError';
  }
}

export interface CtsInspectCurrentInput {
  owner?: string;
  trfunction?: string;
  status?: string;
}

export interface CtsInspectCurrentSelection {
  owner: string;
  trfunction: string;
  status: string;
  ownerSource: 'current_user' | 'explicit';
}

export interface CtsInspectCurrentResult {
  selection: CtsInspectCurrentSelection;
  matchCount: number;
  transport: string;
  header: Transport;
  objects: CtsTransportObjectsPayload;
}

function invalidInput(field: string, value: string): CtsInspectCurrentError {
  return new CtsInspectCurrentError(
    'invalid_input',
    `Invalid inspect_current ${field}: ${JSON.stringify(value)}`,
  );
}

const EXACT_TOKEN_RULES = {
  owner: { valid: isValidCtsInspectCurrentOwnerToken },
  trfunction: {
    pattern: CTS_INSPECT_CURRENT_TRFUNCTION_PATTERN,
    allowed: TRANSPORT_FUNCTIONS,
  },
  status: {
    pattern: CTS_INSPECT_CURRENT_STATUS_PATTERN,
    allowed: TRANSPORT_STATUSES,
  },
} as const;

function normalizeExactToken(
  field: keyof typeof EXACT_TOKEN_RULES,
  value: string | undefined,
): string | undefined {
  if (value === undefined) return undefined;
  if (value === '*') return value;
  if (!value || value !== value.trim()) return throwInvalid(field, value);

  const rule = EXACT_TOKEN_RULES[field];
  const normalized = value.toUpperCase();
  const validToken =
    'valid' in rule ? rule.valid(value) : rule.pattern.test(value);
  const disallowedValue = 'allowed' in rule && !rule.allowed.has(normalized);
  if (!validToken || disallowedValue) {
    return throwInvalid(field, value);
  }
  return normalized;
}

function throwInvalid(field: string, value: string): never {
  throw invalidInput(field, value);
}

/** Validate and normalize inspect-current filters without any SAP I/O. */
export function validateCtsInspectCurrentInput(input: CtsInspectCurrentInput): {
  owner?: string;
  trfunction: string;
  status: string;
} {
  return {
    owner: normalizeExactToken('owner', input.owner),
    trfunction: normalizeExactToken('trfunction', input.trfunction) ?? 'K',
    status: normalizeExactToken('status', input.status) ?? 'D',
  };
}

async function resolveCurrentUserName(client: AdtClient): Promise<string> {
  const systemInfo =
    await client.adt.core.http.systeminformation.getSystemInfo();
  const userName = systemInfo.userName?.trim().toUpperCase();
  if (!userName) {
    throw new CtsInspectCurrentError(
      'current_user_unavailable',
      'Unable to resolve current SAP user: typed systeminformation.userName is empty or unavailable',
    );
  }
  return userName;
}

async function resolveSelection(
  client: AdtClient,
  input: CtsInspectCurrentInput,
): Promise<CtsInspectCurrentSelection> {
  const normalized = validateCtsInspectCurrentInput(input);
  if (normalized.owner !== undefined) {
    return {
      owner: normalized.owner,
      trfunction: normalized.trfunction,
      status: normalized.status,
      ownerSource: 'explicit',
    };
  }
  return {
    owner: await resolveCurrentUserName(client),
    trfunction: normalized.trfunction,
    status: normalized.status,
    ownerSource: 'current_user',
  };
}

function matchesFilter(value: string | undefined, filter: string): boolean {
  return filter === '*' || (value ?? '').trim().toUpperCase() === filter;
}

function matchesSelection(
  row: CtsReqHeader,
  selection: CtsInspectCurrentSelection,
): boolean {
  return (
    Boolean(row.TRKORR?.trim()) &&
    matchesFilter(row.AS4USER, selection.owner) &&
    matchesFilter(row.TRFUNCTION, selection.trfunction) &&
    matchesFilter(row.TRSTATUS, selection.status)
  );
}

async function findMatchingTransports(
  client: AdtClient,
  selection: CtsInspectCurrentSelection,
): Promise<CtsReqHeader[]> {
  const response = await client.adt.cts.transports.find({
    _action: 'FIND',
    user: selection.owner,
    trfunction: selection.trfunction,
  });
  // ts-xsd may preserve the XSD root element name (`abap`) as an outer
  // wrapper depending on schema shape. The typed contract does not guarantee
  // one wrapper shape across schema revisions, so normalize the inner payload.
  const payload = (response as { abap?: unknown })?.abap ?? response;
  return normalizeTransportFindResponse(payload).filter((row) =>
    matchesSelection(row, selection),
  );
}

/**
 * Resolve the current user's first matching transport and compose its header
 * plus unfiltered object list through existing typed read paths.
 */
export async function inspectCurrentCtsTransport(
  client: AdtClient,
  input: CtsInspectCurrentInput = {},
): Promise<CtsInspectCurrentResult> {
  const selection = await resolveSelection(client, input);
  const matches = await findMatchingTransports(client, selection);
  const selected = matches[0]?.TRKORR?.trim();
  if (!selected) {
    throw new CtsInspectCurrentError(
      'not_found',
      `No transport found matching owner=${selection.owner}, trfunction=${selection.trfunction}, status=${selection.status}`,
    );
  }

  const transport = selected.toUpperCase();
  const [header, objects] = await Promise.all([
    client.services.transports.get(transport),
    readCtsTransportObjects(client, [transport], {}, { client }),
  ]);

  return {
    selection,
    matchCount: matches.length,
    transport,
    header,
    objects,
  };
}
