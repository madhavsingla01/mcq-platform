export function sortedCopy<T>(values: readonly T[], compare: (left: T, right: T) => number): T[] {
  if (typeof values.toSorted === 'function') return values.toSorted(compare);
  return values.slice().sort(compare);
}
