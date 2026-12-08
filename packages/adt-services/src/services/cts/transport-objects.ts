import { resolveTransportObjects } from '@abapify/adk';
import type { AdkContext, TransportObjectSelector } from '@abapify/adk';
import type { AdtClient } from '@abapify/adt-client';

export type CtsTransportObjectFilterValue = string | string[];

export interface CtsTransportObjectRow {
  pgmid?: string;
  type?: string;
  name?: string;
  obj_func?: string;
  source_transport: string;
}

export interface CtsTransportObjectsPayload {
  transports: string[];
  filter: {
    obj_func: CtsTransportObjectFilterValue;
    pgmid: CtsTransportObjectFilterValue;
    type: CtsTransportObjectFilterValue;
  };
  objects: CtsTransportObjectRow[];
}

/**
 * Resolve transport objects through ADK and return the exact payload shape
 * shared by the CLI, fine-grained MCP tool, facade action, and composites.
 */
export async function readCtsTransportObjects(
  client: AdtClient,
  transportNumbers: readonly string[],
  selector: TransportObjectSelector = {},
  ctx?: AdkContext,
): Promise<CtsTransportObjectsPayload> {
  const { objects, sourceTransportMap } = await resolveTransportObjects(
    [...transportNumbers],
    selector,
    ctx ?? { client },
  );
  const fallbackTransport = transportNumbers[0] ?? '';

  return {
    transports: [...transportNumbers],
    filter: {
      obj_func: selector.objFunc ?? '*',
      pgmid: selector.pgmid ?? '*',
      type: selector.type ?? '*',
    },
    objects: objects.map((object) => ({
      pgmid: object.pgmid,
      type: object.type,
      name: object.name,
      obj_func: object.objFunc,
      source_transport: sourceTransportMap.get(object.key) ?? fallbackTransport,
    })),
  };
}
