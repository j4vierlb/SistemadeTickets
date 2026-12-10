/** Builds a SQL CHECK expression restricting a column to the values of a string enum. */
export function checkIn(
  column: string,
  values: Record<string, string>,
  nullable = false,
): string {
  const list = Object.values(values)
    .map((value) => `'${value}'`)
    .join(', ');
  const expression = `"${column}" IN (${list})`;
  return nullable ? `"${column}" IS NULL OR ${expression}` : expression;
}
