import { basename, dirname, posix } from 'node:path';
import type { FormatPlugin, MaterializedFormatFile } from '@abapify/adt-plugin';
import type { ObjectDescriptor } from './schemas';
import { readRegularText } from './repository';
import { parseOwnedProgTextPoolFilename } from './prog-text-pool';
import { AdtFlowError, type FlowObjectIdentity } from './types';

/** Text-pool components whose legacy items live inside `<name>.prog.xml`. */
const PROG_TEXT_POOL_COMPONENTS: ReadonlySet<string> = new Set([
  'headings',
  'selections',
  'symbols',
]);

interface PreservationInput {
  root: string;
  identity: FlowObjectIdentity;
  format: FormatPlugin;
  selectedComponents: ReadonlySet<string>;
  /**
   * Components the manifest proved absent at the requested scope boundary
   * (e.g. an include a later transport created). A missing manifest entry
   * only means "not selected" and is preserved; proven absence is exact, so
   * these components are never carried forward — the stale file is dropped
   * from the desired set (reconciliation removes it) and its saved
   * selection is not retained.
   */
  absentComponents?: ReadonlySet<string>;
  existingPaths: readonly string[];
  files: readonly MaterializedFormatFile[];
  previous?: ObjectDescriptor;
  /**
   * Legacy abapgit mode folds `PROG/PX` text pools into the owning `PROG`
   * identity: unselected text-pool categories live inside `<name>.prog.xml`
   * instead of dedicated `.properties` files.
   */
  legacyProgTextPool?: boolean;
  /**
   * Legacy abapgit mode folds `CLAS/PX` text pools into the owning `CLAS`
   * identity: unselected `symbols` live inside `<name>.clas.xml` `<TPOOL>`
   * instead of a dedicated file.
   */
  legacyClasTextPool?: boolean;
}

function identityType(input: PreservationInput): string {
  return input.identity.type.toUpperCase();
}

/** Folded legacy text-pool owner: `PROG` identity carrying `<TPOOL>` XML. */
function isLegacyProgTextPoolOwner(input: PreservationInput): boolean {
  return identityType(input) === 'PROG' && input.legacyProgTextPool === true;
}

/** Folded legacy text-pool owner: `CLAS` identity carrying `<TPOOL>` XML. */
function isLegacyClasTextPoolOwner(input: PreservationInput): boolean {
  return identityType(input) === 'CLAS' && input.legacyClasTextPool === true;
}

function classFilename(input: PreservationInput, path: string) {
  const parsed = input.format.parseFilename?.(basename(path));
  if (parsed?.type.toUpperCase() !== 'CLAS') return undefined;
  return parsed.name.toUpperCase() === input.identity.name.toUpperCase()
    ? parsed
    : undefined;
}

function progFilename(input: PreservationInput, path: string) {
  const parsed = input.format.parseFilename?.(basename(path));
  if (parsed?.type.toUpperCase() !== 'PROG') return undefined;
  return parsed.name.toUpperCase() === input.identity.name.toUpperCase()
    ? parsed
    : undefined;
}

function textPoolFilename(input: PreservationInput, path: string) {
  return parseOwnedProgTextPoolFilename(
    input.format,
    path,
    input.identity.name,
  );
}

function ownedComponentFilename(input: PreservationInput, path: string) {
  const type = identityType(input);
  if (type === 'PROG/PX') return textPoolFilename(input, path);
  if (isLegacyProgTextPoolOwner(input)) return progFilename(input, path);
  return classFilename(input, path);
}

function unselectedClassComponent(input: PreservationInput, path: string) {
  const parsed = classFilename(input, path);
  if (parsed?.extension !== 'abap') return undefined;
  const sourceKeys = input.format.getHandler('CLAS')?.suffixToSourceKey;
  const suffix = parsed.suffix?.toLowerCase();
  const component = suffix ? (sourceKeys?.[suffix] ?? suffix) : 'main';
  return input.selectedComponents.has(component) ? undefined : component;
}

function unselectedTextPoolComponent(input: PreservationInput, path: string) {
  const parsed = textPoolFilename(input, path);
  const segment = parsed?.suffix?.split('.')[0]?.toLowerCase();
  const component = segment === 'texts' ? 'symbols' : segment;
  if (
    component !== 'symbols' &&
    component !== 'selections' &&
    component !== 'headings'
  ) {
    return undefined;
  }
  return input.selectedComponents.has(component) ? undefined : component;
}

/**
 * Unselected owned source component for one existing file. Legacy folded
 * PROG owners behave like classes: only the `.prog.abap` main source is a
 * separate file, while text-pool categories ride inside `<name>.prog.xml`.
 * Components proven absent at the scope boundary are never preserved —
 * see `PreservationInput.absentComponents`.
 */
function unselectedComponent(input: PreservationInput, path: string) {
  const type = identityType(input);
  if (type === 'PROG/PX') return unselectedTextPoolComponent(input, path);
  if (isLegacyProgTextPoolOwner(input)) {
    return unselectedProgComponent(input, path);
  }
  const component = unselectedClassComponent(input, path);
  if (component === undefined) return undefined;
  return input.absentComponents?.has(component) ? undefined : component;
}

