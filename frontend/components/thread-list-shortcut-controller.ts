import type { Label, Thread } from "@/lib/types";

export interface ThreadListShortcutController {
  threads: Thread[];
  selectedIds: Set<string>;
  toggleSelect: (id: string) => void;
  handleBulkAction: (action: string) => void;
  handleRefresh: () => void;
  focusedIndex: number;
  setFocusedIndex: (index: number) => void;
  handleStar: (id: string) => void;
  handleAction: (id: string, action: string) => void;
  label: Label;
  domainId: string;
  onThreadClick?: (id: string) => void;
}

// ThreadListPage mounts inside <main> as a sibling of KeyboardShortcuts.
// Keeping the active controller in a module slot avoids lifting list state into layout.
let activeThreadListController: ThreadListShortcutController | null = null;

export function setThreadListShortcutController(
  controller: ThreadListShortcutController | null
) {
  activeThreadListController = controller;
}

export function getThreadListShortcutController(): ThreadListShortcutController | null {
  return activeThreadListController;
}
