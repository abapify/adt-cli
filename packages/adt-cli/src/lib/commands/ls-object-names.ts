export function normalizeAbapgitObjectName(fileNameName: string): string {
  // abapGit writes /NS/ object namespace separators as #ns# in file names.
  return fileNameName.toUpperCase().replaceAll('#', '/');
}

export function normalizeAffObjectName(fileNameName: string): string {
  const namespaced = /^\(([^)]+)\)(.+)$/.exec(fileNameName);
  if (!namespaced) return fileNameName.toUpperCase();
  return `/${namespaced[1]}/${namespaced[2]}`.toUpperCase();
}

export function objectUri(input: { uriPath: string; name: string }): string {
  return `${input.uriPath}/${encodeURIComponent(input.name.toLowerCase())}`;
}
