/**
 * Builds a "contains" pattern for ILIKE from user input, escaping the wildcard
 * characters so a search for "100%" matches the text and not everything.
 */
export function containsPattern(input: string): string {
  return `%${input.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}
