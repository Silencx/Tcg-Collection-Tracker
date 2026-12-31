// =============================================================================
// api/json-files.js — read our own data files once per page.
// =============================================================================

/**
 * A reader for the JSON files under `base`. Concurrent reads share one request, and a
 * missing file is asked for once (null). A request that got no answer, or an error of the
 * server, is not remembered: down for a moment must not mean "no such file" until the next
 * reload.
 */
export function jsonFiles(base) {
  const memo = new Map();
  return function load(file) {
    if (!memo.has(file)) {
      const again = () => {
        memo.delete(file);
        return null;
      };
      memo.set(
        file,
        fetch(new URL(file, base), { cache: 'no-cache' }).then(r => {
          if (r.ok) return r.json().catch(again);
          return r.status >= 500 ? again() : null;
        }, again),
      );
    }
    return memo.get(file);
  };
}
