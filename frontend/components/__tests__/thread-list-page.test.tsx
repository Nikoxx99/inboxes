import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Thread } from "@/lib/types";

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockBulkMutate = vi.fn();
const mockStarMutate = vi.fn();
const mockActionMutate = vi.fn();
const mockApiGet = vi.fn();

let currentSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useParams: () => ({ domainId: "d1" }),
  usePathname: () => "/d/d1/inbox",
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useSearchParams: () => currentSearchParams,
}));

const folderThreads: Thread[] = [
  {
    id: "f1",
    org_id: "org1",
    user_id: "u1",
    domain_id: "d1",
    subject: "Folder Thread 1",
    participant_emails: ["alice@test.com"],
    last_message_at: "2026-01-01T00:00:00Z",
    message_count: 1,
    unread_count: 1,
    labels: ["inbox"],
    snippet: "folder snippet",
    last_sender: "alice@test.com",
    original_to: "me@test.com",
    created_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "f2",
    org_id: "org1",
    user_id: "u1",
    domain_id: "d1",
    subject: "Folder Thread 2",
    participant_emails: ["bob@test.com"],
    last_message_at: "2026-01-01T00:00:00Z",
    message_count: 1,
    unread_count: 0,
    labels: ["inbox"],
    snippet: "folder snippet 2",
    last_sender: "bob@test.com",
    original_to: "me@test.com",
    created_at: "2026-01-01T00:00:00Z",
  },
];

const searchThreads: Thread[] = [
  {
    id: "s1",
    org_id: "org1",
    user_id: "u1",
    domain_id: "d1",
    subject: "Search Hit 1",
    participant_emails: ["carol@test.com"],
    last_message_at: "2026-01-02T00:00:00Z",
    message_count: 1,
    unread_count: 0,
    labels: ["inbox", "starred"],
    snippet: "search snippet 1",
    last_sender: "carol@test.com",
    original_to: "me@test.com",
    created_at: "2026-01-02T00:00:00Z",
  },
  {
    id: "s2",
    org_id: "org1",
    user_id: "u1",
    domain_id: "d1",
    subject: "Search Hit 2",
    participant_emails: ["dave@test.com"],
    last_message_at: "2026-01-02T00:00:00Z",
    message_count: 1,
    unread_count: 1,
    labels: ["archive"],
    snippet: "search snippet 2",
    last_sender: "dave@test.com",
    original_to: "me@test.com",
    created_at: "2026-01-02T00:00:00Z",
  },
];

vi.mock("@/hooks/use-threads", () => ({
  useThreadList: () => ({
    data: { threads: folderThreads, total: 150 },
    isLoading: false,
    isFetching: false,
  }),
  useStarThread: () => ({ mutate: mockStarMutate }),
  useThreadAction: () => ({ mutate: mockActionMutate }),
  useBulkAction: () => ({ mutate: mockBulkMutate, isPending: false }),
}));

vi.mock("@/contexts/notification-context", () => ({
  useNotifications: () => ({ connected: true }),
}));

vi.mock("@/contexts/domain-context", () => ({
  useDomains: () => ({
    orgId: "org1",
    activeDomain: { id: "d1", domain: "test.com" },
    domains: [{ id: "d1", domain: "test.com" }],
  }),
}));

vi.mock("@/hooks/use-sync-job", () => ({
  useSyncJob: () => ({
    startSync: vi.fn(),
    isRunning: false,
    isComplete: false,
    result: null,
  }),
}));

vi.mock("@/hooks/use-unread-badge", () => ({
  useUnreadBadge: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
    patch: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock("@dnd-kit/core", () => ({
  useDraggable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: vi.fn(),
    isDragging: false,
  }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/components/thread-view", () => ({
  ThreadView: ({ threadId }: { threadId: string }) => (
    <div data-testid="thread-view">{threadId}</div>
  ),
}));

import { ThreadListPage } from "../thread-list-page";

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    qc,
    ...render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>),
  };
}

describe("ThreadListPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearchParams = new URLSearchParams();
    mockApiGet.mockImplementation((url: string) => {
      if (url.startsWith("/api/emails/search")) {
        return Promise.resolve({ threads: searchThreads, total: 80, limit: 50 });
      }
      if (url === "/api/users/me") {
        return Promise.resolve({ has_webhook: true });
      }
      return Promise.resolve([]);
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("opens a conversation in the browser history without a server navigation", () => {
    const push = vi.spyOn(window.history, "pushState");
    renderWithQuery(<ThreadListPage label="inbox" title="Inbox" />);
    fireEvent.click(screen.getAllByText("Folder Thread 1")[0]);
    expect(push).toHaveBeenCalledWith(null, "", "/d/d1/inbox?thread=f1");
    expect(mockPush).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it("never offers select-all-pages during search and only sends visible selected ids on bulk action", async () => {
    currentSearchParams = new URLSearchParams("q=invoice");
    renderWithQuery(<ThreadListPage label="inbox" title="Inbox" />);

    await waitFor(() => {
      expect(screen.getAllByText("Search Hit 1").length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByLabelText("Select all conversations"));

    expect(
      screen.queryByText(/Select all 80 conversations/)
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByTitle("Trash")[0]);

    expect(mockBulkMutate).toHaveBeenCalledTimes(1);
    const [payload] = mockBulkMutate.mock.calls[0];
    expect(payload).toEqual({
      threadIds: ["s1", "s2"],
      action: "trash",
      label: undefined,
      selectAll: undefined,
      filterLabel: undefined,
      filterDomainId: undefined,
    });
  });

  it("resets selectAllPages when a search starts after selecting all folder pages", async () => {
    const { rerender, qc } = renderWithQuery(
      <ThreadListPage label="inbox" title="Inbox" />
    );

    fireEvent.click(screen.getByLabelText("Select all conversations"));
    const selectAllPagesBtn = screen.getByText(/Select all 150 conversations/);
    fireEvent.click(selectAllPagesBtn);
    expect(screen.getByText(/All 150 conversations are selected/)).toBeInTheDocument();

    currentSearchParams = new URLSearchParams("q=invoice");
    rerender(
      <QueryClientProvider client={qc}>
        <ThreadListPage label="inbox" title="Inbox" />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByText("Search Hit 1").length).toBeGreaterThan(0);
    });

    expect(screen.queryByText(/conversations are selected/)).not.toBeInTheDocument();

    // Select one search result and archive: must not carry selectAll from folder
    fireEvent.click(screen.getByLabelText("Select Search Hit 1"));
    fireEvent.click(screen.getAllByTitle("Archive")[0]);

    expect(mockBulkMutate).toHaveBeenCalledTimes(1);
    const [payload] = mockBulkMutate.mock.calls[0];
    expect(payload.selectAll).toBeUndefined();
    expect(payload.filterLabel).toBeUndefined();
    expect(payload.filterDomainId).toBeUndefined();
    expect(payload.threadIds).toEqual(["s1"]);
  });

  it("handleStar uses active search results rather than folder threads", async () => {
    currentSearchParams = new URLSearchParams("q=invoice");
    renderWithQuery(<ThreadListPage label="inbox" title="Inbox" />);

    await waitFor(() => {
      expect(screen.getAllByText("Search Hit 1").length).toBeGreaterThan(0);
    });

    // Search Hit 1 already has "starred" in its labels; clicking star must unstar (starred: false)
    const unstarButtons = screen.getAllByLabelText("Unstar");
    fireEvent.click(unstarButtons[0]);

    expect(mockStarMutate).toHaveBeenCalledWith({
      threadId: "s1",
      starred: false,
    });
  });
});
