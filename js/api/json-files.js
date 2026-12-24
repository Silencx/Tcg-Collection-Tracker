// =============================================================================
// api/json-files.js — read our own data files once per page.
// =============================================================================

/**
 * A reader for the JSON files under `base`. Concurrent reads share one request, and a
 * missing file is asked for once (null). A request that never got an answer is not
 * remembered: offline for a moment must not mean "no such file" until the next reload.
 */
export function jsonFiles(base) {
  const memo = new Map();
  return function load(file) {
    if (!memo.has(file)) {
      memo.set(
        file,
        fetch(new URL(file, base), { cache: 'no-cache' }).then(
          r => (r.ok ? r.json().catch(() => null) : null),
          () => {
            memo.delete(file);
            return null;
          },
        ),
      );
    }
    return memo.get(file);
  };
}
