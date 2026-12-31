"use client";

import { useState, useEffect } from "react";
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

interface SystemTabProps {
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

export function SystemTab({ onError, onSuccess }: SystemTabProps) {
  const [systemFromAddress, setSystemFromAddress] = useState("");
  const [systemFromName, setSystemFromName] = useState("");
  const [systemLoading, setSystemLoading] = useState(true);
  const [savingSystem, setSavingSystem] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    setSystemLoading(true);
    api
      .get<{ from_address: string; from_name: string }>("/api/system/email")
      .then((data) => {
        setSystemFromAddress(data.from_address || "");
        setSystemFromName(data.from_name || "");
      })
      .catch(() => {
        // handled
      })
      .finally(() => setSystemLoading(false));
  }, []);

  async function handleSaveSystemEmail(e: React.FormEvent) {
    e.preventDefault();
    onError("");
    onSuccess("");
    setSavingSystem(true);
    try {
      await api.patch("/api/system/email", {
        from_address: systemFromAddress,
        from_name: systemFromName,
      });
      onSuccess("System email updated");
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to save");
    } finally {
      setSavingSystem(false);
    }
  }

  async function handleSendTestEmail() {
    onError("");
    onSuccess("");
    setSendingTest(true);
    try {
      const result = await api.patch<{ saved: boolean; test_sent: boolean; test_error?: string }>(
        "/api/system/email",
        {
          from_address: systemFromAddress,
          from_name: systemFromName,
          send_test: true,
        }
      );
      if (result.test_sent) {
        onSuccess("Test email sent to your address");
      } else if (result.test_error) {
        onError(`Test email failed: ${result.test_error}`);
      }
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to send test");
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>System Email</CardTitle>
          <CardDescription>
            Configure the &quot;from&quot; address for password resets, invitations, and other system emails
          </CardDescription>
        </CardHeader>
        {systemLoading ? (
          <CardContent>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> Loading...
            </div>
          </CardContent>
        ) : (
          <form onSubmit={handleSaveSystemEmail}>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label htmlFor="system-from-address" className="text-sm font-medium">From address</label>
                <Input
                  id="system-from-address"
                  value={systemFromAddress}
                  onChange={(e) => setSystemFromAddress(e.target.value)}
                  placeholder="noreply@yourdomain.com"
                  maxLength={254}
                />
                <p className="text-xs text-muted-foreground">
                  Must be a verified domain in your Resend account
                </p>
              </div>
              <div className="space-y-2">
                <label htmlFor="system-from-name" className="text-sm font-medium">From name</label>
                <Input
                  id="system-from-name"
                  value={systemFromName}
                  onChange={(e) => setSystemFromName(e.target.value)}
                  placeholder="Inboxes"
                  maxLength={255}
                />
              </div>
              {systemFromAddress && (
                <div className="bg-plate p-3 text-sm">
                  <span className="text-muted-foreground">Preview: </span>
                  <span className="font-medium">
                    {systemFromName
                      ? `${systemFromName} <${systemFromAddress}>`
                      : systemFromAddress}
                  </span>
                </div>
              )}
            </CardContent>
            <CardFooter className="flex gap-2">
              <Button disabled={savingSystem}>
                {savingSystem ? <Spinner className="mr-2" /> : null}
                Save
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={sendingTest || !systemFromAddress}
                onClick={handleSendTestEmail}
              >
                {sendingTest ? <Spinner className="mr-2" /> : null}
                Send Test Email
              </Button>
            </CardFooter>
          </form>
        )}
      </Card>
    </div>
  );
}
