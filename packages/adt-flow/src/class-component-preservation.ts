import { basename, dirname, posix } from 'node:path';
import type { FormatPlugin, MaterializedFormatFile } from '@abapify/adt-plugin';
import type { ObjectDescriptor } from './schemas';
import { readRegularText } from './repository';
import { AdtFlowError, type FlowObjectIdentity } from './types';

interface PreservationInput {
  root: string;
  identity: FlowObjectIdentity;
  format: FormatPlugin;
  selectedComponents: ReadonlySet<string>;
  existingPaths: readonly string[];
  files: readonly MaterializedFormatFile[];
  previous?: ObjectDescriptor;
}

function classFilename(input: PreservationInput, path: string) {
  const parsed = input.format.parseFilename?.(basename(path));
  if (parsed?.type.toUpperCase() !== 'CLAS') return undefined;
  return parsed.name.toUpperCase() === input.identity.name.toUpperCase()
    ? parsed
    : undefined;
}

function textPoolFilename(input: PreservationInput, path: string) {
  const parsed = input.format.parseFilename?.(basename(path));
  if (parsed?.type.toUpperCase() !== 'PROG') return undefined;
  if (parsed.name.toUpperCase() !== input.identity.name.toUpperCase()) {
    return undefined;
  }
  if (parsed.extension !== 'properties') return undefined;
  if (!/^(texts|selections|headings)\.[a-z]{2}$/i.test(parsed.suffix ?? '')) {
    return undefined;
  }
  return parsed;
}

function ownedComponentFilename(input: PreservationInput, path: string) {
  return input.identity.type.toUpperCase() === 'PROG/PX'
    ? textPoolFilename(input, path)
    : classFilename(input, path);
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

function unselectedComponent(input: PreservationInput, path: string) {
  return input.identity.type.toUpperCase() === 'PROG/PX'
    ? unselectedTextPoolComponent(input, path)
    : unselectedClassComponent(input, path);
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

/** Keep baseline owned parts which this transport did not select or delete. */
export async function preserveUnselectedClassComponents(
  input: PreservationInput,
): Promise<{
  files: MaterializedFormatFile[];
  selections: ObjectDescriptor['selections'];
}> {
  const files = [...input.files];
  const supportedOwner = ['CLAS', 'PROG/PX'].includes(
    input.identity.type.toUpperCase(),
  );
  if (!supportedOwner) return { files, selections: [] };

  const anchor = files.find((file) => ownedComponentFilename(input, file.path));
  const existingAnchor = input.existingPaths.find((path) =>
    ownedComponentFilename(input, path),
  );
  const targetDirectory = anchor
    ? dirname(anchor.path)
    : existingAnchor
      ? dirname(existingAnchor)
      : undefined;
  if (!targetDirectory) return { files, selections: [] };

  const materializedPaths = new Set(files.map((file) => file.path));
  const retainedPaths = new Set<string>();
  const retainedComponents = new Set<string>();
  const retained: Array<{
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
    retained.push({ path, targetPath, component });
    retainedPaths.add(targetPath);
    retainedComponents.add(component);
  }
  files.push(
    ...(await Promise.all(
      retained.map((entry) =>
        retainedSource(input, entry.path, entry.targetPath, entry.component),
      ),
    )),
  );
  return { files, selections: retainedSelections(input, retainedComponents) };
}
