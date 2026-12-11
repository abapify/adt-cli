/**
 * Typed read-only ABAP message class page.
 */

import * as React from 'react';
import { Box, Text } from 'ink';
import type { MenuItem, PageProps, PageResult } from '../../../../../lib/types';
import {
  addHypermediaItems,
  addPackageItem,
  asArray,
  metadataFields,
  yesNo,
} from '../_shared';
import { WindowedRows } from '../../../../../lib/content-window';
import { loadMessageClass, type MessageClassMetadata } from './[slug].loader';

const MSAG_METADATA_ROWS = 7;
const MSAG_SECTION_HEADING_ROWS = 1;
const MSAG_MESSAGE_SURFACE_RESERVE_ROWS =
  MSAG_METADATA_ROWS + MSAG_SECTION_HEADING_ROWS;

function buildMenu(
  url: string,
  messageClass: MessageClassMetadata,
  response: PageProps['response'],
): MenuItem[] {
  const menu: MenuItem[] = [
    { key: 'back', label: 'Back', icon: '←', isBack: true },
  ];
  const seen = new Set<string>();
  addPackageItem(menu, seen, url, messageClass.packageRef);
  addHypermediaItems(menu, seen, url, response);
  return menu;
}

function messageRows(
  messages: MessageClassMetadata['messages'],
): React.ReactNode[] {
  return asArray(messages).map((message) => (
    <Text key={message.msgno}>
      {' '}
      {message.msgno}: {message.msgtext || '(empty)'}{' '}
      <Text dimColor>
        self-explanatory: {yesNo(message.selfexplainatory) ?? '-'}, documented:{' '}
        {yesNo(message.documented) ?? '-'}
      </Text>
    </Text>
  ));
}

function MessageClassContent({
  messageClass,
}: Readonly<{ messageClass: MessageClassMetadata }>): React.ReactNode {
  return (
    <Box flexDirection="column">
      {metadataFields([
        ['Description', messageClass.description],
        ['Type', messageClass.type],
        ['Package', messageClass.packageRef?.name],
        ['Responsible', messageClass.responsible],
        ['Version', messageClass.version],
        ['Master Language', messageClass.masterLanguage],
        ['Language', messageClass.language],
      ])}
      <Text color="yellow">Messages:</Text>
      <WindowedRows
        rows={messageRows(messageClass.messages)}
        surfaceReserveRows={MSAG_MESSAGE_SURFACE_RESERVE_ROWS}
      />
    </Box>
  );
}

export function messageClassPage({
  url,
  response,
}: PageProps): PageResult | null {
  let messageClass: MessageClassMetadata;
  try {
    messageClass = loadMessageClass(response.raw);
  } catch {
    return null;
  }

  return {
    title: `Message Class: ${messageClass.name}`,
    icon: '💬',
    color: 'yellow',
    subtitle: messageClass.version,
    content: (
      <MessageClassContent
        key={url}
        messageClass={messageClass}
      />
    ),
    menu: buildMenu(url, messageClass, response),
    footer:
      '[o] raw body | [e] Eclipse ADT | read-only message class navigation',
  };
}

export default messageClassPage;
