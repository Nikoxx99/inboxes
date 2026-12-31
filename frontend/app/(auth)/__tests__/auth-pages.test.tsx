import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const { mockPush, mockReplace, mockApi } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockReplace: vi.fn(),
  mockApi: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

let currentSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useSearchParams: () => currentSearchParams,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock("@/lib/api", () => ({
  api: mockApi,
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
      this.name = "ApiError";
    }
  },
}));

import LoginPage from "../login/page";
import SetupPage from "../setup/page";
import ResetPasswordPage from "../reset-password/page";
import ClaimPage from "../claim/page";

describe("Auth pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearchParams = new URLSearchParams();
  });

  afterEach(() => {
    cleanup();
  });

  it("LoginPage clears stale workspace selection when email changes", async () => {
    mockApi.get.mockImplementation((url: string) => {
      if (url === "/api/users/me") return Promise.reject(new Error("unauth"));
      if (url === "/api/setup/status") return Promise.resolve({ commercial: true });
      return Promise.resolve({});
    });
    mockApi.post.mockResolvedValueOnce({
      requires_organization_selection: true,
      organizations: [
        { id: "org-1", name: "Acme" },
        { id: "org-2", name: "Beta" },
      ],
    });

    render(<LoginPage />);

    const emailInput = screen.getByLabelText("Email");
    const passwordInput = screen.getByLabelText("Password");
    fireEvent.change(emailInput, { target: { value: "multi@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "Secret123!" } });
    fireEvent.submit(emailInput.closest("form")!);

    await waitFor(() => {
      expect(screen.getByLabelText("Workspace")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

    // Switching to another email must clear stale workspace list and restore Sign in
    fireEvent.change(emailInput, { target: { value: "other@example.com" } });
    expect(screen.queryByLabelText("Workspace")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).not.toBeDisabled();
  });

  it("SetupPage associates labels with inputs on the email configuration step", async () => {
    mockApi.get.mockResolvedValueOnce({ needs_setup: true, commercial: false });
    mockApi.post.mockResolvedValueOnce({
      valid: true,
      full_access: false,
      domains: [],
    });

    render(<SetupPage />);

    await waitFor(() => {
      expect(screen.getByLabelText("Email")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "admin@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "StrongPass1" } });
    fireEvent.change(screen.getByLabelText(/System Resend API Key/i), { target: { value: "re_test_123" } });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);

    await waitFor(() => {
      expect(screen.getByText("Configure system email")).toBeInTheDocument();
    });

    expect(screen.getByLabelText("Domain")).toBeInTheDocument();
    expect(screen.getByLabelText("Address prefix")).toBeInTheDocument();
    expect(screen.getByLabelText("From name")).toBeInTheDocument();
  });

  it("ResetPasswordPage shows an invalid link message when token is missing", () => {
    currentSearchParams = new URLSearchParams();
    render(<ResetPasswordPage />);
    expect(screen.getByText(/Invalid reset link/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });

  it("ClaimPage URL-encodes the invite token when validating", async () => {
    currentSearchParams = new URLSearchParams({ token: "abc+123&x=1" });
    mockApi.get.mockResolvedValueOnce({ email: "invitee@example.com", has_account: false });

    render(<ClaimPage />);

    await waitFor(() => {
      expect(screen.getByText(/Claim your account/i)).toBeInTheDocument();
    });

    expect(mockApi.get).toHaveBeenCalledWith(
      "/api/auth/claim/validate?token=abc%2B123%26x%3D1"
    );
  });
});
