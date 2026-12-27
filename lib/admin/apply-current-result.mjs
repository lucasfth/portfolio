// Pure helper for the dashboard's per-source result handling: apply one
// result when its request is still the current one, otherwise drop it.
// Returning a no-op function (never undefined) keeps every caller's
// Promise.resolve(...) chain well-formed.

export function applyCurrentResult(requests, id, apply) {
  return value => {
    if (!requests.isCurrent(id)) return;
    apply(value);
  };
}
