/**
 * Shared typed read-only page factory for source-centric ADT objects.
 */

import * as React from 'react';
import { Box, Text } from 'ink';
import type {
  MenuItem,
  PageComponent,
  PageProps,
  PageResult,
} from '../lib/types';
import {
  addHypermediaItems,
  addLinkMenuItem,
  addObjectStructureItem,
  addPackageItem,
  firstText,
  lifecycleText,
  metadataFields,
  yesNo,
} from './sap/bc/adt/_shared';

interface SourceObjectRef {
  uri?: string;
  name?: string;
}

export interface SourceObjectMetadata {
  name: string;
  type: string;
  description?: string;
  packageRef?: SourceObjectRef;
  responsible?: string;
  version?: string;
  masterLanguage?: string;
  language?: string;
  abapLanguageVersion?: string;
  sourceUri?: string;
  fixPointArithmetic?: boolean;
  activeUnicodeCheck?: boolean;
  createdBy?: string;
  createdAt?: string;
  changedBy?: string;
  changedAt?: string;
  syntaxConfiguration?: {
    language?: {
      description?: string;
    };
  };
}

export interface RelatedObjectLink {
  uri?: string;
  name?: string;
  label: string;
  icon: string;
}

function sourceDisplayName(sourceUri: string): string {
  return (
    sourceUri.replace(/^\.\//, '').split('/').filter(Boolean).at(-1) ??
    sourceUri
  );
}

interface SourceObjectPageConfig<T extends SourceObjectMetadata> {
  objectLabel: string;
  icon: string;
  color: string;
  footer: string;
  load: (xml: string) => T;
  relatedLinks?: (object: T) => RelatedObjectLink[];
  extraRows?: (object: T) => Array<[string, unknown]>;
  /**
   * When true, a missing schema-declared sourceUri remains absent instead of
   * falling back to the conventional source/main path. Existing source-centric
   * object pages keep the legacy default unless they opt in.
   */
  requireDeclaredSourceUri?: boolean;
}

function buildSourceObjectMenu<T extends SourceObjectMetadata>(
  url: string,
  object: T,
  response: PageProps['response'],
  config: SourceObjectPageConfig<T>,
): MenuItem[] {
  const menu: MenuItem[] = [
    { key: 'back', label: 'Back', icon: '←', isBack: true },
  ];
  const seen = new Set<string>();

  const sourceUri =
    object.sourceUri ||
    (config.requireDeclaredSourceUri === true ? undefined : 'source/main');
  if (sourceUri) {
    addLinkMenuItem({
      menu,
      seen,
      url,
      href: sourceUri,
      label: `Source: ${sourceDisplayName(sourceUri)}`,
      icon: '📝',
      info: object.version,
    });
  }
  addObjectStructureItem(menu, seen, url, response);
  addPackageItem(menu, seen, url, object.packageRef);

  for (const ref of config.relatedLinks?.(object) ?? []) {
    if (!ref.uri) continue;
    addLinkMenuItem({
      menu,
      seen,
      url,
      href: ref.uri,
      label: `${ref.label}: ${ref.name ?? ref.uri}`,
      icon: ref.icon,
    });
  }

  addHypermediaItems(menu, seen, url, response);
  return menu;
}

function metadataRows<T extends SourceObjectMetadata>(
  object: T,
  config: SourceObjectPageConfig<T>,
): Array<[string, unknown]> {
  const language = object.syntaxConfiguration?.language;
  return [
    ['Description', object.description],
    ['Type', object.type],
    ['Package', object.packageRef?.name],
    ['Responsible', object.responsible],
    ['Version', object.version],
    ['Master Language', object.masterLanguage],
    ['Language', object.language],
    [
      'ABAP Language',
      firstText(language?.description, object.abapLanguageVersion),
    ],
    ['Fixed Point Arithmetic', yesNo(object.fixPointArithmetic)],
    ['Active Unicode Check', yesNo(object.activeUnicodeCheck)],
    ...(config.extraRows?.(object) ?? []),
    ['Created', lifecycleText(object.createdBy, object.createdAt)],
    ['Changed', lifecycleText(object.changedBy, object.changedAt)],
  ];
}

function SourceObjectContent<T extends SourceObjectMetadata>({
  object,
  config,
}: Readonly<{
  object: T;
  config: SourceObjectPageConfig<T>;
}>): React.ReactNode {
  return (
    <Box flexDirection="column">
      {metadataFields(metadataRows(object, config))}
      {(object.sourceUri || config.requireDeclaredSourceUri !== true) && (
        <Text dimColor>
          Source: {sourceDisplayName(object.sourceUri || 'source/main')}
        </Text>
      )}
    </Box>
  );
}

export function createSourceObjectPage<T extends SourceObjectMetadata>(
  config: SourceObjectPageConfig<T>,
): PageComponent {
  return function sourceObjectPage({
    url,
    response,
  }: PageProps): PageResult | null {
    let object: T;
    try {
      object = config.load(response.raw);
    } catch {
      return null;
    }

    return {
      title: `${config.objectLabel}: ${object.name}`,
      icon: config.icon,
      color: config.color,
      subtitle: object.version,
      content: (
        <SourceObjectContent
          object={object}
          config={config}
        />
      ),
      menu: buildSourceObjectMenu(url, object, response, config),
      footer: config.footer,
    };
  };
}
