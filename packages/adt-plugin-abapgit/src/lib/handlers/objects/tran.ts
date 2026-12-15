/**
 * TRAN (Transaction) object handler for abapGit format
 *
 * Transactions are XML-only (no source code). The abapGit format stores
 * the transaction code in TSTC, GUI attributes in TSTCC, texts in
 * the TSTCT table and parameter-transaction wiring in TSTCP
 * (wrapped in <item> elements where tabular).
 */

import { tran } from '../../../schemas/generated';
import { createHandler, normalizeItems, mapItems, unwrapData } from '../base';
import { FormatMaterializationError } from '@abapify/adt-plugin';
import { isoToSapLang, sapLangToIso } from '../lang';

type TransactionParameterLike = {
  parentTransactionCode: string;
  skipInitialScreen: boolean;
  parameterValues?: Array<{ name: string; value?: string }>;
};

type TransactionLike = {
  name: string;
  description?: string;
  language?: string;
  masterLanguage?: string;
  programName?: string;
  dynproNumber?: string;
  transactionType?: string;
  transactionFamily?:
    'dialogTransaction' | 'reportTransaction' | 'parameterTransaction';
  parameterTransaction?: TransactionParameterLike;
  guiAttributes?: {
    webGui?: boolean;
    platinumGui?: boolean;
    win32Gui?: boolean;
    macGui?: boolean;
  };
  texts?: Array<{
    language?: string;
    text?: string;
  }>;
};

export const transactionHandler = createHandler<TransactionLike, typeof tran>(
  'TRAN',
  {
    schema: tran,
    version: 'v1.0.0',
    serializer: 'LCL_OBJECT_TRAN',
    serializer_version: 'v1.0.0',

    toAbapGit: buildTransactionToAbapGit,

    fromAbapGit: parseTransactionFromAbapGit,
  },
);

function parseGuiAttributes(
  TSTCC:
    | { S_WEBGUI?: string; S_PLATIN?: string; S_WIN32?: string; S_MAC?: string }
    | undefined,
) {
  if (!TSTCC) return undefined;
  return {
    webGui: TSTCC.S_WEBGUI === 'X',
    platinumGui: TSTCC.S_PLATIN === 'X',
    win32Gui: TSTCC.S_WIN32 === 'X',
    macGui: TSTCC.S_MAC === 'X',
  };
}

function parseTransactionFromAbapGit({
  TSTC,
  TSTCC,
  TSTCT,
  TSTCP,
}: {
  TSTC?: { TCODE?: string; PGMNA?: string; DYPNO?: string; TYPE?: string };
  TSTCC?: {
    S_WEBGUI?: string;
    S_PLATIN?: string;
    S_WIN32?: string;
    S_MAC?: string;
  };
  TSTCT?: {
    item?:
      | Array<{ SPRSL?: string; TTEXT?: string }>
      | { SPRSL?: string; TTEXT?: string };
  };
  TSTCP?: { TCODE?: string; PARAM?: string };
}): { name: string } & Record<string, unknown> {
  const textItems = normalizeItems(TSTCT?.item);
  const firstText = textItems[0];
  // Fail closed on cross-transaction evidence: TSTCP.TCODE naming a
  // different transaction than TSTC.TCODE would silently corrupt the
  // parameter wiring if parsed into this object.
  const tcode = (TSTC?.TCODE ?? '').trim().toUpperCase();
  const tstcpTcode = (TSTCP?.TCODE ?? '').trim().toUpperCase();
  if (tcode && tstcpTcode && tcode !== tstcpTcode) {
    throw new Error(
      `TSTCP.TCODE "${tstcpTcode}" does not match TSTC.TCODE "${tcode}"; refusing to parse mismatched parameter-transaction evidence.`,
    );
  }
  const parameter = parseTstcp(TSTCP);
  return {
    name: (TSTC?.TCODE ?? '').toUpperCase(),
    type: 'TRAN/ST',
    description: firstText?.TTEXT,
    language: sapLangToIso(firstText?.SPRSL),
    masterLanguage: sapLangToIso(firstText?.SPRSL),
    programName: TSTC?.PGMNA,
    dynproNumber: TSTC?.DYPNO,
    transactionType: parameter ? 'P' : TSTC?.TYPE,
    transactionFamily: parameter
      ? 'parameterTransaction'
      : TSTC?.TYPE === 'D'
        ? 'dialogTransaction'
        : TSTC?.TYPE === 'R'
          ? 'reportTransaction'
          : undefined,
    parameterTransaction: parameter,
    guiAttributes: parseGuiAttributes(TSTCC),
    texts: mapItems(textItems, (t) => ({
      language: sapLangToIso(t.SPRSL),
      text: t.TTEXT,
    })),
  };
}

/**
 * Parse the TSTCP.PARAM wire format back into parameter-transaction
 * evidence. The classic SAP spelling is a two-character prefix — `/*` to
 * skip the initial screen or `/N` to show it — optionally followed by one
 * space and `;`-separated `<NAME>=<VALUE>;` assignment pairs.
 */
