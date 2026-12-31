import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within, act } from "@testing-library/react";
import { InboxSwitcher } from "../inbox-switcher";
import type { Workspace } from "@/lib/types";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    onClick,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: () => void;
    className?: string;
  }) => (
    <a href={href} onClick={onClick} className={className}>
      {children}
    </a>
  ),
}));

const WORKSPACES: Workspace[] = [
  {
    id: "ws-1",
    user_id: "u-1",
    name: "Nicolas's Org",
    role: "admin",
    current: true,
    onboarding_completed: true,
    inboxes: [
      { id: "in-1", domain: "nicodelatam.com", status: "active", unread: 4 },
      { id: "in-2", domain: "hola.nicodelatam.com", status: "pending", unread: 2 },
    ],
  },
  {
    id: "ws-2",
    user_id: "u-2",
    name: "Café Studio",
    role: "member",
    current: false,
    onboarding_completed: true,
    inboxes: [
      { id: "in-3", domain: "cafe.co", status: "active", unread: 7 },
      { id: "in-4", domain: "legacy.cafe.co", status: "disconnected", unread: 0 },
    ],
  },
  {
    id: "ws-3",
    user_id: "u-3",
    name: "Empty Lab",
    role: "admin",
    current: false,
    onboarding_completed: false,
    inboxes: [],
  },
];

function mockVisible(el: HTMLElement, visible: boolean) {
  Object.defineProperty(el, "offsetParent", {
    configurable: true,
    get: () => (visible ? document.body : null),
  });
  el.getClientRects = () =>
    (visible
      ? ([{ width: 240, height: 56 }] as unknown as DOMRectList)
      : ([] as unknown as DOMRectList));
}

