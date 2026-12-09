/**
 * /sap/bc/cts_abapvcs/repository/<rid>/config
 *
 * Repository configuration endpoints (key/value pairs).
 */

import { http } from '../../base';
import {
  gctsConfigSchema,
  gctsSetConfigBodySchema,
  gctsGenericOkSchema,
} from './schema';
import { encodeGctsPathSegment, gctsRepositoryPath } from './path';

const base = (rid: string) => `${gctsRepositoryPath(rid)}/config`;

/** GET single config value: /repository/<rid>/config/<key>. */
const get = (rid: string, key: string) =>
  http.get(`${base(rid)}/${encodeGctsPathSegment('gCTS config key', key)}`, {
    responses: { 200: gctsConfigSchema },
    headers: { Accept: 'application/json' },
  });

/** POST /repository/<rid>/config — body `{ key, value }`. */
const set = (rid: string) =>
  http.post(base(rid), {
    body: gctsSetConfigBodySchema,
    responses: { 200: gctsGenericOkSchema },
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
  });

/** DELETE /repository/<rid>/config/<key>. */
const del = (rid: string, key: string) =>
  http.delete(`${base(rid)}/${encodeGctsPathSegment('gCTS config key', key)}`, {
    responses: { 200: gctsGenericOkSchema },
    headers: { Accept: 'application/json' },
  });

export const config = {
  get,
  set,
  delete: del,
};

export type ConfigContract = typeof config;
