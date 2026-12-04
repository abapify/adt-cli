const metadataSnapshotObjectTypes = new Set([
  'DOMA',
  'DTEL',
  'MSAG',
  'PARA',
  'TTYP',
]);

/**
 * Read-only view of the snapshot-capable object-type policy. The backing set
 * stays private so one consumer cannot change manifest or flow behavior for
 * every other consumer by mutating the exported object.
 */
export const METADATA_SNAPSHOT_OBJECT_TYPES: ReadonlySet<string> =
  Object.freeze({
    get size() {
      return metadataSnapshotObjectTypes.size;
    },
    has: (value: string) => metadataSnapshotObjectTypes.has(value),
    entries: () => metadataSnapshotObjectTypes.entries(),
    keys: () => metadataSnapshotObjectTypes.keys(),
    values: () => metadataSnapshotObjectTypes.values(),
    forEach: (
      callbackfn: (
        value: string,
        value2: string,
        set: ReadonlySet<string>,
      ) => void,
      thisArg?: unknown,
    ) => {
      metadataSnapshotObjectTypes.forEach((value) => {
        callbackfn.call(thisArg, value, value, METADATA_SNAPSHOT_OBJECT_TYPES);
      });
    },
    [Symbol.iterator]: () => metadataSnapshotObjectTypes.values(),
  });

export function mainObjectType(type: string): string {
  return type.trim().toUpperCase().split('/')[0] ?? '';
}

interface SnapshotObjectRow {
  pgmid: string;
  type: string;
  name: string;
}

function normalized(value: string): string {
  return value.trim().toUpperCase();
}

function isDirectParaRow(
  original: SnapshotObjectRow,
  repository: SnapshotObjectRow,
): boolean {
  const expectations: readonly (readonly [string, string])[] = [
    [repository.pgmid, 'R3TR'],
    [repository.type, 'PARA'],
    [original.pgmid, 'R3TR'],
    [original.type, 'PARA'],
    [original.name, normalized(repository.name)],
  ];
  return expectations.every(
    ([value, expected]) => normalized(value) === expected,
  );
}

/**
 * Metadata snapshot eligibility is object-type policy plus row evidence.
 * PARA is deliberately narrower than MSAG: no indirect ownership evidence is
 * validated for parameters, so only a direct R3TR/PARA row naming the same
 * repository object may enter the active-head snapshot path. Other rows fail
 * closed through the ordinary unsupported/resolution diagnostics.
 */
export function isMetadataSnapshotRow(
  original: SnapshotObjectRow,
  repository: SnapshotObjectRow,
): boolean {
  const repositoryMainType = mainObjectType(repository.type);
  if (!METADATA_SNAPSHOT_OBJECT_TYPES.has(repositoryMainType)) return false;
  if (repositoryMainType !== 'PARA') return true;
  return isDirectParaRow(original, repository);
}
