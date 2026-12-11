/**
 * Shared typed read-only page factory for metadata-only DDIC objects.
 */

import * as React from 'react';
import { Box } from 'ink';
import type {
  MenuItem,
  PageComponent,
  PageProps,
  PageResult,
} from '../../../../../lib/types';
import { WindowedRows } from '../../../../../lib/content-window';
import {
  addHypermediaItems,
  addPackageItem,
  lifecycleText,
  metadataFields,
} from '../_shared';

interface MetadataObjectRef {
  uri?: string;
  name?: string;
}

export interface DdicMetadataObject {
  name: string;
  type: string;
  description?: string;
  packageRef?: MetadataObjectRef;
  responsible?: string;
  version?: string;
  masterLanguage?: string;
  language?: string;
  abapLanguageVersion?: string;
  createdBy?: string;
  createdAt?: string;
  changedBy?: string;
  changedAt?: string;
}

interface DdicMetadataPageConfig<T extends DdicMetadataObject> {
  objectLabel: string;
  icon: string;
  color: string;
  footer: string;
  load: (xml: string) => T;
  extraRows?: (object: T) => Array<[string, unknown]>;
  extraWindowRows?: (object: T) => React.ReactNode[];
}

function buildMetadataMenu<T extends DdicMetadataObject>(
  url: string,
  object: T,
  response: PageProps['response'],
): MenuItem[] {
  const menu: MenuItem[] = [
    { key: 'back', label: 'Back', icon: '←', isBack: true },
  ];
  const seen = new Set<string>();
  addPackageItem(menu, seen, url, object.packageRef);
  addHypermediaItems(menu, seen, url, response);
  return menu;
}

function coreMetadataRows<T extends DdicMetadataObject>(
  object: T,
): Array<[string, unknown]> {
  return [
    ['Description', object.description],
    ['Type', object.type],
    ['Package', object.packageRef?.name],
    ['Responsible', object.responsible],
    ['Version', object.version],
    ['Master Language', object.masterLanguage],
    ['Language', object.language],
    ['ABAP Language', object.abapLanguageVersion],
    ['Created', lifecycleText(object.createdBy, object.createdAt)],
    ['Changed', lifecycleText(object.changedBy, object.changedAt)],
  ];
}

function detailWindowRows<T extends DdicMetadataObject>(
  object: T,
  config: DdicMetadataPageConfig<T>,
): React.ReactNode[] {
  return [
    ...metadataFields(config.extraRows?.(object) ?? []),
    ...(config.extraWindowRows?.(object) ?? []),
  ];
}

function MetadataObjectContent<T extends DdicMetadataObject>({
  object,
  config,
}: Readonly<{
  object: T;
  config: DdicMetadataPageConfig<T>;
}>): React.ReactNode {
  const coreRows = metadataFields(coreMetadataRows(object));
  const detailRows = detailWindowRows(object, config);
  return (
    <Box flexDirection="column">
      {coreRows}
      {detailRows.length > 0 && (
        <WindowedRows
          rows={detailRows}
          surfaceReserveRows={coreRows.length}
        />
      )}
    </Box>
  );
}

export function createDdicMetadataPage<T extends DdicMetadataObject>(
  config: DdicMetadataPageConfig<T>,
): PageComponent {
  return function ddicMetadataPage({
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
        <MetadataObjectContent
          key={url}
          object={object}
          config={config}
        />
      ),
      menu: buildMetadataMenu(url, object, response),
      footer: config.footer,
    };
  };
}
