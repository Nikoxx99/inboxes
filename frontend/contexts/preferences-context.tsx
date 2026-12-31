"use client";

import { createContext, useContext, useMemo, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { api } from "@/lib/api";
import { useDomains } from "@/contexts/domain-context";

interface Preferences {
  stripTrackingParams: boolean;
  warnNoSubject: boolean;
}

interface PreferencesContextValue extends Preferences {
  updatePreference: (key: keyof Preferences, value: boolean) => void;
}

const defaultPreferences: Preferences = {
  stripTrackingParams: true,
  warnNoSubject: true,
};

const PreferencesContext = createContext<PreferencesContextValue>({
  ...defaultPreferences,
  updatePreference: () => {},
});

export function usePreferences() {
  return useContext(PreferencesContext);
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const { orgId } = useDomains();
  const qc = useQueryClient();
  const { data: prefs = defaultPreferences } = useQuery({
    queryKey: queryKeys.users.preferences(orgId),
    enabled: !!orgId,
    queryFn: async ({ signal }) => {
      const data = await api.get<Record<string, unknown>>("/api/users/me/preferences", {
        workspaceId: orgId, signal,
      });
      return {
        stripTrackingParams: data.strip_tracking_params !== false,
        warnNoSubject: data.warn_no_subject !== false,
      };
    },
  });

  const updatePreference = useCallback((key: keyof Preferences, value: boolean) => {
    if (!orgId) return;
    const queryKey = queryKeys.users.preferences(orgId);
    void qc.cancelQueries({ queryKey });
    const previous = qc.getQueryData<Preferences>(queryKey) ?? defaultPreferences;
    const field = key === "stripTrackingParams" ? "strip_tracking_params" : "warn_no_subject";
    qc.setQueryData(queryKey, { ...previous, [key]: value });
    api.patch("/api/users/me/preferences", { [field]: value }, { workspaceId: orgId }).catch(() => {
      qc.setQueryData<Preferences>(queryKey, current =>
        current?.[key] === value ? { ...current, [key]: previous[key] } : current);
    });
  }, [orgId, qc]);

  const value = useMemo(() => ({ ...prefs, updatePreference }), [prefs, updatePreference]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
