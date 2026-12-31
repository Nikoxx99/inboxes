"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Badge } from "@/components/ui/badge";
import { RotateCw } from "lucide-react";
import type { BillingInfo, User } from "@/lib/types";

interface BillingTabProps {
  user: User | null;
  onError: (message: string) => void;
}

export function BillingTab({ user, onError }: BillingTabProps) {
  const [billingInfo, setBillingInfo] = useState<BillingInfo | null>(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingError, setBillingError] = useState("");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const checkoutRef = useRef(false);

  const loadBilling = useCallback(async () => {
    setBillingLoading(true);
    setBillingError("");
    try {
      const data = await api.get<BillingInfo>("/api/billing");
      setBillingInfo(data);
    } catch {
      setBillingError("Failed to load billing info");
    } finally {
      setBillingLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  async function handleCheckout() {
    if (checkoutRef.current) return;
    checkoutRef.current = true;
    onError("");
    setCheckoutLoading(true);
    try {
      const data = await api.post<{ url: string }>("/api/billing/checkout");
      const parsed = new URL(data.url);
      if (parsed.protocol !== "https:" || parsed.hostname !== "checkout.stripe.com") {
        throw new Error("Invalid checkout URL");
      }
      window.location.href = data.url;
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to start checkout");
      checkoutRef.current = false;
      setCheckoutLoading(false);
    }
  }

  async function handleManageBilling() {
    if (portalLoading) return;
    setPortalLoading(true);
    onError("");
    try {
      const data = await api.post<{ url: string }>("/api/billing/portal");
      const parsed = new URL(data.url);
      if (parsed.protocol !== "https:" || !parsed.hostname.endsWith("stripe.com")) {
        throw new Error("Invalid billing portal URL");
      }
      window.location.href = data.url;
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to open billing portal");
      setPortalLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Subscription</CardTitle>
          <CardDescription>
            Manage your subscription and billing
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {billingLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> Loading billing info...
            </div>
          ) : billingError ? (
            <div className="flex flex-col items-center gap-2 py-4 text-sm">
              <span className="text-destructive">{billingError}</span>
              <Button variant="outline" size="sm" onClick={loadBilling}>Retry</Button>
            </div>
          ) : billingInfo ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">Plan:</span>
                <Badge variant={billingInfo.plan === "pro" ? "default" : "secondary"}>
                  {billingInfo.plan === "pro"
                    ? "Pro"
                    : billingInfo.plan === "cancelled"
                      ? "Cancelled"
                      : billingInfo.plan === "past_due"
                        ? "Payment failed"
                        : "Free"}
                </Badge>
              </div>
              {billingInfo.plan === "past_due" && billingInfo.plan_expires_at && (
                <p className="text-sm text-muted-foreground">
                  Full access until: {new Date(billingInfo.plan_expires_at).toLocaleDateString()}. Update your payment method to keep it.
                </p>
              )}
              {billingInfo.read_only && (
                <p className="text-sm text-destructive">
                  The workspace is read-only. Reactivate to send mail again.
                </p>
              )}
              {billingInfo.subscription && (
                <>
                  {billingInfo.subscription.cancel_at_period_end && (
                    <p className="text-sm text-muted-foreground">
                      Your subscription will end on{" "}
                      {new Date(billingInfo.subscription.current_period_end).toLocaleDateString()}
                    </p>
                  )}
                  {!billingInfo.subscription.cancel_at_period_end && billingInfo.plan === "pro" && (
                    <p className="text-sm text-muted-foreground">
                      Next billing date:{" "}
                      {new Date(billingInfo.subscription.current_period_end).toLocaleDateString()}
                    </p>
                  )}
                </>
              )}
              {billingInfo.plan === "cancelled" && billingInfo.plan_expires_at && (
                <p className="text-sm text-muted-foreground">
                  Access until: {new Date(billingInfo.plan_expires_at).toLocaleDateString()}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Unable to load billing information.
              </p>
              <Button variant="outline" size="sm" onClick={loadBilling}>
                <RotateCw className="h-3 w-3 mr-1" /> Retry
              </Button>
            </div>
          )}
        </CardContent>
        <CardFooter className="flex-col items-start gap-2">
          {billingInfo?.plan === "pro" || billingInfo?.plan === "past_due" || (billingInfo?.plan === "cancelled" && billingInfo?.subscription) ? (
            <Button onClick={handleManageBilling} disabled={portalLoading}>
              {portalLoading && <Spinner className="mr-2 h-3 w-3" />}
              {portalLoading ? "Redirecting..." : "Manage subscription"}
            </Button>
          ) : (
            <>
              <Button onClick={handleCheckout} disabled={user?.role !== "admin" || checkoutLoading}>
                {checkoutLoading && <Spinner className="mr-2 h-3 w-3" />}
                {checkoutLoading ? "Redirecting..." : "Upgrade to Pro"}
              </Button>
              {user?.role !== "admin" && (
                <p className="text-xs text-muted-foreground">
                  Ask your workspace admin to upgrade the plan.
                </p>
              )}
            </>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}
