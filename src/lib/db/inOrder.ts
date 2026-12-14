/**
 * Await queries one after another, with the same result shape as Promise.all.
 * Use it inside an interactive transaction: the transaction has one connection, and the `pg`
 * driver (Prisma 7) warns about overlapping queries on one connection and will refuse them in pg 9.
 * Prisma queries start only when awaited, so passing them in an array does not start them early.
 * @param values - Queries (or other values) to await, in order.
 * @returns Their results, in the same order.
 */
export const inOrder = async <T extends readonly unknown[] | []>(
  values: T,
): Promise<{ -readonly [P in keyof T]: Awaited<T[P]> }> => {
  const results: unknown[] = [];
  for (const value of values) results.push(await value);
  return results as { -readonly [P in keyof T]: Awaited<T[P]> };
};
