"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Undo2 } from "lucide-react";
import { restorePayment } from "@/lib/payments/actions";

/** "Restore" for an ignored payment: puts it back on the To do list. */
export function RestoreButton({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  function restore() {
    start(async () => {
      try {
        const r = await restorePayment(paymentId);
        if (r.ok) { toast.success(r.message); router.refresh(); } else toast.error(r.message);
      } catch {
        toast.error("Something went wrong. Please try again.");
      }
    });
  }

  return (
    <button type="button" onClick={restore} disabled={pending}
      className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50">
      {pending ? <Loader2 className="size-3 animate-spin" /> : <Undo2 className="size-3" />}Restore to To do
    </button>
  );
}
