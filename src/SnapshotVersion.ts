// Version numbers on saved snapshots.
//
// Every snapshot format the engine writes carries `version`. Reading accepts the current
// version and every older one, including snapshots saved before versions existed (no
// `version` field, read as 0). A snapshot from a newer engine is refused with a clear
// error instead of being misread.
function snapshotVersion(data: unknown, current: number, what: string): number {
  if (typeof data !== 'object' || data === null) throw new RangeError(`${what} snapshot`);
  const v = (data as { version?: unknown }).version ?? 0;
  if (!Number.isInteger(v) || (v as number) < 0)
    throw new RangeError(`${what} snapshot version ${String(v)}`);
  if ((v as number) > current)
    throw new RangeError(
      `${what} snapshot version ${String(v)} is newer than this engine reads (${current}); update the engine`,
    );
  return v as number;
}

export { snapshotVersion };
