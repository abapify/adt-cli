/** Render a property name as an identifier when possible and a string literal otherwise. */
export function propertyName(name: string): string {
  return /^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u.test(name)
    ? name
    : JSON.stringify(name);
}
