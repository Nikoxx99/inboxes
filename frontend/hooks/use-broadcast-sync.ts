"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

const CHANNEL_NAME = "inboxes-cache-sync";

/**
 * Listens for cross-tab cache invalidation messages via BroadcastChannel.
 * Call postInvalidation() after mutations to notify other tabs.
 */
export function useBroadcastSync() {
  const qc = useQueryClient();

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;

    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return;
    }
    channel.onmessage = (event) => {
      const keys = event.data?.keys;
      if (Array.isArray(keys)) {
        for (const key of keys) {
          if (Array.isArray(key) && key.length) void qc.invalidateQueries({ queryKey: key });
        }
      }
    };

    return () => channel.close();
  }, [qc]);
}

/** Post invalidation keys to other tabs */
export function postInvalidation(keys: readonly (readonly unknown[])[]) {
  if (typeof BroadcastChannel === "undefined") return;
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage({ keys });
  } catch {
    // Storage policies can disable communication across tabs.
  } finally {
    channel?.close();
  }
}
