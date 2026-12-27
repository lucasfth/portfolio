export function applyCurrentResult(
  requests: { isCurrent(id: number): boolean },
  id: number,
  apply: (value: unknown) => void,
): (value: unknown) => void;
