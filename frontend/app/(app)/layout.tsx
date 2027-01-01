"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/query-client";
import { AppConfigProvider } from "@/contexts/app-config-context";
import { DomainProvider } from "@/contexts/domain-context";
import { NotificationProvider } from "@/contexts/notification-context";
import { PreferencesProvider } from "@/contexts/preferences-context";
import { BillingBanner } from "@/components/billing-banner";
import { PaymentWall } from "@/components/payment-wall";
import { SessionExpiredModal } from "@/components/session-expired-modal";
import { WSSync } from "@/hooks/use-ws-sync";

// React suspends on the page while hydrating. When that happens directly inside
// a DOM element, React retries the element from the wrong position, reports a
// mismatch (#418) and renders the page again from scratch.
function Page({ children }: { children: React.ReactNode }) {
  return children;
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AppConfigProvider>
        <NotificationProvider>
          <WSSync />
          <PaymentWall />
          <SessionExpiredModal />
          <DomainProvider>
            <PreferencesProvider>
              <div className="flex h-screen flex-col">
                <BillingBanner />
                <div className="min-h-0 flex-1">
                  <Page>{children}</Page>
                </div>
              </div>
            </PreferencesProvider>
          </DomainProvider>
        </NotificationProvider>
      </AppConfigProvider>
    </QueryClientProvider>
  );
}
