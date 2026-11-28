import Link from "next/link";
import { Ban, Check, ChevronLeft, ChevronRight, Clock3, Search, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { MatchBadge } from "@/components/payments/match-badge";
import { RestoreButton } from "@/components/payments/transaction-actions";
import { money } from "@/lib/format";
import { hasActiveFilters, txHref, type TxFilterOptions, type TxFilters, type TxPage, type TxRow } from "@/lib/payments/transactions";

const field = "h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 md:h-9 md:text-xs";
const label = "mb-1 block text-xs font-medium text-muted-foreground";

const STATUS: Record<TxRow["status"], { text: string; variant: "default" | "secondary" | "outline" }> = {
  matched: { text: "Matched", variant: "default" },
  unmatched: { text: "Waiting for a tenant", variant: "secondary" },
  ignored: { text: "Ignored", variant: "outline" },
};

function howMatched(r: TxRow): string | null {
  if (r.status !== "matched") return null;
  if (r.method === "account") return "Matched by account number";
  if (r.method === "manual") return "Matched by you";
  if (r.method === "learned" || r.method === "scored" || r.method === "phone") return "Matched automatically";
  return null;
}

/** Filters are a plain GET form: no JavaScript needed, and every filtered view has its own shareable URL. */
function Filters({ f, options }: { f: TxFilters; options: TxFilterOptions }) {
  return (
    <form method="get" action="/payments" className="grid gap-3 border-b border-border px-4 py-4 sm:px-5 sm:grid-cols-2 lg:grid-cols-4">
      <input type="hidden" name="tab" value="transactions" />
      <div className="sm:col-span-2">
        <label htmlFor="tx-q" className={label}>Search</label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input id="tx-q" name="q" defaultValue={f.q} placeholder="Receipt code, payer, account number or tenant" className={`${field} pl-9`} />
        </div>
      </div>
      <div>
        <label htmlFor="tx-status" className={label}>Status</label>
        <select id="tx-status" name="status" defaultValue={f.status} className={field}>
          <option value="">All</option><option value="matched">Matched</option><option value="unmatched">Waiting for a tenant</option><option value="ignored">Ignored</option>
        </select>
      </div>
      <div>
        <label htmlFor="tx-how" className={label}>How it was matched</label>
        <select id="tx-how" name="how" defaultValue={f.how} className={field}>
          <option value="">Any way</option><option value="account">Account number</option><option value="auto">Automatically (tills)</option><option value="manual">By you</option>
        </select>
      </div>
      <div>
        <label htmlFor="tx-sc" className={label}>Paybill or till</label>
        <select id="tx-sc" name="shortcode" defaultValue={f.shortcode} className={field}>
          <option value="">All</option>{options.shortcodes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="tx-b" className={label}>Building</label>
        <select id="tx-b" name="building" defaultValue={f.building} className={field}>
          <option value="">All</option>{options.buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="tx-range" className={label}>When</label>
        <select id="tx-range" name="range" defaultValue={f.range} className={field}>
          <option value="all">All time</option><option value="month">This month</option><option value="last">Last month</option>
          {f.range === "custom" && <option value="custom">Custom dates</option>}
        </select>
      </div>
      <div>
        <label htmlFor="tx-from" className={label}>From date</label>
        <input id="tx-from" type="date" name="from" defaultValue={f.from} className={field} />
      </div>
      <div>
        <label htmlFor="tx-to" className={label}>To date</label>
        <input id="tx-to" type="date" name="to" defaultValue={f.to} className={field} />
      </div>
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
        <button type="submit" className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary/90 md:h-9 md:text-xs">Apply filters</button>
        {hasActiveFilters(f) && <Link href="/payments?tab=transactions" className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground hover:text-foreground md:h-9 md:text-xs">Clear filters</Link>}
      </div>
    </form>
  );
}

function Row({ r }: { r: TxRow }) {
  const st = STATUS[r.status];
  const how = howMatched(r);
  const Icon = r.status === "matched" ? Check : r.status === "ignored" ? Ban : Clock3;
  const auto = r.status === "matched" && (r.method === "learned" || r.method === "scored" || r.method === "phone");
  return (
    <div className="border-t border-border first:border-t-0">
      <div className="payment-row">
        <div className="payment-check" style={r.status === "matched" ? undefined : r.status === "ignored" ? { background: "var(--muted)", color: "var(--muted-foreground)" } : { background: "color-mix(in srgb, var(--destructive) 10%, white)", color: "var(--destructive)" }}>
          <Icon className="size-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate text-xs font-medium">{r.tenant ?? r.payer ?? "Unknown payer"}</span>
            <Badge variant={st.variant} className="font-normal">{st.text}</Badge>
          </div>
          <div className="mt-1 truncate text-xs text-muted-foreground">
            {r.tenant ? `${r.house ?? "No house number"} · ${r.building ?? ""}` : r.billRef ? `Account typed: ${r.billRef}` : "No account number"}
            {r.via ? ` · ${r.via}` : ""} <span className="mx-1 text-border">·</span><span className="font-mono">{r.receipt}</span>
          </div>
          {how && <div className="mt-0.5 text-xs text-muted-foreground">{how}</div>}
          {auto && <MatchBadge paymentId={r.id} reason={r.reason} />}
          {r.status === "ignored" && <div className="mt-1.5"><RestoreButton paymentId={r.id} /></div>}
        </div>
        <div className="text-right">
          <div className="text-xs font-semibold">{money(r.amount)}</div>
          <div className="mt-1 text-xs text-muted-foreground">{r.time}</div>
        </div>
      </div>
      <details className="px-5 pb-3 pl-[68px] text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none font-medium hover:text-foreground">Details</summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt>Receipt</dt><dd className="font-mono">{r.receipt}</dd>
          <dt>Payer name</dt><dd>{r.payer ?? "Not given"}</dd>
          <dt>Account typed</dt><dd className="font-mono">{r.billRef ?? "None"}</dd>
          <dt>Came in through</dt><dd>{r.source === "c2b" ? "Safaricom webhook" : r.source === "reconcile" ? "Sync (Pull)" : "Entered by hand"}</dd>
          {r.reason && <><dt>Match reason</dt><dd>{r.reason}</dd></>}
        </dl>
        {r.raw && <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-muted p-3 font-mono text-[11px] leading-snug text-foreground">{r.raw}</pre>}
      </details>
    </div>
  );
}

export function TransactionsPanel({ f, data, options }: { f: TxFilters; data: TxPage; options: TxFilterOptions }) {
  return (
    <div className="panel-card mt-5 overflow-hidden rounded-xl border bg-card">
      <div className="border-b border-border px-5 py-4">
        <h2 className="font-display text-[18px]">All transactions</h2>
        <p className="mt-1 text-xs text-muted-foreground">Every payment the app has received, including matched and ignored ones. Use the filters to find a specific payment.</p>
      </div>
      <Filters f={f} options={options} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-5 py-2.5 text-xs text-muted-foreground">
        <span>{data.total === 0 ? "No payments found" : `Showing ${data.from}–${data.to} of ${data.total.toLocaleString("en-KE")} payment${data.total === 1 ? "" : "s"}`}</span>
        <span className="font-medium text-foreground">Total shown by filters: {money(data.sum)}</span>
      </div>
      {data.rows.length === 0 ? (
        <EmptyState icon={Wallet} title={hasActiveFilters(f) ? "Nothing matches these filters" : "No payments yet"} description={hasActiveFilters(f) ? "Try removing a filter or widening the dates." : "Payments appear here as soon as they arrive."} />
      ) : (
        <div>{data.rows.map((r) => <Row key={r.id} r={r} />)}</div>
      )}
      {data.pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between border-t border-border px-5 py-3 text-xs">
          {data.page > 1 ? <Link href={txHref(f, { page: data.page - 1 })} className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><ChevronLeft className="size-3.5" />Newer</Link> : <span />}
          <span className="text-muted-foreground">Page {data.page} of {data.pages}</span>
          {data.page < data.pages ? <Link href={txHref(f, { page: data.page + 1 })} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">Older<ChevronRight className="size-3.5" /></Link> : <span />}
        </nav>
      )}
    </div>
  );
}
