/** A JQL string literal: backslashes and quotes escaped so a value can never end the string early. */
export const quoteJql = (value: string): string => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
