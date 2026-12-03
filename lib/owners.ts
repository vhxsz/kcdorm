// Internal product owners. Customers never see these values.
export const OWNERS = ["vitor_lucca", "asher"] as const;

export type Owner = (typeof OWNERS)[number];

/** admin = Vitor/Lucca (everything); partner = limited to one owner. */
export type AdminRole = "admin" | "partner";

export const OWNER_LABELS: Record<Owner, string> = {
  vitor_lucca: "Vitor/Lucca",
  asher: "Asher",
};

export function isOwner(value: unknown): value is Owner {
  return typeof value === "string" && (OWNERS as readonly string[]).includes(value);
}
