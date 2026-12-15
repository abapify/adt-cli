/**
 * ADT Function Group Includes Contract
 *
 * Endpoint: /sap/bc/adt/functions/groups/{groupName}/includes/{includeName}
 * Sub-resource of function groups.
 *
 * Embedded function-group includes are child objects of function groups.
 * They carry their own source code and metadata but are accessed through
 * the parent group's URL path, with both names percent-encoded as single
 * path segments (namespaced names stay one encoded segment).
 */

import { http, contract } from '../../base';
import { textPlain } from '../../helpers/text-schema';
import {
  fincludes as fincludesSchema,
  type InferTypedSchema,
} from '../../schemas';

/**
 * Function-group include response type - exported for consumers (ADK, etc.)
 */
export type FunctionIncludeResponse = InferTypedSchema<typeof fincludesSchema>;

const contentType = 'application/vnd.sap.adt.functions.fincludes.v2+xml';
const accept =
  'application/vnd.sap.adt.functions.fincludes.v2+xml, application/vnd.sap.adt.functions.fincludes.v1+xml';

// Base path with speci path parameter (NOT a JS template literal!)
// eslint-disable-next-line no-template-curly-in-string
const basePath = '/sap/bc/adt/functions/groups/${groupName}/includes';

/**
 * /sap/bc/adt/functions/groups/{groupName}/includes
 * CRUD operations for embedded includes within a function group
 */
export const functionIncludesContract = contract({
  /** GET .../includes/{includeName} - Get function-group include metadata */
  // eslint-disable-next-line no-template-curly-in-string
  get: (_groupName: string, _includeName: string) =>
    http.get(basePath + '/${includeName}', {
      responses: { 200: fincludesSchema },
      headers: { Accept: accept },
    }),

  /** POST .../includes - Create function-group include */
  post: (groupName: string, queryOptions?: { corrNr?: string }) =>
    http.post(basePath, {
      body: fincludesSchema,
      responses: { 200: fincludesSchema },
      headers: { Accept: accept, 'Content-Type': contentType },
      query: queryOptions?.corrNr ? { corrNr: queryOptions.corrNr } : undefined,
    }),

  /** PUT .../includes/{includeName} - Update function-group include metadata */
  // eslint-disable-next-line no-template-curly-in-string
  put: (
    groupName: string,
    includeName: string,
    options?: { lockHandle?: string; corrNr?: string },
  ) =>
    http.put(basePath + '/${includeName}', {
      body: fincludesSchema,
      responses: { 200: fincludesSchema },
      headers: { Accept: accept, 'Content-Type': contentType },
      query: {
        ...(options?.lockHandle ? { lockHandle: options.lockHandle } : {}),
        ...(options?.corrNr ? { corrNr: options.corrNr } : {}),
      },
    }),

  /** DELETE .../includes/{includeName} - Delete function-group include */
  // eslint-disable-next-line no-template-curly-in-string
  delete: (
    groupName: string,
    includeName: string,
    options?: { lockHandle?: string; corrNr?: string },
  ) =>
    http.delete(basePath + '/${includeName}', {
      responses: { 204: undefined },
      query: {
        ...(options?.lockHandle ? { lockHandle: options.lockHandle } : {}),
        ...(options?.corrNr ? { corrNr: options.corrNr } : {}),
      },
    }),

  /** POST .../includes/{includeName}?_action=LOCK - Lock function-group include */
  // eslint-disable-next-line no-template-curly-in-string
  lock: (
    groupName: string,
    includeName: string,
    options?: { corrNr?: string; accessMode?: 'MODIFY' | 'SOURCE' },
  ) =>
    http.post(basePath + '/${includeName}', {
      responses: { 200: undefined },
      headers: {
        'X-sap-adt-sessiontype': 'stateful',
        'x-sap-security-session': 'use',
        Accept:
          'application/*,application/vnd.sap.as+xml;charset=UTF-8;dataname=com.sap.adt.lock.result',
      },
      query: {
        _action: 'LOCK',
        accessMode: options?.accessMode ?? 'MODIFY',
        ...(options?.corrNr ? { corrNr: options.corrNr } : {}),
      },
    }),

  /** POST .../includes/{includeName}?_action=UNLOCK - Unlock function-group include */
  // eslint-disable-next-line no-template-curly-in-string
  unlock: (
    groupName: string,
    includeName: string,
    options: { lockHandle: string },
  ) =>
    http.post(basePath + '/${includeName}', {
      responses: { 200: undefined },
      headers: {
        'X-sap-adt-sessiontype': 'stateful',
        'x-sap-security-session': 'use',
      },
      query: {
        _action: 'UNLOCK',
        accessMode: 'MODIFY',
        lockHandle: options.lockHandle,
      },
    }),

  /** Source code operations */
  source: {
    main: {
      /** GET .../includes/{includeName}/source/main - Get source code */
      // eslint-disable-next-line no-template-curly-in-string
      get: (_groupName: string, _includeName: string) =>
        http.get(basePath + '/${includeName}/source/main', {
          responses: { 200: undefined as unknown as string },
          headers: { Accept: 'text/plain' },
        }),

      /** PUT .../includes/{includeName}/source/main - Update source code */
      // eslint-disable-next-line no-template-curly-in-string
      put: (
        groupName: string,
        includeName: string,
        options?: { lockHandle?: string; corrNr?: string },
      ) =>
        http.put(basePath + '/${includeName}/source/main', {
          body: textPlain,
          responses: { 200: undefined as unknown as string },
          headers: { Accept: 'text/plain', 'Content-Type': 'text/plain' },
          query: {
            ...(options?.lockHandle ? { lockHandle: options.lockHandle } : {}),
            ...(options?.corrNr ? { corrNr: options.corrNr } : {}),
          },
        }),
    },
  },
});

export type FunctionIncludesContract = typeof functionIncludesContract;
