import type { Serializable } from '../../../base';
import {
  transportmanagmentSingle,
  type InferTypedSchema,
} from '../../../schemas';

/**
 * Narrow typed body for transport metadata updates.
 *
 * SAP models the update payload as `tm:root` with one direct `tm:request`
 * child. The generated single-transport schema owns XML serialization; this
 * wrapper only narrows the call-site shape to the mutable metadata fields.
 */
export interface TransportUpdateBody {
  root: {
    request: {
      desc?: string;
      target?: string;
      cts_project?: string;
    };
  };
}

type TransportmanagmentSingleBody = InferTypedSchema<
  typeof transportmanagmentSingle
>;

function isTransportUpdateBody(body: unknown): body is TransportUpdateBody {
  if (typeof body !== 'object' || body === null) return false;
  const root = (body as { root?: unknown }).root;
  if (typeof root !== 'object' || root === null) return false;
  const request = (root as { request?: unknown }).request;
  if (typeof request !== 'object' || request === null) return false;
  return ['desc', 'target', 'cts_project'].every((key) => {
    const value = (request as Record<string, unknown>)[key];
    return value === undefined || typeof value === 'string';
  });
}

export const transportUpdateBodySchema: Serializable<TransportUpdateBody> = {
  _infer: undefined as unknown as TransportUpdateBody,
  parse: (raw: string): TransportUpdateBody => {
    const parsed = transportmanagmentSingle.parse(raw);
    if (!isTransportUpdateBody(parsed)) {
      throw new Error('Invalid CTS transport update body');
    }
    const request = parsed.root.request;
    return {
      root: {
        request: {
          ...(request.desc !== undefined ? { desc: request.desc } : {}),
          ...(request.target !== undefined ? { target: request.target } : {}),
          ...(request.cts_project !== undefined
            ? { cts_project: request.cts_project }
            : {}),
        },
      },
    };
  },
  build: (body: TransportUpdateBody): string =>
    transportmanagmentSingle.build(
      body as unknown as TransportmanagmentSingleBody,
    ),
};
