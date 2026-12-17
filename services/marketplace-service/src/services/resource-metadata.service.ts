/** Public contracts represent unavailable resource counts by omission, not null. */
export function publicResourceCounts(metadata: unknown): Record<string, number> {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return {};
  const counts: Record<string, number> = {};
  const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  for (const key of ['pageCount', 'sheetCount', 'rowCount', 'columnCount', 'questionCount', 'availableMedia']) {
    const value: unknown = Reflect.get(metadata, key);
    if (isCount(value)) counts[key] = value;
  }
  const totalQuestions: unknown = Reflect.get(metadata, 'totalQuestions');
  if (counts.questionCount === undefined && isCount(totalQuestions)) counts.questionCount = totalQuestions;
  return counts;
}
