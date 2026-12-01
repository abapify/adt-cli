import { parseXml } from '@abapify/adt-schemas';
import { MessageClass } from '../../../base/kinds';
import { AdkMainObject } from '../../../base/model';
import { registerObjectType } from '../../../base/registry';

// The message-class resource is advertised by ADT discovery. This schema
// describes the read response fields used by the abapGit MSAG handler.
const stringAttribute = <Name extends string>(name: Name) => ({
  name,
  type: 'xs:string' as const,
});
const messageType = {
  name: 'Message',
  attribute: [
    stringAttribute('msgno'),
    stringAttribute('msgtext'),
    stringAttribute('language'),
  ],
} as const;
const messageClassSchema = {
  element: [{ name: 'messageClass', type: 'MessageClass' }],
  complexType: [
    {
      name: 'MessageClass',
      attribute: [
        stringAttribute('name'),
        stringAttribute('type'),
        stringAttribute('description'),
        stringAttribute('language'),
        stringAttribute('masterLanguage'),
      ],
      sequence: {
        element: [
          { name: 'packageRef', type: 'PackageReference', minOccurs: '0' },
          {
            name: 'messages',
            type: 'Message',
            minOccurs: '0',
            maxOccurs: 'unbounded',
          },
        ],
      },
    },
    { name: 'PackageReference', attribute: [stringAttribute('name')] },
    messageType,
  ],
} as const;
const messageDetailSchema = {
  element: [{ name: 'message', type: 'Message' }],
  complexType: [messageType],
} as const;

interface MessageClassData {
  name: string;
  type: string;
  description?: string;
  language: string;
  masterLanguage: string;
  packageRef: { name: string };
  messages: Array<{ number: string; text: string; language: string }>;
}

const endpoint = 'messageclass';
const maxMessageClassBytes = 2 * 1024 * 1024;
const maxMessageDetailBytes = 32 * 1024;

export class AdkMessageClass extends AdkMainObject<
  typeof MessageClass,
  MessageClassData
> {
  readonly kind = MessageClass;

  get objectUri(): string {
    return `/sap/bc/adt/${endpoint}/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  override async load(): Promise<this> {
    const xml = await this.ctx.client.readTextBounded(
      this.objectUri,
      maxMessageClassBytes,
    );
    const { messageClass } = parseXml(messageClassSchema, xml);
    const { name, type, description, language, masterLanguage, packageRef } =
      messageClass;
    if (
      !name ||
      name.toUpperCase() !== this.name.toUpperCase() ||
      !type ||
      type.split('/')[0] !== 'MSAG' ||
      !packageRef?.name?.trim() ||
      !language?.trim() ||
      !masterLanguage?.trim()
    ) {
      throw new Error(
        'ADT message class returned incomplete or mismatched metadata',
      );
    }

    const messages: MessageClassData['messages'] = [];
    for (const row of messageClass.messages ?? []) {
      if (!row.msgno || !/^\d{3}$/.test(row.msgno)) {
        throw new Error('ADT message class returned an incomplete message');
      }
      messages.push({
        number: row.msgno,
        text: row.msgtext ?? (await this.loadMessageText(row.msgno)),
        language: row.language || language,
      });
    }
    this.setData({
      name,
      type,
      description,
      language,
      masterLanguage,
      packageRef: { name: packageRef.name },
      messages,
    });
    return this;
  }

  private async loadMessageText(number: string): Promise<string> {
    try {
      const xml = await this.ctx.client.readTextBounded(
        `${this.objectUri}/messages/${number}`,
        maxMessageDetailBytes,
      );
      const { message } = parseXml(messageDetailSchema, xml);
      if (message?.msgno !== number || typeof message.msgtext !== 'string') {
        throw new Error(
          'ADT message detail returned incomplete or mismatched metadata',
        );
      }
      return message.msgtext;
    } catch (cause) {
      // The class was found. A missing detail cannot establish class deletion.
      throw new Error('ADT message class returned an incomplete message', {
        cause,
      });
    }
  }
}

registerObjectType('MSAG', MessageClass, AdkMessageClass, { endpoint });
