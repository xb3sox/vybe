/**
 * Runs `task` once per item with at most `limit` running at a time.
 *
 * Resolves only after EVERY item's task has resolved. On the first failure no
 * new task is started, the tasks already running are awaited, and that first
 * error is thrown: a caller that needs all items checked (e.g. before money
 * leaves) can never go on with some of them unchecked.
 */
export const forEachLimited = async <T>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<unknown>,
) => {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new RangeError("limit must be a positive integer.");
  }

  /* One shared iterator: each worker takes the next item when it is free. */
  const queue = items.values();
  const state: { failure?: { error: unknown } } = {};

  const worker = async () => {
    for (const item of queue) {
      if (state.failure) return;
      try {
        await task(item);
      } catch (error) {
        state.failure ??= { error };
        return;
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  if (state.failure) throw state.failure.error;
};
