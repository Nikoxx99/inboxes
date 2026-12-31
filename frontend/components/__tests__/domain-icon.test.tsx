import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DomainIcon } from "../domain-icon";

describe("DomainIcon", () => {
  it("renders the first two letters of a domain", () => {
    render(<DomainIcon domain="example.com" />);
    const button = screen.getByRole("button");
    expect(button).toHaveTextContent(/^EX$/);
  });

  it("renders the letters of a different domain", () => {
    render(<DomainIcon domain="acme.org" />);
    const button = screen.getByRole("button");
    expect(button).toHaveTextContent(/^AC$/);
  });

  it("renders uppercase letters for a lowercase domain", () => {
    render(<DomainIcon domain="zebra.io" />);
    const button = screen.getByRole("button");
    expect(button).toHaveTextContent(/^ZE$/);
  });

  it("applies the domain as title attribute", () => {
    render(<DomainIcon domain="test.com" />);
    const button = screen.getByRole("button");
    expect(button).toHaveAttribute("title", "test.com");
  });

  it("calls onClick when clicked", () => {
    const handleClick = vi.fn();
    render(<DomainIcon domain="example.com" onClick={handleClick} />);
    fireEvent.click(screen.getByRole("button"));
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it("inverts the plate only when active", () => {
    const { rerender } = render(<DomainIcon domain="example.com" active />);
    expect(screen.getByRole("button").className).toContain("bg-foreground");
    rerender(<DomainIcon domain="example.com" active={false} />);
    expect(screen.getByRole("button").className).not.toContain("bg-foreground");
  });

  it("strikes out a disconnected domain, not a pending one", () => {
    const { rerender } = render(<DomainIcon domain="example.com" status="disconnected" />);
    expect(screen.getByRole("button").className).toContain("line-through");
    rerender(<DomainIcon domain="example.com" status="pending" />);
    expect(screen.getByRole("button").className).not.toContain("line-through");
  });

  it("shows unread dot when hasUnread=true", () => {
    const { container } = render(
      <DomainIcon domain="example.com" hasUnread />
    );
    const dot = container.querySelector(".bg-ink");
    expect(dot).toBeInTheDocument();
  });

  it("does not show unread dot when hasUnread=false", () => {
    const { container } = render(
      <DomainIcon domain="example.com" hasUnread={false} />
    );
    const dot = container.querySelector(".bg-ink");
    expect(dot).not.toBeInTheDocument();
  });

  it("renders small size with correct class", () => {
    render(<DomainIcon domain="example.com" size="sm" />);
    const button = screen.getByRole("button");
    expect(button.className).toContain("h-8");
    expect(button.className).toContain("w-8");
  });

  it("renders medium size by default", () => {
    render(<DomainIcon domain="example.com" />);
    const button = screen.getByRole("button");
    expect(button.className).toContain("h-11");
    expect(button.className).toContain("w-11");
  });

  it("renders large size with correct class", () => {
    render(<DomainIcon domain="example.com" size="lg" />);
    const button = screen.getByRole("button");
    expect(button.className).toContain("h-16");
    expect(button.className).toContain("w-16");
  });
});
