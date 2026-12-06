/**
 * Message class metadata loader backed by the canonical ADT schema.
 */

import {
  messageClassSchema,
  type MessageClassResponse,
} from '@abapify/adt-contracts';

export type MessageClassMetadata = Extract<
  MessageClassResponse,
  { messageClass: unknown }
>['messageClass'];

export function loadMessageClass(xml: string): MessageClassMetadata {
  const parsed = messageClassSchema.parse(xml);
  if (!('messageClass' in parsed)) {
    throw new Error('Message class response does not contain messageClass');
  }
  if (
    typeof parsed.messageClass.name !== 'string' ||
    parsed.messageClass.name.trim().length === 0
  ) {
    throw new Error('Message class response does not contain a name');
  }
  return parsed.messageClass;
}
