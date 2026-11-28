import { and, count, desc, eq, gte, inArray, like, lt, or, sum, type SQL } from "drizzle-orm";
import { buildings, payments, shortcodes, tenants } from "@/db/schema";
import { getDb } from "@/lib/db";
import { formatWhen } from "@/lib/format";
import { currentPeriod } from "@/lib/tenants/status";

/**
 * The "All transactions" view: every payment ever received (matched, waiting or ignored), with filters and paging.
 * Filters live in the URL (/payments?tab=transactions&status=ignored&page=2), so a filtered view can be bookmarked or shared.
 */

export const PAGE_SIZE = 25;

export type TxStatus = "matched" | "unmatched" | "ignored";
export type TxHow = "account" | "auto" | "manual";
export type TxRange = "all" | "month" | "last" | "custom";

export type TxFilters = {
  status: TxStatus | ""; how: TxHow | ""; shortcode: string; building: string;
  range: TxRange; from: string; to: string; q: string; page: number;
};

type RawParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const pick = <T extends string>(v: string, allowed: readonly T[]): T | "" => ((allowed as readonly string[]).includes(v) ? (v as T) : "");
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Turns whatever is in the URL into a safe filter object. Unknown or broken values are simply ignored. */
export function parseTxFilters(sp: RawParams): TxFilters {
  const range = pick(one(sp.range), ["all", "month", "last", "custom"] as const) || "all";
  const from = isDate(one(sp.from)) ? one(sp.from) : "";
  const to = isDate(one(sp.to)) ? one(sp.to) : "";
  return {
    status: pick(one(sp.status), ["matched", "unmatched", "ignored"] as const),
    how: pick(one(sp.how), ["account", "auto", "manual"] as const),
    shortcode: one(sp.shortcode).slice(0, 40),
    building: one(sp.building).slice(0, 40),
    range: (from || to) && range === "all" ? "custom" : range, from, to, // typing dates means "custom dates"
    q: one(sp.q).trim().slice(0, 60),
    page: Math.max(1, Math.floor(Number(one(sp.page))) || 1),
  };
}

/** Builds a /payments link that keeps the current filters but changes some of them (e.g. the page number). */
export function txHref(f: TxFilters, change: Partial<TxFilters> = {}): string {
  const x = { ...f, ...change };
  const p = new URLSearchParams({ tab: "transactions" });
  (["status", "how", "shortcode", "building", "q", "from", "to"] as const).forEach((k) => x[k] && p.set(k, x[k]));
  if (x.range !== "all") p.set("range", x.range);
  if (x.page > 1) p.set("page", String(x.page));
  return `/payments?${p.toString()}`;
}

export const hasActiveFilters = (f: TxFilters) => !!(f.status || f.how || f.shortcode || f.building || f.q || f.range !== "all");

