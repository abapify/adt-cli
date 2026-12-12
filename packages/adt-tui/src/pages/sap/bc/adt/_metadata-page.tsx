/**
 * Shared typed read-only page factory for metadata-only ADT objects.
 */

import * as React from 'react';
import { Box } from 'ink';
import type {
  MenuItem,
  PageComponent,
  PageProps,
  PageResult,
} from '../../../../lib/types';
import { WindowedRows } from '../../../../lib/content-window';
import {
  addHypermediaItems,
  addPackageItem,
  lifecycleText,
  metadataFields,
} from './_shared';

interface MetadataObjectRef {
  uri?: string;
  name?: string;
}

export interface MetadataObject {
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

interface MetadataPageConfig<T extends MetadataObject> {
  objectLabel: string;
  icon: string;
  color: string;
  footer: string;
  load: (xml: string) => T;
  extraRows?: (object: T) => Array<[string, unknown]>;
  extraWindowRows?: (object: T) => React.ReactNode[];
  extraMenuItems?: (
    menu: MenuItem[],
    seen: Set<string>,
    url: string,
    object: T,
  ) => void;
}

function buildMetadataMenu<T extends MetadataObject>(
  url: string,
  object: T,
  response: PageProps['response'],
  config: MetadataPageConfig<T>,
): MenuItem[] {
  const menu: MenuItem[] = [
    { key: 'back', label: 'Back', icon: '←', isBack: true },
  ];
  const seen = new Set<string>();
  addPackageItem(menu, seen, url, object.packageRef);
  config.extraMenuItems?.(menu, seen, url, object);
  addHypermediaItems(menu, seen, url, response);
  return menu;
}

function coreMetadataRows<T extends MetadataObject>(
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

function detailWindowRows<T extends MetadataObject>(
  object: T,
  config: MetadataPageConfig<T>,
): React.ReactNode[] {
  return [
    ...metadataFields(config.extraRows?.(object) ?? []),
    ...(config.extraWindowRows?.(object) ?? []),
  ];
}

function MetadataObjectContent<T extends MetadataObject>({
  object,
  config,
}: Readonly<{
  object: T;
  config: MetadataPageConfig<T>;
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

export function createMetadataPage<T extends MetadataObject>(
  config: MetadataPageConfig<T>,
): PageComponent {
  return function metadataPage({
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
      menu: buildMetadataMenu(url, object, response, config),
      footer: config.footer,
    };
  };
}
