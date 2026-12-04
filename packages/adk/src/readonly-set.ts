/** Immutable live view over a backing set without exposing mutating methods. */
export function readonlySetView<T>(backing: ReadonlySet<T>): ReadonlySet<T> {
  const view: ReadonlySet<T> = {
    get size() {
      return backing.size;
    },
    has: (value: T) => backing.has(value),
    entries: () => backing.entries(),
    keys: () => backing.keys(),
    values: () => backing.values(),
    forEach: (
      callbackfn: (value: T, value2: T, set: ReadonlySet<T>) => void,
      thisArg?: unknown,
    ) => {
      backing.forEach((value) => {
        callbackfn.call(thisArg, value, value, view);
      });
    },
    [Symbol.iterator]: () => backing.values(),
  };
  return Object.freeze(view);
}
