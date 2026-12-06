/**
 * Message Class (MSAG) read contract
 *
 * Endpoint: /sap/bc/adt/messageclass/{name}
 * SAP object names are lowercase in the URI and namespace-containing names
 * are URI-encoded as complete path segments.
 */

import { contract, http } from '../../base';
import {
  messageClass as messageClassSchema,
  type InferTypedSchema,
} from '../../schemas';

export type MessageClassResponse = InferTypedSchema<typeof messageClassSchema>;

export { messageClass as messageClassSchema } from '../../schemas';

const contentType = 'application/vnd.sap.adt.mc.messageclass+xml';
const objectName = (name: string) => encodeURIComponent(name.toLowerCase());

export const messageclassContract = contract({
  get: (name: string) =>
    http.get(`/sap/bc/adt/messageclass/${objectName(name)}`, {
      responses: { 200: messageClassSchema },
      headers: { Accept: contentType },
    }),
});

export type MessageclassContract = typeof messageclassContract;
