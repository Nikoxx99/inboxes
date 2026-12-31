import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useUnreadBadge } from "../use-unread-badge";

// Mock the useDomains context
const mockUseDomains = vi.fn();
vi.mock("@/contexts/domain-context", () => ({
  useDomains: () => mockUseDomains(),
}));

describe("useUnreadBadge", () => {
  let originalTitle: string;

  beforeEach(() => {
    originalTitle = document.title;
    // Remove any existing favicon link for a clean slate
    document.querySelectorAll('link[rel="icon"]').forEach((el) => el.remove());
  });

  afterEach(() => {
    document.title = originalTitle;
    vi.restoreAllMocks();
  });

  function setDomainsMock(
    unreadCounts: Record<string, number>,
    domains: Array<{ id: string; domain: string }> = []
  ) {
    mockUseDomains.mockReturnValue({
      unreadCounts,
      domains,
    });
  }

  it("sets document title with page title and base title when no domain", () => {
    setDomainsMock({});
    renderHook(() => useUnreadBadge("Inbox"));
    expect(document.title).toBe("Inbox - Inboxes.net");
  });

  it("includes unread count in title when domain has unreads", () => {
    setDomainsMock(
      { "d1": 5 },
      [{ id: "d1", domain: "example.com" }]
    );
    renderHook(() => useUnreadBadge("Inbox", "d1"));
    expect(document.title).toBe("Inbox (5) - example.com - Inboxes.net");
  });

  it("omits unread count when domain has zero unreads", () => {
    setDomainsMock(
      { "d1": 0 },
      [{ id: "d1", domain: "example.com" }]
    );
    renderHook(() => useUnreadBadge("Inbox", "d1"));
    expect(document.title).toBe("Inbox - example.com - Inboxes.net");
  });

  it("includes domain name in title when domainId is provided", () => {
    setDomainsMock(
      {},
      [{ id: "d1", domain: "example.org" }]
    );
    renderHook(() => useUnreadBadge("Sent", "d1"));
    expect(document.title).toBe("Sent - example.org - Inboxes.net");
  });

  it("omits domain name from title when domainId is undefined", () => {
    setDomainsMock({ "d1": 3 }, [{ id: "d1", domain: "example.com" }]);
    renderHook(() => useUnreadBadge("Inbox"));
    expect(document.title).toBe("Inbox - Inboxes.net");
  });

  it("handles unknown domainId gracefully (no domain name)", () => {
    setDomainsMock({ "d1": 3 }, [{ id: "d1", domain: "example.com" }]);
    renderHook(() => useUnreadBadge("Inbox", "nonexistent"));
    // No domain found, no unread for this ID, no domain name in title
    expect(document.title).toBe("Inbox - Inboxes.net");
  });

  it("updates title when unread count changes", () => {
    setDomainsMock(
      { "d1": 2 },
      [{ id: "d1", domain: "example.com" }]
    );
    const { rerender } = renderHook(() => useUnreadBadge("Inbox", "d1"));
    expect(document.title).toBe("Inbox (2) - example.com - Inboxes.net");

    // Simulate count change
    setDomainsMock(
      { "d1": 10 },
      [{ id: "d1", domain: "example.com" }]
    );
    rerender();
    expect(document.title).toBe("Inbox (10) - example.com - Inboxes.net");
  });

  it("uses custom page title", () => {
    setDomainsMock({});
    renderHook(() => useUnreadBadge("Drafts"));
    expect(document.title).toBe("Drafts - Inboxes.net");
  });

  describe("favicon", () => {
    const drawn: string[] = [];
    let naturalWidth = 32;

    beforeEach(() => {
      vi.resetModules();
      drawn.length = 0;
      naturalWidth = 32;
      vi.stubGlobal("Image", class {
        src = "";
        complete = true;
        get naturalWidth() { return naturalWidth; }
      });
      const ctx = {
        clearRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
        drawImage: (img: HTMLImageElement) => {
          if (!img.naturalWidth) throw new Error("InvalidStateError");
          drawn.push(img.src);
        },
      };
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
      vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,badged");
      const link = document.createElement("link");
      link.rel = "icon";
      link.href = "/favicon.ico";
      document.head.appendChild(link);
    });

    afterEach(() => vi.unstubAllGlobals());

    it("draws from the original icon after moving to another inbox", async () => {
      const { useUnreadBadge: hook } = await import("../use-unread-badge");
      setDomainsMock({ d1: 1 });
      renderHook(() => hook("Inbox", "d1")).unmount();
      setDomainsMock({ d1: 0 });
      renderHook(() => hook("Inbox", "d2"));
      expect(drawn).toHaveLength(2);
      expect(drawn.every((src) => src.endsWith("/favicon.ico"))).toBe(true);
    });

    it("leaves the icon alone when it failed to load", async () => {
      const { useUnreadBadge: hook } = await import("../use-unread-badge");
      naturalWidth = 0;
      setDomainsMock({ d1: 1 });
      expect(() => renderHook(() => hook("Inbox", "d1"))).not.toThrow();
      expect(document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href).toContain("/favicon.ico");
    });
  });
});
