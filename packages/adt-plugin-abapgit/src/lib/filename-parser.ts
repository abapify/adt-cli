/**
 * abapGit filename parsing utilities.
 *
 * Extracted into a standalone module so it can be unit-tested without
 * pulling in the full handler/schema dependency chain.
 */

/**
 * abapGit file naming convention:
 * - XML metadata: {name}.{type}.xml (e.g., zcl_myclass.clas.xml)
 * - AFF JSON metadata: {name}.{type}.json (e.g., zfoo.bdef.json)
 * - Source code: {name}.{type}.abap (e.g., zcl_myclass.clas.abap)
 * - Source includes: {name}.{type}.{suffix}.abap (e.g., zcl_myclass.clas.testclasses.abap)
 * - AFF source files: {name}.{type}.abdl, {name}.{type}.acds, {name}.{type}.asrvd
 */

/**
 * Parse abapGit filename to extract object info
 *
 * Supports both legacy XML metadata (.xml) and AFF JSON metadata (.json),
 * plus source/text file extensions (.abap, .abdl, .acds, .asrvd) and the
 * validated PROG text-pool `.properties` shapes.
 */
const AFF_NAMESPACED_NAME = /^\(([^)]+)\)(.+)$/;

/** Decode the AFF filename namespace form `(nmspc)name` to `/NMSPC/NAME`. */
export function decodeAffObjectName(name: string): string {
  const match = AFF_NAMESPACED_NAME.exec(name);
  return match ? `/${match[1]}/${match[2]}` : name;
}

/** Encode a namespaced SAP object name in AFF filename form. */
export function encodeAffObjectName(name: string): string {
  const match = /^\/([^/]+)\/([^/]+)$/.exec(name);
  const namespace = match?.[1];
  const objectName = match?.[2];
  return namespace && objectName
    ? `(${namespace.toLowerCase()})${objectName.toLowerCase()}`
    : name.toLowerCase();
}

/**
 * Decode URL-escaped object-name bytes in a filename.
 *
 * Upstream `zcl_abapgit_filename_logic=>name_unescape` decodes the namespace
 * escape (`/` is serialized as `#`, so `#ns#cl_demo.clas.abap` round-trips
 * back to `/NS/CL_DEMO`) and runs `cl_http_utility=>unescape_url` over the
 * name segment. The SUSH and SICF serializers escape ASCII spaces as `%20`
 * because classic CTS keys pad the service name to 30 characters (SUSH) or
 * the ICF service name to 15 characters before the 25-character parent GUID
 * (SICF) with 0x20; the reverse mapping must decode them so parsed names
 * match the repository identity again.
 */
const SPACE_ESCAPED_NAME_TYPES = new Set(['sush', 'sicf']);

export function decodeAbapGitObjectName(name: string, type: string): string {
  // Upstream decodes `#` back to `/` for every type; a literal `#` in an
  // ABAP object name is not representable in the escaped filename form.
  const unescaped = name.replaceAll('#', '/');
  return SPACE_ESCAPED_NAME_TYPES.has(type.toLowerCase())
    ? unescaped.replace(/%20/gi, ' ')
    : unescaped;
}

export function parseAbapGitFilename(filename: string): {
  name: string;
  type: string;
  suffix?: string;
  extension: string;
} | null {
  // Match patterns like: name.type.xml, name.type.json, name.type.suffix.abap,
  // name.type.<suffix>.abdl/.acds/.asrvd source files.
  const match =
    /^([^.]+)\.([^.]+)(?:\.([^.]+(?:\.[^.]+)?))?\.(xml|json|abap|abdl|acds|asrvd|properties)$/.exec(
      filename,
    );
  if (!match) return null;

  const [, name, type, suffixOrExt, extension] = match;
  if (!name || !type || !extension) return null;
  const suffix =
    suffixOrExt && suffixOrExt !== extension ? suffixOrExt : undefined;

  // `.properties` is recognized only for the validated PROG text-pool AFF
  // shape. Other `.properties` companions (notably SMIM MIME payloads) must
  // remain binary companions instead of being swallowed by this parser.
  if (
    extension === 'properties' &&
    (type.toLowerCase() !== 'prog' ||
      !/^(texts|selections|headings)\.[a-z]{2}$/.test(suffix ?? ''))
  ) {
    return null;
  }

  // If 4 parts, middle is suffix; if 3 parts, no suffix
  return {
    name: decodeAbapGitObjectName(
      decodeAffObjectName(name),
      type,
    ).toUpperCase(),
    type: type.toUpperCase(),
    suffix,
    extension,
  };
}
