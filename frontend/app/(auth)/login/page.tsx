"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";

interface LoginOrganization {
  id: string;
  name: string;
}

interface LoginResponse {
  onboarding_completed: boolean;
  requires_organization_selection?: boolean;
  organizations?: LoginOrganization[];
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showSignup, setShowSignup] = useState(true);
  const [organizations, setOrganizations] = useState<LoginOrganization[]>([]);
  const [selectedOrganizationId, setSelectedOrganizationId] = useState("");

  // Only same-origin relative paths are valid post-login destinations. Reject a
  // leading backslash too: browsers read "/\evil.com" as "//evil.com" and would
  // redirect off-site after login.
  const rawNext = searchParams.get("next") || "";
  const next =
    rawNext.startsWith("/") &&
    !rawNext.startsWith("//") &&
    !rawNext.startsWith("/\\")
      ? rawNext
      : "";

  useEffect(() => {
    let active = true;
    // A user with a valid session does not need the login form.
    api
      .get("/api/users/me", { noLatch: true })
      .then(() => {
        if (active) router.replace(next || "/d");
      })
      .catch(() => {
        // No session — stay on the login form.
      });
    return () => {
      active = false;
    };
  }, [router, next]);

  useEffect(() => {
    let active = true;
    api
      .get<{ commercial: boolean; registration_enabled?: boolean }>("/api/setup/status")
      .then((res) => {
        if (active && !(res.registration_enabled ?? res.commercial)) {
          setShowSignup(false);
        }
      })
      .catch(() => {
        // If status check fails, keep signup link visible
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    setLoading(true);

    try {
      const res = await api.post<LoginResponse>(
        "/api/auth/login",
        {
          email,
          password,
          ...(selectedOrganizationId ? { org_id: selectedOrganizationId } : {}),
        }
      );
      if (res.requires_organization_selection && res.organizations?.length) {
        setOrganizations(res.organizations);
        setSelectedOrganizationId("");
        return;
      }
      if (next) {
        router.push(next);
      } else if (res.onboarding_completed) {
        router.push("/d");
      } else {
        router.push("/onboarding");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.message === "email_not_verified") {
          try { sessionStorage.setItem("verify-email", email); } catch { /* storage blocked */ }
          router.push("/verify-email");
          return;
        }
        setError(err.message);
      } else {
        setError("Something went wrong");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Welcome back</CardTitle>
        <CardDescription>Sign in to your Inboxes account</CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-4">
          {error && (
            <div role="alert" className="notice p-3 text-sm text-destructive">
              {error}
            </div>
          )}
          <div className="space-y-2">
            <label htmlFor="email" className="text-sm font-medium">
              Email
            </label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (organizations.length > 0) {
                  setOrganizations([]);
                  setSelectedOrganizationId("");
                }
              }}
              placeholder="you@example.com"
              required
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="password" className="text-sm font-medium">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-sm text-muted-foreground hover:text-foreground"
              >
                Forgot password?
              </Link>
            </div>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {organizations.length > 0 && (
            <div className="space-y-2">
              <label htmlFor="organization" className="text-sm font-medium">
                Workspace
              </label>
              <select
                id="organization"
                value={selectedOrganizationId}
                onChange={(e) => setSelectedOrganizationId(e.target.value)}
                required
                className="h-11 w-full px-3 text-sm"
              >
                <option value="" disabled>
                  Choose a workspace
                </option>
                {organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </CardContent>
        <CardFooter className="flex flex-col space-y-4">
          <Button
            className="w-full"
            disabled={loading || (organizations.length > 0 && !selectedOrganizationId)}
          >
            {loading ? <Spinner className="mr-2" /> : null}
            {organizations.length > 0 ? "Continue" : "Sign in"}
          </Button>
          {showSignup && (
            <p className="text-sm text-muted-foreground text-center">
              Don&apos;t have an account?{" "}
              <Link href="/signup" className="link">
                Sign up
              </Link>
            </p>
          )}
        </CardFooter>
      </form>
    </Card>
  );
}
