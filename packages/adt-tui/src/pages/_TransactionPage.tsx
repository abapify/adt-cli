/**
 * Typed read-only transaction page backed by service-verified metadata/AFF
 * evidence. This file is evidence-activated rather than a generated static
 * filesystem route because transaction collections are discovery-mediated.
 */

import * as React from 'react';
import { Box, Text } from 'ink';
import type {
  TransactionAffV1,
  TransactionMetadataPayload,
} from '@abapify/adt-contracts';
import type {
  MenuItem,
  PageProps,
  PageResult,
  VerifiedTransactionSnapshot,
} from '../lib/types';
import { WindowedRows } from '../lib/content-window';
import { getActionName } from '../lib/parser';
import {
  transactionMetadataNameHint,
  transactionUrlMatchesObjectUri,
  verifiedTransactionSnapshotOf,
} from '../lib/transaction-evidence';
import {
  addLinkMenuItem,
  addPackageItem,
  lifecycleText,
  metadataFields,
} from './sap/bc/adt/_shared';

function coreMetadataRows(
  metadata: TransactionMetadataPayload,
): Array<[string, unknown]> {
  return [
    ['Description', metadata.description],
    ['Type', metadata.type],
    ['Package', metadata.packageRef?.name],
    ['Responsible', metadata.responsible],
    ['Version', metadata.version],
    ['Master Language', metadata.masterLanguage],
    ['Language', metadata.language],
    ['ABAP Language', metadata.abapLanguageVersion],
    ['Created', lifecycleText(metadata.createdBy, metadata.createdAt)],
    ['Changed', lifecycleText(metadata.changedBy, metadata.changedAt)],
  ];
}

function dialogRows(
  dialog: NonNullable<
    TransactionAffV1['generalInformation']['dialogTransaction']
  >,
): Array<[string, unknown]> {
  return [
    ['Dialog Program', dialog.programName],
    ['Dialog Dynpro', dialog.programDynnr],
    ['Maintenance Mode', dialog.stvMaintenanceMode],
  ];
}

function reportRows(
  report: NonNullable<
    TransactionAffV1['generalInformation']['reportTransaction']
  >,
): Array<[string, unknown]> {
  return [
    ['Report', report.reportName],
    ['Report Dynpro', report.reportDynnr],
    ['Report Variant', report.reportVariantName],
  ];
}

function targetRows(source: TransactionAffV1): Array<[string, unknown]> {
  const general = source.generalInformation;
  if (general.transactionType === 'dialogTransaction') {
    return general.dialogTransaction
      ? dialogRows(general.dialogTransaction)
      : [];
  }
  if (general.transactionType === 'reportTransaction') {
    return general.reportTransaction
      ? reportRows(general.reportTransaction)
      : [];
  }
  return [];
}

function affRows(source: TransactionAffV1): Array<[string, unknown]> {
  const general = source.generalInformation;
  const ui = source.userInterface?.uiAttributes;
  return [
    ['AFF Description', source.header.description],
    ['AFF Original Language', source.header.originalLanguage],
    ['AFF ABAP Language', source.header.abapLanguageVersion],
    ['Transaction Family', general.transactionType],
    ['Lock Status', general.lockStatus],
    ...targetRows(source),
    ['UI Inheritance', ui?.inheritanceMode],
    ['UI Classification', ui?.uiClassification],
    ['IAC Service', ui?.iacServiceName],
    ['Pervasive Mode', ui?.pervasiveMode],
    ['WebGUI Mode', ui?.webguiMode],
    ['Platin Mode', ui?.platinMode],
    ['Win32 Mode', ui?.win32Mode],
  ];
}

function TransactionContent({
  snapshot,
}: Readonly<{ snapshot: VerifiedTransactionSnapshot }>): React.ReactNode {
  const metadata = snapshot.response.blueSource;
  const coreRows = metadataFields(coreMetadataRows(metadata));
  const affDetailRows = metadataFields(affRows(snapshot.source));
  const detailRows = [
    <Text
      key="aff-heading"
      color="cyan"
    >
      AFF v1 transaction
    </Text>,
    ...affDetailRows,
    <Text
      key="snapshot-evidence"
      dimColor
    >
      Evidence: service consistency-checked metadata/AFF evidence (snapshot
      token only)
    </Text>,
  ];

  return (
    <Box flexDirection="column">
      {coreRows}
      <WindowedRows
        rows={detailRows}
        surfaceReserveRows={coreRows.length}
      />
    </Box>
  );
}

function transactionMenu(
  url: string,
  snapshot: VerifiedTransactionSnapshot,
): MenuItem[] {
  const menu: MenuItem[] = [
    { key: 'back', label: 'Back', icon: '←', isBack: true },
  ];
  const seen = new Set<string>();
  const metadata = snapshot.response.blueSource;
  addPackageItem(menu, seen, url, metadata.packageRef);

  for (const link of metadata.link ?? []) {
    addLinkMenuItem({
      menu,
      seen,
      url,
      href: link.href,
      label: link.title || (link.rel ? getActionName(link.rel) : link.href),
      icon: '🔗',
      info: link.type,
    });
  }
  return menu;
}

function usableSnapshot(
  props: PageProps,
): VerifiedTransactionSnapshot | undefined {
  const snapshot = verifiedTransactionSnapshotOf(props.transaction);
  if (!snapshot) return undefined;
  if (
    !transactionUrlMatchesObjectUri({
      url: props.url,
      objectUri: snapshot.objectUri,
    })
  ) {
    return undefined;
  }

  const hintedName = transactionMetadataNameHint(props.response.raw);
  if (!hintedName) return undefined;
  if (
    snapshot.response.blueSource.name.toUpperCase() !== hintedName.toUpperCase()
  ) {
    return undefined;
  }
  return snapshot;
}

/**
 * Render the narrow supported transaction slice. OO, parameter, and variant
 * families intentionally decline because their family-specific rendering is
 * outside the current typed product slice.
 */
export function transactionPage(props: PageProps): PageResult | null {
  const snapshot = usableSnapshot(props);
  if (!snapshot) return null;

  const family = snapshot.source.generalInformation.transactionType;
  if (family !== 'dialogTransaction' && family !== 'reportTransaction') {
    return null;
  }
  const metadata = snapshot.response.blueSource;

  return {
    title: `Transaction: ${metadata.name}`,
    icon: '⇄',
    color: 'cyan',
    subtitle: metadata.version,
    content: (
      <TransactionContent
        key={props.url}
        snapshot={snapshot}
      />
    ),
    menu: transactionMenu(props.url, snapshot),
    footer:
      '[o] raw body | [e] Eclipse ADT | read-only transaction · dialog/report AFF evidence',
  };
}

export default transactionPage;
