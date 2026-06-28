export type TimedPoint = {
  timestamp: number;
};

export function appendWindow<T extends TimedPoint>(
  items: T[],
  item: T,
  windowMs: number,
  maxItems = 1200,
): T[] {
  const cutoff = item.timestamp - windowMs;
  const next = [...items, item].filter((entry) => entry.timestamp >= cutoff);
  if (next.length <= maxItems) {
    return next;
  }
  return next.slice(next.length - maxItems);
}

export function median(values: number[]): number {
  const finite = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (finite.length === 0) {
    return 0;
  }
  const mid = Math.floor(finite.length / 2);
  if (finite.length % 2 === 0) {
    return (finite[mid - 1] + finite[mid]) / 2;
  }
  return finite[mid];
}

export function percentileRank(values: number[], current: number): number {
  const finite = values.filter(Number.isFinite);
  if (finite.length < 2 || !Number.isFinite(current)) {
    return 0.5;
  }
  const belowOrEqual = finite.filter((value) => value <= current).length;
  return clamp(belowOrEqual / finite.length, 0, 1);
}

export function clamp(value: number, min = 0, max = 1): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

export function min(values: number[]): number {
  const finite = values.filter(Number.isFinite);
  return finite.length ? Math.min(...finite) : 0;
}

export function latestByTimestamp<T extends TimedPoint>(items: T[]): T | undefined {
  return items.reduce<T | undefined>((latest, item) => {
    if (!latest || item.timestamp > latest.timestamp) {
      return item;
    }
    return latest;
  }, undefined);
}