function parseTstcp(TSTCP?: {
  TCODE?: string;
  PARAM?: string;
}): TransactionParameterLike | undefined {
  const raw = TSTCP?.PARAM;
  if (!raw || raw.trim().length === 0) return undefined;
  const param = raw.trim();
  // Variant transactions (`@` prefix, e.g. `@@FB50 ...`) and OO transactions
  // (`\` prefix) wire PARAM differently and must never be classified as
  // parameter-transaction parents.
  if (param.startsWith('@') || param.startsWith('\\')) return undefined;
  let skipInitialScreen: boolean;
  let body: string;
  if (param.startsWith('/*')) {
    skipInitialScreen = true;
    body = param.slice(2);
  } else if (param.startsWith('/N') || param.startsWith('/n')) {
    // Show-mode commands use the two-character `/N` prefix; a single `/`
    // followed by `N` is never a plain `/` + parent spelling.
    skipInitialScreen = false;
    body = param.slice(2);
  } else {
    return undefined;
  }
  const separator = body.indexOf(' ');
  const parentTransactionCode = (
    separator === -1 ? body : body.slice(0, separator)
  )
    .trim()
    .toUpperCase();
  if (!parentTransactionCode) return undefined;
  const parameterValues =
    separator === -1
      ? []
      : body
          .slice(separator + 1)
          .split(';')
          .filter((pair) => pair.trim().length > 0)
          .map((pair) => {
            const assignment = pair.indexOf('=');
            const value =
              assignment === -1 ? undefined : pair.slice(assignment + 1);
            return {
              name: (assignment === -1
                ? pair
                : pair.slice(0, assignment)
              ).trim(),
              // A blank value (`NAME=`) round-trips to the valueless ADK
              // form, mirroring AdkTransaction.load() normalization.
              ...(value ? { value } : {}),
            };
          });
  return {
    parentTransactionCode,
    skipInitialScreen,
    ...(parameterValues.length > 0 ? { parameterValues } : {}),
  };
}

function buildTstc(obj: TransactionLike) {
  return {
    TCODE: String(obj.name ?? '').toUpperCase(),
    PGMNA: obj.programName ?? undefined,
    DYPNO: obj.dynproNumber ?? undefined,
    TYPE: obj.transactionType ?? undefined,
  };
}

/**
 * Parameter transactions serialize into the TSTCP table: `/<PARENT>` or
 * `/*<PARENT>` (skip initial screen), optionally followed by one space and
 * `;`-separated `<NAME>=<VALUE>;` assignment pairs.
 */
function buildTstcp(obj: TransactionLike, tcode: string) {
  if (!obj.parameterTransaction) return undefined;
  const parentTransactionCode = String(
    obj.parameterTransaction.parentTransactionCode ?? '',
  )
    .trim()
    .toUpperCase();
  if (!parentTransactionCode) {
    throw new Error(
      'Parameter transaction serialization requires a non-blank parent transaction code',
    );
  }
  // Show-mode commands use the two-character `/N` prefix; `/*` skips the
  // initial screen.
  const base = `${
    obj.parameterTransaction.skipInitialScreen ? '/*' : '/N'
  }${parentTransactionCode}`;
  const values = (obj.parameterTransaction.parameterValues ?? [])
    .map((entry) => ({
      name: String(entry.name ?? '').trim(),
      value: entry.value,
    }))
    .filter((entry) => entry.name.length > 0);
  // SAP TSTCP-PARAM uses ';' as an unescaped field separator and '=' as the
  // key/value separator, so neither character can appear inside a parameter
  // name, and ';' cannot appear inside a value — fail closed instead of
  // corrupting the round-trip on readback.
  for (const entry of values) {
    if (/[=;\s]/.test(entry.name)) {
      throw new FormatMaterializationError(
        'FORMAT_MATERIALIZATION_UNSUPPORTED',
        `Parameter transaction parameter name "${entry.name}" contains '=', ';' or whitespace, which the unescaped TSTCP PARAM separators cannot represent unambiguously.`,
      );
    }
    if (entry.value?.includes(';')) {
      throw new FormatMaterializationError(
        'FORMAT_MATERIALIZATION_UNSUPPORTED',
        `Parameter transaction parameter value for "${entry.name}" contains ';', which the unescaped TSTCP PARAM separator cannot represent unambiguously.`,
      );
    }
  }
  return {
    TCODE: tcode,
    PARAM: values.length
      ? `${base} ${values
          .map((entry) => `${entry.name}=${entry.value ?? ''};`)
          .join('')}`
      : base,
  };
}

function buildTstcc(
  gui: NonNullable<TransactionLike['guiAttributes']>,
  tcode: string,
) {
  return {
    TCODE: tcode,
    S_WEBGUI: gui.webGui ? 'X' : undefined,
    S_PLATIN: gui.platinumGui ? 'X' : undefined,
    S_WIN32: gui.win32Gui ? 'X' : undefined,
    S_MAC: gui.macGui ? 'X' : undefined,
  };
}

function buildTstct(
  texts: NonNullable<TransactionLike['texts']>,
  obj: TransactionLike,
) {
  if (texts.length === 0) return undefined;
  return {
    item: texts.map((t: any) => ({
      SPRSL: isoToSapLang(
        t.language || (obj as any).masterLanguage || (obj as any).language,
      ),
      TCODE: String(obj.name ?? '').toUpperCase(),
      TTEXT: t.text ?? '',
    })),
  };
}

function buildTransactionToAbapGit(raw: TransactionLike) {
  const obj = unwrapData<TransactionLike>(raw);
  const texts = obj.texts ?? [];
  const tcode = String(obj.name ?? '').toUpperCase();
  const parameter = obj.parameterTransaction !== undefined;
  return {
    // Parameter transactions carry no program/dynpro evidence in TSTC;
    // inventing PGMNA/DYPNO for them would fabricate repository state.
    // abapGit selects the parameter-transaction path from the `02` bitmask
    // in TSTC-CINFO, not from the presence of TSTCP, so the discriminator
    // must be emitted explicitly.
    TSTC: parameter ? { TCODE: tcode, CINFO: '02' } : buildTstc(obj),
    TSTCC: obj.guiAttributes ? buildTstcc(obj.guiAttributes, tcode) : undefined,
    TSTCT: buildTstct(texts, obj),
    TSTCP: buildTstcp(obj, tcode),
  };
}
