/**
 * Map an ABAP object identity to a filename that abaplint artifact
 * resolution recognizes as a real object artifact.
 *
 * abaplint only parses files whose names follow object-artifact conventions
 * such as `<name>.clas.abap` or `<name>.prog.abap`; a bare `<name>.abap`
 * input is not attached to any object and produces no diagnostics at all,
 * which silently disables blocking gates built on lint results.
 */

export interface LintArtifactInput {
  objectName?: string;
  objectType?: string;
  objectUri?: string;
}

function inferTypeFromUri(objectUri: string): string | undefined {
  const uri = objectUri.toLowerCase();
  if (uri.includes('/oo/classes/')) return 'CLAS';
  if (uri.includes('/oo/interfaces/')) return 'INTF';
  if (uri.includes('/programs/')) return 'PROG';
  if (uri.includes('/ddic/ddl/sources/')) return 'DDLS';
  if (uri.includes('/ddic/dcl/sources/')) return 'DCLS';
  if (uri.includes('/acm/dcl/sources/')) return 'DCLS';
  if (uri.includes('/bo/behaviordefinitions/')) return 'BDEF';
  if (uri.includes('/ddic/srvd/sources/')) return 'SRVD';
  return undefined;
}

function artifactBasename(objectName: string | undefined): string {
  // abaplint encodes namespaces with '#' in artifact filenames.
  return (objectName ?? 'anonymous').toLowerCase().replaceAll('/', '#');
}

/**
 * Resolve the lint artifact filename for an object. Explicit `objectType`
 * wins; otherwise the type is inferred conservatively from the resolved ADT
 * object URI. CDS-family and behavior artifacts use their own abaplint source
 * artifact suffixes instead of being mis-parsed as ABAP programs. Unknown or
 * unsupported types fall back to a program artifact, which still parses the
 * full source as ABAP — the fallback never weakens parser-based gates.
 */
export function lintArtifactFilename(input: LintArtifactInput): string {
  const name = artifactBasename(input.objectName);
  const type = (
    input.objectType ??
    (input.objectUri ? inferTypeFromUri(input.objectUri) : undefined) ??
    ''
  )
    .toUpperCase()
    .split('/')[0];

  switch (type) {
    case 'CLAS':
      return `${name}.clas.abap`;
    case 'INTF':
      return `${name}.intf.abap`;
    case 'DDLS':
      return `${name}.ddls.asddls`;
    case 'DCLS':
      return `${name}.dcls.asdcls`;
    case 'BDEF':
      return `${name}.bdef.asbdef`;
    case 'SRVD':
      return `${name}.srvd.asrvd`;
    default:
      return `${name}.prog.abap`;
  }
}