const nairobiStart = (ymd: string) => new Date(`${ymd}T00:00:00+03:00`);
const nextDay = (ymd: string) => new Date(nairobiStart(ymd).getTime() + 864e5);
function monthBounds(period: string): { start: Date; end: Date } {
  const [y, m] = period.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { start: nairobiStart(`${period}-01`), end: nairobiStart(`${next}-01`) };
}
function previousPeriod(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

function buildWhere(f: TxFilters): SQL | undefined {
  const c: (SQL | undefined)[] = [];
  if (f.status) c.push(eq(payments.status, f.status));
  if (f.how === "account") c.push(eq(payments.matchMethod, "account"));
  if (f.how === "manual") c.push(eq(payments.matchMethod, "manual"));
  if (f.how === "auto") c.push(inArray(payments.matchMethod, ["learned", "scored", "phone"]));
  if (f.shortcode) c.push(eq(payments.shortcodeId, f.shortcode));
  if (f.building) c.push(eq(tenants.buildingId, f.building));

  if (f.range === "month") { const b = monthBounds(currentPeriod()); c.push(gte(payments.paidAt, b.start), lt(payments.paidAt, b.end)); }
  if (f.range === "last") { const b = monthBounds(previousPeriod(currentPeriod())); c.push(gte(payments.paidAt, b.start), lt(payments.paidAt, b.end)); }
  if (f.range === "custom") {
    if (f.from) c.push(gte(payments.paidAt, nairobiStart(f.from)));
    if (f.to) c.push(lt(payments.paidAt, nextDay(f.to)));
  }
  if (f.q) {
    const t = `%${f.q.replace(/[%_]/g, "")}%`;
    c.push(or(like(payments.mpesaReceipt, t), like(payments.payerName, t), like(payments.billRef, t), like(tenants.name, t)));
  }
  return c.length ? and(...c) : undefined;
}

export type TxRow = {
  id: string; receipt: string; amount: number; time: string; status: TxStatus;
  payer: string | null; billRef: string | null; via: string | null;
  tenantId: string | null; tenant: string | null; house: string | null; building: string | null;
  method: "account" | "learned" | "scored" | "phone" | "manual" | null; reason: string | null;
  source: "c2b" | "reconcile" | "manual"; raw: string | null;
};
export type TxPage = { rows: TxRow[]; total: number; sum: number; page: number; pages: number; from: number; to: number };

/** Pretty-prints the stored payload for the details panel (and caps its size). */
function prettyRaw(raw: string | null): string | null {
  if (!raw) return null;
  try { return JSON.stringify(JSON.parse(raw), null, 2).slice(0, 3000); } catch { return raw.slice(0, 3000); }
}

export async function getTransactions(f: TxFilters): Promise<TxPage> {
  const db = getDb();
  const where = buildWhere(f);
  // The totals use the same joins as the list below, so the count and the rows always agree.
  const [totals] = await db.select({ n: count(), total: sum(payments.amount) }).from(payments)
    .leftJoin(tenants, eq(payments.tenantId, tenants.id)).where(where);
  const total = totals?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(f.page, pages);

  const data = await db.select({ p: payments, tenantName: tenants.name, house: tenants.houseNo, building: buildings.name, sc: shortcodes })
    .from(payments).leftJoin(tenants, eq(payments.tenantId, tenants.id)).leftJoin(buildings, eq(tenants.buildingId, buildings.id))
    .leftJoin(shortcodes, eq(payments.shortcodeId, shortcodes.id))
    .where(where).orderBy(desc(payments.paidAt)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE);

  const rows: TxRow[] = data.map(({ p, tenantName, house, building, sc }) => ({
    id: p.id, receipt: p.mpesaReceipt, amount: p.amount, time: formatWhen(p.paidAt), status: p.status,
    payer: p.payerName, billRef: p.billRef, via: sc ? `${sc.type === "till" ? "Till" : "Paybill"} ${sc.number}` : p.shortcodeNumber,
    tenantId: p.tenantId, tenant: tenantName, house, building, method: p.matchMethod, reason: p.matchReason, source: p.source, raw: prettyRaw(p.raw),
  }));
  return { rows, total, sum: Number(totals?.total ?? 0), page, pages, from: total ? (page - 1) * PAGE_SIZE + 1 : 0, to: (page - 1) * PAGE_SIZE + rows.length };
}

export type TxFilterOptions = { shortcodes: { id: string; label: string }[]; buildings: { id: string; name: string }[] };
export async function getTxFilterOptions(): Promise<TxFilterOptions> {
  const db = getDb();
  const [sc, b] = await Promise.all([
    db.select({ id: shortcodes.id, label: shortcodes.label, type: shortcodes.type, number: shortcodes.number }).from(shortcodes).orderBy(shortcodes.label),
    db.select({ id: buildings.id, name: buildings.name }).from(buildings).orderBy(buildings.name),
  ]);
  return { shortcodes: sc.map((s) => ({ id: s.id, label: `${s.label} (${s.type === "till" ? "Till" : "Paybill"} ${s.number})` })), buildings: b };
}
