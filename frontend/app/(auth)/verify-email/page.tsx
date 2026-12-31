"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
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

function VerifyEmailForm() {
  const router = useRouter();
  const [emailParam, setEmailParam] = useState("");

  useEffect(() => {
    let stored = "";
    try {
      stored = sessionStorage.getItem("verify-email") || "";
    } catch {
      stored = "";
    }
    if (!stored) {
      router.replace("/login");
      return;
    }
    setEmailParam(stored);
  }, [router]);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendSuccess, setResendSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || code.length !== 6) return;
    setError("");
    setLoading(true);

    try {
      await api.post("/api/auth/verify-email", {
        email: emailParam,
        code,
      });
      try { sessionStorage.removeItem("verify-email"); } catch { /* ignore */ }
      router.push("/onboarding");
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Something went wrong");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (resending || !emailParam) return;
    setError("");
    setResending(true);
    setResendSuccess(false);

    try {
      await api.post("/api/auth/resend-verification", {
        email: emailParam,
      });
      setResendSuccess(true);
    } catch {
      setError("Failed to resend code");
    } finally {
      setResending(false);
    }
  }

  if (!emailParam) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center p-12">
          <Spinner className="h-6 w-6" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Verify your email</CardTitle>
        <CardDescription>
          We emailed the next steps to <strong>{emailParam}</strong>. If you&apos;re
          creating a new account, enter the 6-digit code below. If you already
          have an account, sign in with its current password to add this workspace.
        </CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-4">
          {error && (
            <div role="alert" className="notice p-3 text-sm text-destructive">
              {error}
            </div>
          )}
          {resendSuccess && (
            <div className="text-sm notice text-success p-3">
              If this email still needs verification, a new code has been sent.
            </div>
          )}
          <div className="space-y-2">
            <label htmlFor="code" className="text-sm font-medium">
              Verification code
            </label>
            <Input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              maxLength={6}
              pattern="[0-9]{6}"
              className="h-14 text-center text-2xl font-bold tracking-[0.3em]"
              required
            />
          </div>
        </CardContent>
        <CardFooter className="flex flex-col space-y-4">
          <Button className="w-full" disabled={loading || code.length !== 6}>
            {loading ? <Spinner className="mr-2" /> : null}
            Verify
          </Button>
          <button
            type="button"
            onClick={handleResend}
            disabled={resending}
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            {resending ? "Sending..." : "Didn\u0027t receive a code? Resend"}
          </button>
          <Link href="/login" className="link text-sm">
            Sign in with an existing account
          </Link>
        </CardFooter>
      </form>
    </Card>
  );
}

export default function VerifyEmailPage() {
  return <VerifyEmailForm />;
}
