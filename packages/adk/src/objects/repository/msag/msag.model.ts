import type { MessageClassResponse } from '@abapify/adt-contracts';
import { MessageClass } from '../../../base/kinds';
import { AdkMainObject } from '../../../base/model';
import { registerObjectType } from '../../../base/registry';

interface MessageClassData {
  name: string;
  type: string;
  description?: string;
  language: string;
  masterLanguage: string;
  responsible?: string;
  masterSystem?: string;
  abapLanguageVersion?: string;
  packageRef: { name: string };
  messages: Array<{ number: string; text: string; language: string }>;
}

type MessageClassPayload = MessageClassResponse['messageClass'];

const endpoint = 'messageclass';

function isPresent(value: string | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasValidClassMetadata(
  messageClass: MessageClassPayload,
  expectedName: string,
): boolean {
  const validations = [
    () => messageClass.name?.toUpperCase() === expectedName.toUpperCase(),
    () => messageClass.type?.split('/')[0] === 'MSAG',
    () => isPresent(messageClass.packageRef?.name),
    () => isPresent(messageClass.language),
    () => isPresent(messageClass.masterLanguage),
  ];
  return validations.every((isValid) => isValid());
}

function toMessageRows(
  messageClass: MessageClassPayload,
): MessageClassData['messages'] {
  const language = messageClass.language ?? '';
  return (messageClass.messages ?? []).map((row) => {
    if (!row.msgno || !/^\d{3}$/.test(row.msgno)) {
      throw new Error('ADT message class returned an incomplete message');
    }
    return {
      number: row.msgno,
      text: row.msgtext ?? '',
      language,
    };
  });
}

function toMessageClassData(
  messageClass: MessageClassPayload,
  expectedName: string,
): MessageClassData {
  if (!hasValidClassMetadata(messageClass, expectedName)) {
    // The marker code lets metadata-load failure classification tell a
    // rejected (mismatched or incomplete) response apart from HTTP and
    // transport failures, which must keep their own diagnostics.
    const error = new Error(
      'ADT message class returned incomplete or mismatched metadata',
    ) as Error & { code: string };
    error.code = 'MSAG_METADATA_MISMATCH';
    throw error;
  }

  return {
    name: messageClass.name,
    type: messageClass.type,
    description: messageClass.description,
    language: messageClass.language ?? '',
    masterLanguage: messageClass.masterLanguage ?? '',
    responsible: messageClass.responsible,
    masterSystem: messageClass.masterSystem,
    abapLanguageVersion: messageClass.abapLanguageVersion,
    packageRef: { name: messageClass.packageRef?.name ?? '' },
    messages: toMessageRows(messageClass),
  };
}

export class AdkMessageClass extends AdkMainObject<
  typeof MessageClass,
  MessageClassData
> {
  readonly kind = MessageClass;

  get objectUri(): string {
    return `/sap/bc/adt/${endpoint}/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  override async load(): Promise<this> {
    const response = await this.ctx.client.adt.messageclass.get(this.name);
    this.setData(toMessageClassData(response.messageClass, this.name));
    return this;
  }
}

registerObjectType('MSAG', MessageClass, AdkMessageClass, { endpoint });
