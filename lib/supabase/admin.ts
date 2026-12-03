import "server-only";
import { createClient, type User } from "@supabase/supabase-js";
import { isOwner, type Owner } from "@/lib/owners";

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Supabase server credentials are missing");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function requireUser(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data: { user }, error } = await createAdminClient().auth.getUser(token);
  return error ? null : user;
}

export type AdminRole = "admin" | "partner";

export type AdminContext = {
  user: User;
  businessId: string;
  role: AdminRole;
  /** Set for partners: the only owner whose products and sales they can reach. */
  owner: Owner | null;
};

export async function requireAdmin(request: Request): Promise<AdminContext | null> {
  const user = await requireUser(request);
  if (!user) return null;
  const { data } = await createAdminClient()
    .from("admin_users")
    .select("business_id,role,owner")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!data) return null;
  if (data.role === "partner") {
    // A partner without a valid owner would otherwise see everything.
    if (!isOwner(data.owner)) return null;
    return { user, businessId: data.business_id, role: "partner", owner: data.owner };
  }
  return { user, businessId: data.business_id, role: "admin", owner: null };
}

/** Only the main administrators (Vitor/Lucca). */
export async function requireFullAdmin(request: Request): Promise<AdminContext | null> {
  const admin = await requireAdmin(request);
  return admin?.role === "admin" ? admin : null;
}

/** The owner an administrator is limited to, or null for all owners. */
export function ownerScope(admin: AdminContext): Owner | null {
  return admin.role === "partner" ? admin.owner : null;
}