describe("InboxSwitcher", () => {
  const onSelect = vi.fn();
  const onIntent = vi.fn();
  const onAddInbox = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders trigger with active domain, workspace, and other unread count while closed without rendering the list", () => {
    render(
      <InboxSwitcher
        workspaces={WORKSPACES}
        currentWorkspaceId="ws-1"
        activeInboxId="in-1"
        canCreateWorkspace={true}
        onSelect={onSelect}
        onAddInbox={onAddInbox}
      />
    );

    const trigger = screen.getByRole("button", { name: "nicodelatam.com, Nicolas's Org" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveTextContent("nicodelatam.com");
    expect(trigger).toHaveTextContent("Nicolas's Org");
    // Other unread = 2 (in-2) + 7 (in-3) = 9 (excludes active in-1's 4)
    expect(screen.getByLabelText("9 unread in other inboxes")).toHaveTextContent("9");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("renders activeDomain fallback cleanly when workspaces are still loading", () => {
    render(
      <InboxSwitcher
        workspaces={[]}
        currentWorkspaceId=""
        activeInboxId=""
        activeDomain="nicodelatam.com"
        canCreateWorkspace={false}
        onSelect={onSelect}
        onAddInbox={onAddInbox}
      />
    );

    const trigger = screen.getByRole("button", { name: "nicodelatam.com" });
    expect(trigger).toHaveTextContent("nicodelatam.com");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("caps other unread indicator at 99+", () => {
    const bigWorkspaces: Workspace[] = [
      {
        ...WORKSPACES[0],
        inboxes: [
          { id: "in-1", domain: "nicodelatam.com", status: "active", unread: 1 },
          { id: "in-2", domain: "other.com", status: "active", unread: 120 },
        ],
      },
    ];
    render(
      <InboxSwitcher
        workspaces={bigWorkspaces}
        currentWorkspaceId="ws-1"
        activeInboxId="in-1"
        canCreateWorkspace={false}
        onSelect={onSelect}
        onAddInbox={onAddInbox}
      />
    );

    expect(screen.getByLabelText("120 unread in other inboxes")).toHaveTextContent("99+");
  });

  it("opens on click, focuses search combobox, and highlights the current inbox", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    render(
      <InboxSwitcher
        workspaces={WORKSPACES}
        currentWorkspaceId="ws-2"
        activeInboxId="in-3"
        canCreateWorkspace={true}
        onSelect={onSelect}
        onAddInbox={onAddInbox}
      />
    );

    fireEvent.click(screen.getByRole("button"));

    const combobox = screen.getByRole("combobox");
    expect(document.activeElement).toBe(combobox);

    const listbox = screen.getByRole("listbox");
    const groups = within(listbox).getAllByRole("group");
    expect(groups).toHaveLength(3);
    expect(within(listbox).getByRole("group", { name: "Nicolas's Org" })).toBeInTheDocument();
    expect(within(listbox).getByRole("group", { name: "Café Studio" })).toBeInTheDocument();
    expect(within(listbox).getByRole("group", { name: "Empty Lab" })).toBeInTheDocument();

    // Role badges must not appear
    expect(within(listbox).queryByText("admin")).not.toBeInTheDocument();
    expect(within(listbox).queryByText("member")).not.toBeInTheDocument();

    // Active descendant starts on current inbox (in-3, flat index 2)
    const activeId = combobox.getAttribute("aria-activedescendant");
    expect(activeId).toBeTruthy();
    const activeEl = document.getElementById(activeId!);
    expect(activeEl).toHaveTextContent("cafe.co");
    expect(activeEl).toHaveAttribute("aria-selected", "true");
    expect(scrollIntoView).toHaveBeenCalled();

    // Status labels are distinguishable
    expect(within(listbox).getByText("Pending")).toBeInTheDocument();
    expect(within(listbox).getByText("Disconnected")).toBeInTheDocument();
  });

  it.each(["Enter", " ", "ArrowDown"])(
    "opens when pressing %s on the trigger",
    (key) => {
      render(
        <InboxSwitcher
          workspaces={WORKSPACES}
          currentWorkspaceId="ws-1"
          activeInboxId="in-1"
          canCreateWorkspace={false}
          onSelect={onSelect}
          onAddInbox={onAddInbox}
        />
      );

      const trigger = screen.getByRole("button");
      fireEvent.keyDown(trigger, { key });
      expect(screen.getByRole("listbox")).toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByRole("combobox"));
    }
  );

  it("responds to window open-inbox-switcher event only on the visible instance when mounted twice", () => {
    render(
      <div>
        <div data-testid="mobile-wrapper">
          <InboxSwitcher
            workspaces={WORKSPACES}
            currentWorkspaceId="ws-1"
            activeInboxId="in-1"
            canCreateWorkspace={false}
            onSelect={onSelect}
            onAddInbox={onAddInbox}
          />
        </div>
        <div data-testid="desktop-wrapper">
          <InboxSwitcher
            workspaces={WORKSPACES}
            currentWorkspaceId="ws-1"
            activeInboxId="in-1"
            canCreateWorkspace={false}
            onSelect={onSelect}
            onAddInbox={onAddInbox}
          />
        </div>
      </div>
    );

    const mobileTrigger = within(screen.getByTestId("mobile-wrapper")).getByRole("button");
    const desktopTrigger = within(screen.getByTestId("desktop-wrapper")).getByRole("button");

    mockVisible(mobileTrigger, false);
    mockVisible(desktopTrigger, true);

    act(() => {
      window.dispatchEvent(new Event("open-inbox-switcher"));
    });

    expect(
      within(screen.getByTestId("mobile-wrapper")).queryByRole("listbox")
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId("desktop-wrapper")).getByRole("listbox")
    ).toBeInTheDocument();
  });

  it("filters accent- and case-insensitively by domain or workspace name and resets active option to first match", () => {
    render(
      <InboxSwitcher
        workspaces={WORKSPACES}
        currentWorkspaceId="ws-1"
        activeInboxId="in-1"
        canCreateWorkspace={false}
        onSelect={onSelect}
        onAddInbox={onAddInbox}
      />
    );

    fireEvent.click(screen.getByRole("button"));
    const combobox = screen.getByRole("combobox");

    // Accent-insensitive workspace match: "cafe" matches "Café Studio" -> both its inboxes shown
    fireEvent.change(combobox, { target: { value: "CAFE" } });
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent("cafe.co");
    expect(options[1]).toHaveTextContent("legacy.cafe.co");
    expect(combobox.getAttribute("aria-activedescendant")).toBe(options[0].id);

    // Domain match
    fireEvent.change(combobox, { target: { value: "hola" } });
    const filtered = screen.getAllByRole("option");
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toHaveTextContent("hola.nicodelatam.com");

    // No match state
    fireEvent.change(combobox, { target: { value: "nonexistent-xyz" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("No matches")).toBeInTheDocument();

    // Enter with no matches does nothing
    fireEvent.keyDown(combobox, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("supports ArrowDown, ArrowUp, Home, End, Enter, Escape, and Tab keyboard interactions", () => {
    render(
      <InboxSwitcher
        workspaces={WORKSPACES}
        currentWorkspaceId="ws-1"
        activeInboxId="in-1"
        canCreateWorkspace={false}
        onSelect={onSelect}
        onAddInbox={onAddInbox}
      />
    );

    const trigger = screen.getByRole("button");
    fireEvent.click(trigger);
    const combobox = screen.getByRole("combobox");
    const options = screen.getAllByRole("option");
    // 5 options total: in-1, in-2, in-3, in-4, empty ws-3
    expect(options).toHaveLength(5);
    expect(combobox.getAttribute("aria-activedescendant")).toBe(options[0].id);

    // End jumps to last option ("Set up inbox" in Empty Lab)
    fireEvent.keyDown(combobox, { key: "End" });
    expect(combobox.getAttribute("aria-activedescendant")).toBe(options[4].id);

    // ArrowDown wraps to first option
    fireEvent.keyDown(combobox, { key: "ArrowDown" });
    expect(combobox.getAttribute("aria-activedescendant")).toBe(options[0].id);

    // ArrowUp wraps to last option
    fireEvent.keyDown(combobox, { key: "ArrowUp" });
    expect(combobox.getAttribute("aria-activedescendant")).toBe(options[4].id);

    // Home jumps to first option
    fireEvent.keyDown(combobox, { key: "Home" });
    expect(combobox.getAttribute("aria-activedescendant")).toBe(options[0].id);

    // Escape closes and returns focus to trigger
    fireEvent.keyDown(combobox, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);

    // Re-open, move to cafe.co (index 2), press Enter
    fireEvent.click(trigger);
    const combobox2 = screen.getByRole("combobox");
    fireEvent.keyDown(combobox2, { key: "ArrowDown" });
    fireEvent.keyDown(combobox2, { key: "ArrowDown" });
    fireEvent.keyDown(combobox2, { key: "Enter" });

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("ws-2", "in-3");

    // Re-open: Tab reaches the footer, and focus leaving the switcher closes it
    fireEvent.click(trigger);
    const addDomain = screen.getByRole("button", { name: "Add domain" });
    fireEvent.blur(screen.getByRole("combobox"), { relatedTarget: addDomain });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.blur(addDomain, { relatedTarget: document.body });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("selecting the current inbox only closes without calling onSelect", () => {
    render(
      <InboxSwitcher
        workspaces={WORKSPACES}
        currentWorkspaceId="ws-1"
        activeInboxId="in-1"
        canCreateWorkspace={false}
        onSelect={onSelect}
        onAddInbox={onAddInbox}
      />
    );

    fireEvent.click(screen.getByRole("button"));
    const currentOption = screen.getAllByRole("option")[0];
    fireEvent.click(currentOption);

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("calls onSelect(workspaceId) with undefined inboxId when selecting Set up inbox on an empty workspace", () => {
    render(
      <InboxSwitcher
        workspaces={WORKSPACES}
        currentWorkspaceId="ws-1"
        activeInboxId="in-1"
        canCreateWorkspace={false}
        onSelect={onSelect}
        onAddInbox={onAddInbox}
      />
    );

    fireEvent.click(screen.getByRole("button"));
    const emptyOption = screen.getByRole("option", { name: /Set up inbox/i });
    fireEvent.click(emptyOption);

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("ws-3");
  });

  it("fires onIntent on hover and keyboard navigation for non-current inboxes without duplicate calls", () => {
    render(
      <InboxSwitcher
        workspaces={WORKSPACES}
        currentWorkspaceId="ws-1"
        activeInboxId="in-1"
        canCreateWorkspace={false}
        onSelect={onSelect}
        onIntent={onIntent}
        onAddInbox={onAddInbox}
      />
    );

    fireEvent.click(screen.getByRole("button"));
    // Current inbox on open does not trigger onIntent
    expect(onIntent).not.toHaveBeenCalled();

    const options = screen.getAllByRole("option");

    // Hovering option 2 (cafe.co) fires onIntent once
    fireEvent.mouseEnter(options[2]);
    expect(onIntent).toHaveBeenCalledTimes(1);
    expect(onIntent).toHaveBeenLastCalledWith("ws-2", "in-3");

    // Re-hovering same active option does not re-fire
    fireEvent.mouseEnter(options[2]);
    expect(onIntent).toHaveBeenCalledTimes(1);

    // Keyboard ArrowDown moves to option 3 (legacy.cafe.co)
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
    expect(onIntent).toHaveBeenCalledTimes(2);
    expect(onIntent).toHaveBeenLastCalledWith("ws-2", "in-4");

    // Moving to empty workspace ("Set up inbox") does not call onIntent
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
    expect(onIntent).toHaveBeenCalledTimes(2);
  });

  it("prevents single-key keyboard events inside the popover from leaking to document listeners", () => {
    const docKeyDown = vi.fn();
    document.addEventListener("keydown", docKeyDown);

    try {
      render(
        <InboxSwitcher
          workspaces={WORKSPACES}
          currentWorkspaceId="ws-1"
          activeInboxId="in-1"
          canCreateWorkspace={true}
          onSelect={onSelect}
          onAddInbox={onAddInbox}
        />
      );

      fireEvent.click(screen.getByRole("button"));
      const combobox = screen.getByRole("combobox");
      fireEvent.keyDown(combobox, { key: "j" });
      fireEvent.keyDown(combobox, { key: "k" });

      // Also test from a non-INPUT target inside the popover (e.g. Add domain button)
      const addDomainBtn = screen.getByRole("button", { name: "Add domain" });
      fireEvent.keyDown(addDomainBtn, { key: "e" });
      fireEvent.keyDown(addDomainBtn, { key: "?" });

      expect(docKeyDown).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", docKeyDown);
    }
  });

  it("renders footer actions and triggers onAddInbox / Create workspace link appropriately", () => {
    const { rerender } = render(
      <InboxSwitcher
        workspaces={WORKSPACES}
        currentWorkspaceId="ws-1"
        activeInboxId="in-1"
        canCreateWorkspace={true}
        onSelect={onSelect}
        onAddInbox={onAddInbox}
      />
    );

    fireEvent.click(screen.getByRole("button"));
    const createLink = screen.getByRole("link", { name: "Create workspace" });
    expect(createLink).toHaveAttribute("href", "/signup");

    fireEvent.click(screen.getByRole("button", { name: "Add domain" }));
    expect(onAddInbox).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    // When canCreateWorkspace is false, link is omitted
    rerender(
      <InboxSwitcher
        workspaces={WORKSPACES}
        currentWorkspaceId="ws-1"
        activeInboxId="in-1"
        canCreateWorkspace={false}
        onSelect={onSelect}
        onAddInbox={onAddInbox}
      />
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.queryByRole("link", { name: "Create workspace" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add domain" })).toBeInTheDocument();
  });

  it("closes on outside click and works cleanly with a single workspace and single inbox", () => {
    const single: Workspace[] = [
      {
        id: "ws-only",
        user_id: "u-1",
        name: "Solo",
        role: "admin",
        current: true,
        onboarding_completed: true,
        inboxes: [{ id: "in-only", domain: "solo.dev", status: "active", unread: 0 }],
      },
    ];

    render(
      <div>
        <InboxSwitcher
          workspaces={single}
          currentWorkspaceId="ws-only"
          activeInboxId="in-only"
          canCreateWorkspace={false}
          onSelect={onSelect}
          onAddInbox={onAddInbox}
        />
        <button type="button">Outside</button>
      </div>
    );

    fireEvent.click(screen.getByRole("button", { name: "solo.dev, Solo" }));
    expect(screen.getAllByRole("option")).toHaveLength(1);

    fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
