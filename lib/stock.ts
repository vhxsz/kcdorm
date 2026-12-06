export type StockVariant = { name: string; stock?: number | null };
export type StockItem = { stock: number; variants?: StockVariant[] };

const units = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
};

export const hasVariants = (item: Partial<StockItem>) => (item.variants?.length ?? 0) > 0;

/** Sum of the variants' own stock; the database keeps products.stock equal to this. */
export const totalVariantStock = (variants: StockVariant[] = []) =>
  variants.reduce((sum, variant) => sum + units(variant.stock), 0);

/** Units that can still be sold for the chosen variant (or for the product itself when it has none). */
export function availableStock(item: StockItem, variantName: string): number {
  if (!hasVariants(item)) return units(item.stock);
  const variant = item.variants!.find((entry) => entry.name === variantName);
  return variant ? units(variant.stock) : 0;
}

/** True when the product, or any one of its variants, is at or below the threshold. */
export function isLowStock(item: StockItem, threshold = 3): boolean {
  return hasVariants(item)
    ? item.variants!.some((variant) => units(variant.stock) <= threshold)
    : units(item.stock) <= threshold;
}
