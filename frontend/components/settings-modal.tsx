"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAppConfig } from "@/contexts/app-config-context";
import { cn } from "@/lib/utils";
import type { User, Domain } from "@/lib/types";
import {
  Bot,
  Forward,
  RefreshCw,
  User as UserIcon,
  Globe,
  CreditCard,
  Users,
  AtSign,
  Wrench,
  Building2,
  Tag,
} from "lucide-react";
import type { ConfirmAction, DiscoveredDomain, Tab } from "./settings/types";
import { ProfileTab } from "./settings/profile-tab";
import { DomainsTab } from "./settings/domains-tab";
import { TeamTab } from "./settings/team-tab";
import { AliasesTab } from "./settings/aliases-tab";
import { LabelsTab } from "./settings/labels-tab";
import { RulesTab } from "./settings/rules-tab";
import { AgentsTab } from "./settings/agents-tab";
import { OrganizationTab } from "./settings/organization-tab";
import { BillingTab } from "./settings/billing-tab";
import { SystemTab } from "./settings/system-tab";
import { JobsTab } from "./settings/jobs-tab";

export type { Tab } from "./settings/types";

interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTab?: Tab;
}

export function SettingsModal({ open, onOpenChange, defaultTab }: SettingsModalProps) {
  const { commercial } = useAppConfig();
  const [activeTab, setActiveTab] = useState<Tab>(defaultTab || "profile");
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [allDomains, setAllDomains] = useState<Domain[]>([]);
  const [discoveredDomains, setDiscoveredDomains] = useState<DiscoveredDomain[]>([]);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    if (defaultTab) setActiveTab(defaultTab);
    setLoading(true);
    setError("");
    setSuccess("");
    async function load() {
      try {
        const [userData, domainData, discoveredData] = await Promise.all([
          api.get<User>("/api/users/me"),
          api.get<Domain[]>("/api/domains/all"),
          api.get<DiscoveredDomain[]>("/api/domains/discovered").catch(() => []),
        ]);
        if (!active) return;
        setUser(userData);
        setAllDomains(domainData);
        setDiscoveredDomains(discoveredData);
      } catch {
        // handled
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [open, defaultTab]);

  const isAdmin = user?.role === "admin";

  const activateTab = useCallback((tabKey: Tab) => {
    setActiveTab(tabKey);
    setError("");
    setSuccess("");
  }, []);

  const TABS: { key: Tab; label: string; icon: React.ReactNode; adminOnly?: boolean }[] = [
    { key: "profile", label: "Profile", icon: <UserIcon className="h-4 w-4" /> },
    { key: "domains", label: "Domains", icon: <Globe className="h-4 w-4" /> },
    { key: "team", label: "Team", icon: <Users className="h-4 w-4" />, adminOnly: true },
    { key: "aliases", label: "Aliases", icon: <AtSign className="h-4 w-4" /> },
    { key: "labels", label: "Labels", icon: <Tag className="h-4 w-4" /> },
    { key: "rules", label: "Rules", icon: <Forward className="h-4 w-4" /> },
    { key: "agents", label: "Agents", icon: <Bot className="h-4 w-4" /> },
    { key: "organization", label: "Organization", icon: <Building2 className="h-4 w-4" />, adminOnly: true },
    ...(commercial
      ? [{ key: "billing" as Tab, label: "Billing", icon: <CreditCard className="h-4 w-4" /> }]
      : []),
    ...(!commercial && user?.is_owner
      ? [{ key: "system" as Tab, label: "System", icon: <Wrench className="h-4 w-4" /> }]
      : []),
    ...(isAdmin
      ? [{ key: "jobs" as Tab, label: "Jobs", icon: <RefreshCw className="h-4 w-4" />, adminOnly: true }]
      : []),
  ];

  const visibleTabs = TABS.filter((t) => !t.adminOnly || isAdmin);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="h-[min(760px,88dvh)] max-w-5xl overflow-hidden p-0"
          onClose={() => onOpenChange(false)}
        >
          <div className="flex h-full flex-col md:flex-row">
            <div className="shrink-0 border-b p-3 md:w-[210px] md:border-b-0 md:border-r md:p-4">
              <h3 className="title px-2 pb-3 text-2xl leading-tight">Settings</h3>
              <div
                role="tablist"
                aria-label="Settings"
                aria-orientation="vertical"
                className="flex overflow-x-auto md:block md:space-y-0.5"
                onKeyDown={(e) => {
                  const keys = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End"];
                  if (!keys.includes(e.key)) return;
                  e.preventDefault();
                  const tabKeys = visibleTabs.map((t) => t.key);
                  const currentIndex = tabKeys.indexOf(activeTab);
                  let nextIndex = currentIndex;
                  if (e.key === "ArrowDown" || e.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabKeys.length;
                  else if (e.key === "ArrowUp" || e.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabKeys.length) % tabKeys.length;
                  else if (e.key === "Home") nextIndex = 0;
                  else if (e.key === "End") nextIndex = tabKeys.length - 1;
                  const nextTab = tabKeys[nextIndex];
                  activateTab(nextTab);
                  document.getElementById(`tab-${nextTab}`)?.focus();
                }}
              >
                {visibleTabs.map((tab) => (
                  <button
                    key={tab.key}
                    id={`tab-${tab.key}`}
                    role="tab"
                    aria-selected={activeTab === tab.key}
                    aria-controls={`panel-${tab.key}`}
                    tabIndex={activeTab === tab.key ? 0 : -1}
                    onClick={() => activateTab(tab.key)}
                    className={cn(
                      "folder flex shrink-0 items-center gap-2.5 px-2.5 py-2 text-[13px] transition-colors md:w-full",
                      activeTab !== tab.key && "text-muted-foreground hover:bg-plate-2 hover:text-foreground"
                    )}
                  >
                    {tab.icon}
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              role="tabpanel"
              id={`panel-${activeTab}`}
              aria-labelledby={`tab-${activeTab}`}
              tabIndex={0}
              className="settings-panel min-h-0 flex-1 overflow-y-auto bg-background px-4 pb-10 md:px-8"
            >
              {loading ? (
                <div className="flex items-center justify-center h-full">
                  <Spinner className="h-6 w-6" />
                </div>
              ) : (
                <>
                  {error && (
                    <div role="alert" className="notice p-3 text-sm text-destructive mb-4">
                      {error}
                    </div>
                  )}
                  {success && (
                    <div role="status" className="text-sm notice text-success p-3 mb-4">
                      {success}
                    </div>
                  )}

                  {activeTab === "profile" && (
                    <ProfileTab user={user} onError={setError} onSuccess={setSuccess} />
                  )}

                  {activeTab === "billing" && commercial && (
                    <BillingTab user={user} onError={setError} />
                  )}

                  {activeTab === "domains" && (
                    <DomainsTab
                      user={user}
                      allDomains={allDomains}
                      setAllDomains={setAllDomains}
                      discoveredDomains={discoveredDomains}
                      setDiscoveredDomains={setDiscoveredDomains}
                      onError={setError}
                      onSuccess={setSuccess}
                      onConfirm={setConfirmAction}
                    />
                  )}

                  {activeTab === "team" && isAdmin && (
                    <TeamTab
                      user={user}
                      onError={setError}
                      onSuccess={setSuccess}
                      onConfirm={setConfirmAction}
                    />
                  )}

                  {activeTab === "aliases" && (
                    <AliasesTab
                      user={user}
                      allDomains={allDomains}
                      onError={setError}
                      onSuccess={setSuccess}
                      onConfirm={setConfirmAction}
                    />
                  )}

                  {activeTab === "labels" && (
                    <LabelsTab
                      onError={setError}
                      onSuccess={setSuccess}
                      onConfirm={setConfirmAction}
                    />
                  )}

                  {activeTab === "rules" && <RulesTab isAdmin={isAdmin} />}
                  {activeTab === "agents" && <AgentsTab isAdmin={isAdmin} />}

                  {activeTab === "organization" && isAdmin && (
                    <OrganizationTab
                      user={user}
                      commercial={commercial}
                      onError={setError}
                      onSuccess={setSuccess}
                    />
                  )}

                  {activeTab === "system" && user?.is_owner && (
                    <SystemTab onError={setError} onSuccess={setSuccess} />
                  )}

                  {activeTab === "jobs" && isAdmin && <JobsTab />}
                </>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmAction !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setConfirmAction(null);
        }}
        title={confirmAction?.title ?? ""}
        description={confirmAction?.description}
        confirmLabel={confirmAction?.confirmLabel ?? "Confirm"}
        destructive={confirmAction?.destructive ?? false}
        onConfirm={() => confirmAction?.onConfirm()}
      />
    </>
  );
}