function unselectedProgComponent(input: PreservationInput, path: string) {
  const parsed = progFilename(input, path);
  if (parsed?.extension !== 'abap') return undefined;
  return input.selectedComponents.has('main') ? undefined : 'main';
}

async function retainedSource(
  input: PreservationInput,
  path: string,
  targetPath: string,
  component: string,
): Promise<MaterializedFormatFile> {
  const content = await readRegularText(input.root, path);
  if (content === undefined) {
    throw new AdtFlowError(
      'working_tree_diverged',
      'An unselected owned component disappeared before preservation.',
      { object: input.identity.canonical, path },
    );
  }
  return {
    path: targetPath,
    content,
    role: 'source',
    sourceComponent: component,
  };
}

function retainedSelections(
  input: PreservationInput,
  components: ReadonlySet<string>,
) {
  // Legacy files have no invented SAP version. Indexed parts keep their own version.
  return (input.previous?.selections ?? []).filter((selection) =>
    components.has(selection.component),
  );
}

/**
 * Selections of text-pool categories preserved inside the re-serialized
 * `<name>.prog.xml`/`<name>.clas.xml`: every indexed category the transport
 * neither selected nor deleted keeps the version whose bytes stay
 * materialized. Only the folded legacy PROG/CLAS owners need this — AFF
 * text-pool categories keep their own `.properties` files and are retained
 * with them. Class companions selected alongside or without `symbols`
 * (main/definitions/implementations/...) are retained by the ordinary
 * unselected-file path; `symbols` itself has no file and rides the XML.
 */
function preservedTextPoolSelections(
  input: PreservationInput,
): ObjectDescriptor['selections'] {
  if (!input.previous) return [];
  if (isLegacyProgTextPoolOwner(input)) {
    return input.previous.selections.filter(
      (selection) =>
        PROG_TEXT_POOL_COMPONENTS.has(selection.component) &&
        !input.selectedComponents.has(selection.component),
    );
  }
  if (isLegacyClasTextPoolOwner(input)) {
    return input.previous.selections.filter(
      (selection) =>
        selection.component === 'symbols' &&
        !input.selectedComponents.has(selection.component),
    );
  }
  return [];
}

function mergedSelections(
  input: PreservationInput,
  retainedComponents: ReadonlySet<string>,
): ObjectDescriptor['selections'] {
  const selections = retainedSelections(input, retainedComponents);
  for (const selection of preservedTextPoolSelections(input)) {
    if (
      !selections.some((existing) => existing.component === selection.component)
    ) {
      selections.push(selection);
    }
  }
  return selections;
}

function isSupportedPreservationOwner(input: PreservationInput): boolean {
  return (
    ['CLAS', 'PROG/PX'].includes(identityType(input)) ||
    isLegacyProgTextPoolOwner(input)
  );
}

/** Directory preserved files land in: the materialized or existing anchor. */
function preservationTargetDirectory(
  input: PreservationInput,
): string | undefined {
  const anchor = input.files.find((file) =>
    ownedComponentFilename(input, file.path),
  );
  if (anchor) return dirname(anchor.path);
  const existingAnchor = input.existingPaths.find((path) =>
    ownedComponentFilename(input, path),
  );
  return existingAnchor === undefined ? undefined : dirname(existingAnchor);
}

interface RetainedFiles {
  files: MaterializedFormatFile[];
  components: Set<string>;
}

async function retainUnselectedFiles(
  input: PreservationInput,
  targetDirectory: string,
): Promise<RetainedFiles> {
  const materializedPaths = new Set(input.files.map((file) => file.path));
  const retainedPaths = new Set<string>();
  const components = new Set<string>();
  const planned: Array<{
    path: string;
    targetPath: string;
    component: string;
  }> = [];
  for (const path of input.existingPaths) {
    const component = unselectedComponent(input, path);
    if (component === undefined) continue;
    const targetPath = posix.join(targetDirectory, basename(path));
    if (materializedPaths.has(targetPath)) continue;
    if (retainedPaths.has(targetPath)) {
      throw new AdtFlowError(
        'path_collision',
        'Legacy object components have an ambiguous destination.',
        { object: input.identity.canonical, path: targetPath },
      );
    }
    planned.push({ path, targetPath, component });
    retainedPaths.add(targetPath);
    components.add(component);
  }
  const files = await Promise.all(
    planned.map((entry) =>
      retainedSource(input, entry.path, entry.targetPath, entry.component),
    ),
  );
  return { files, components };
}

/** Keep baseline owned parts which this transport did not select or delete. */
export async function preserveUnselectedClassComponents(
  input: PreservationInput,
): Promise<{
  files: MaterializedFormatFile[];
  selections: ObjectDescriptor['selections'];
}> {
  const files = [...input.files];
  if (!isSupportedPreservationOwner(input)) return { files, selections: [] };
  const targetDirectory = preservationTargetDirectory(input);
  if (targetDirectory === undefined) return { files, selections: [] };
  const retained = await retainUnselectedFiles(input, targetDirectory);
  files.push(...retained.files);
  return { files, selections: mergedSelections(input, retained.components) };
}
