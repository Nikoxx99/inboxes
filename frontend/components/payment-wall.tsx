"use client";

import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import type { BillingInfo, User } from "@/lib/types";

export function PaymentWall() {
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [billing, setBilling] = useState<BillingInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const checkoutInFlight = useRef(false);
  const [polling, setPolling] = useState(false);

  // Suppress paywall after successful checkout — poll for plan activation
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("billing") === "success") {
      setPolling(true);
      let active = true;
      let attempts = 0;
      const maxAttempts = 15;
      const interval = setInterval(async () => {
        attempts++;
        try {
          const billing = await api.get<{ plan: string }>("/api/billing");
          if (!active) return;
          if (billing.plan === "pro" || billing.plan === "active") {
            clearInterval(interval);
            setPolling(false);
            // Clean up URL and reload to clear cached 402 errors
            const url = new URL(window.location.href);
            url.searchParams.delete("billing");
            window.history.replaceState({}, "", url.toString());
            window.location.reload();
            return;
          }
        } catch { /* ignore */ }
        if (active && attempts >= maxAttempts) {
          clearInterval(interval);
          setPolling(false);
        }
      }, 2000);
      return () => {
        active = false;
        clearInterval(interval);
      };
    }
  }, []);

  useEffect(() => {
    let active = true;
    function handlePaymentRequired() {
      // Don't show paywall while polling for checkout completion
      if (polling) return;
      setOpen(true);
      api.get<User>("/api/users/me")
        .then((u) => { if (active) setUser(u); })
        .catch(() => { if (active) toast.error("Failed to load user info"); });
      api.get<BillingInfo>("/api/billing")
        .then((b) => { if (active) setBilling(b); })
        .catch(() => {});
    }
    window.addEventListener("payment-required", handlePaymentRequired);
    return () => {
      active = false;
      window.removeEventListener("payment-required", handlePaymentRequired);
    };
  }, [polling]);

  async function handleUpgrade() {
    // Prevent double checkout
    if (checkoutInFlight.current) return;
    checkoutInFlight.current = true;
    setLoading(true);
    try {
      if (billing?.plan === "past_due") {
        // A failed payment is fixed in the Stripe portal, not with a new checkout
        const res = await api.post<{ url: string }>("/api/billing/portal");
        const parsed = new URL(res.url);
        if (parsed.protocol !== "https:") throw new Error("Invalid portal URL");
        window.location.href = res.url;
        return;
      }
      const res = await api.post<{ url: string }>("/api/billing/checkout");
      const parsed = new URL(res.url);
      if (parsed.protocol !== "https:" || parsed.hostname !== "checkout.stripe.com") throw new Error("Invalid checkout URL");
      window.location.href = res.url;
    } catch {
      toast.error("Failed to start checkout. Please try again.");
      checkoutInFlight.current = false;
      setLoading(false);
    }
  }

  if (polling) {
    return (
      <Dialog open={true} onOpenChange={() => {}}>
        <DialogContent className="sm:max-w-md">
          <div className="flex flex-col items-start gap-4">
            <Spinner className="h-6 w-6" />
            <p className="text-sm text-muted-foreground">
              Your payment is being processed...
            </p>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <div className="flex flex-col items-start gap-4">
          <h2 className="title text-2xl leading-tight">
            {billing?.plan === "past_due"
              ? "Payment Failed"
              : billing?.read_only
                ? "Plan Expired"
                : "Upgrade Required"}
          </h2>
          {user?.role === "admin" ? (
            <>
              <p className="text-sm text-muted-foreground">
                {billing?.plan === "past_due"
                  ? "The last payment failed. Update your payment method to keep full access."
                  : billing?.read_only
                    ? "Your plan expired. The workspace is read-only until you reactivate."
                    : "Your workspace needs an active subscription to use this feature."}
              </p>
              <Button onClick={handleUpgrade} disabled={loading} className="w-full">
                {loading
                  ? "Redirecting..."
                  : billing?.plan === "past_due"
                    ? "Update payment method"
                    : billing?.read_only || billing?.plan === "cancelled"
                      ? "Reactivate subscription"
                      : "Upgrade to Pro"}
              </Button>
              <a
                href="/billing"
                className="text-xs text-muted-foreground underline underline-offset-4"
              >
                View billing details
              </a>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Your workspace needs an active subscription. Please ask your admin to upgrade.
            </p>
          )}
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Dismiss
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
