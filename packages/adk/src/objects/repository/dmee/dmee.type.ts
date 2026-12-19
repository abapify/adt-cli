/** Whether an ADT type string names a DMEE object (main type match).
 *
 * Tolerant of subtypes (`DMEE/K`), whitespace, and case: only the part
 * before the first `/` decides. Used to give packageless DMEE format trees
 * a single deterministic flat layout.
 */
export function isDmeeObjectType(type: string): boolean {
  return type.trim().toUpperCase().split('/')[0] === 'DMEE';
}
