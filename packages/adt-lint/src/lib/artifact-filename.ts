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

const URI_TYPE_MARKERS = [
  ['/oo/classes/', 'CLAS'],
  ['/oo/interfaces/', 'INTF'],
  ['/programs/', 'PROG'],
  ['/ddic/ddl/sources/', 'DDLS'],
  ['/ddic/dcl/sources/', 'DCLS'],
  ['/acm/dcl/sources/', 'DCLS'],
  ['/bo/behaviordefinitions/', 'BDEF'],
  ['/ddic/srvd/sources/', 'SRVD'],
] as const;

const ARTIFACT_SUFFIX_BY_TYPE: Record<string, string> = {
  CLAS: 'clas.abap',
  INTF: 'intf.abap',
  DDLS: 'ddls.asddls',
  DCLS: 'dcls.asdcls',
  BDEF: 'bdef.asbdef',
  SRVD: 'srvd.asrvd',
};

function inferTypeFromUri(objectUri: string): string | undefined {
  const uri = objectUri.toLowerCase();
  return URI_TYPE_MARKERS.find(([marker]) => uri.includes(marker))?.[1];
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

  return `${name}.${ARTIFACT_SUFFIX_BY_TYPE[type] ?? 'prog.abap'}`;
}
