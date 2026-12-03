/**
 * Turns per-product unit sales into a public ranking (1 = best seller) for the
 * top sold products, so the storefront can show best sellers without
 * revealing how many units anyone sold.
 */
export function popularityRanks(sales: Map<string, number>, limit = 10): Map<string, number> {
  const ranked = Array.from(sales.entries())
    .filter(([, quantity]) => quantity > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);
  return new Map(ranked.map(([id], index) => [id, index + 1]));
}
