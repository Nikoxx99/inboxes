"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { useDomains } from "@/contexts/domain-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { ChevronDown, ChevronUp, Pencil, Tag, Trash2 } from "lucide-react";
import type { SettingsFeedbackProps } from "./types";

export function LabelsTab({ onError, onSuccess, onConfirm }: SettingsFeedbackProps) {
  const queryClient = useQueryClient();
  const { orgId } = useDomains();
  const [customLabels, setCustomLabels] = useState<{ id: string; name: string }[]>([]);
  const [labelsLoading, setLabelsLoading] = useState(true);
  const [labelsError, setLabelsError] = useState("");
  const [newLabelName, setNewLabelName] = useState("");
  const [creatingLabel, setCreatingLabel] = useState(false);
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [editingLabelName, setEditingLabelName] = useState("");
  const editCancelledRef = useRef(false);
  const editSubmittedRef = useRef(false);

  const syncSidebarLabels = useCallback(() => {
    if (orgId) {
      queryClient.invalidateQueries({ queryKey: queryKeys.labels.list(orgId) });
    }
  }, [queryClient, orgId]);

  const loadLabels = useCallback(async () => {
    setLabelsLoading(true);
    setLabelsError("");
    try {
      const data = await api.get<{ id: string; name: string }[]>("/api/labels");
      setCustomLabels(data);
    } catch {
      setLabelsError("Failed to load labels");
    } finally {
      setLabelsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLabels();
  }, [loadLabels]);

  async function handleCreateLabel(e: React.FormEvent) {
    e.preventDefault();
    if (!newLabelName.trim()) return;
    onError("");
    onSuccess("");
    setCreatingLabel(true);
    try {
      await api.post("/api/labels", { name: newLabelName.trim() });
      setNewLabelName("");
      onSuccess("Label created");
      syncSidebarLabels();
      loadLabels();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to create label");
    } finally {
      setCreatingLabel(false);
    }
  }

  async function handleReorderLabel(labelId: string, direction: "up" | "down") {
    const idx = customLabels.findIndex((l) => l.id === labelId);
    if (idx < 0) return;
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= customLabels.length) return;

    const updated = [...customLabels];
    [updated[idx], updated[swapIdx]] = [updated[swapIdx], updated[idx]];
    setCustomLabels(updated);

    try {
      await api.patch("/api/labels/reorder", {
        order: updated.map((l, i) => ({ id: l.id, order: i })),
      });
      syncSidebarLabels();
    } catch (err) {
      setLabelsError(err instanceof ApiError ? err.message : "Failed to reorder labels");
      setCustomLabels(customLabels);
    }
  }

  async function handleRenameLabel(labelId: string, newName: string) {
    if (editCancelledRef.current || editSubmittedRef.current) return;
    editSubmittedRef.current = true;
    const trimmed = newName.trim();
    if (!trimmed) {
      setEditingLabelId(null);
      return;
    }
    onError("");
    try {
      await api.patch(`/api/labels/${labelId}`, { name: trimmed });
      setEditingLabelId(null);
      syncSidebarLabels();
      loadLabels();
    } catch (err) {
      editSubmittedRef.current = false;
      onError(err instanceof ApiError ? err.message : "Failed to rename label");
    }
  }

  function handleDeleteLabel(labelId: string) {
    onConfirm({
      title: "Delete label",
      description: "Delete this label? It will be removed from all threads.",
      confirmLabel: "Delete",
      destructive: true,
      onConfirm: async () => {
        onError("");
        try {
          await api.delete(`/api/labels/${labelId}`);
          syncSidebarLabels();
          loadLabels();
        } catch (err) {
          onError(err instanceof ApiError ? err.message : "Failed to delete label");
        }
      },
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Custom Labels</CardTitle>
          <CardDescription>Create labels to organize your email threads</CardDescription>
        </CardHeader>
        <form onSubmit={handleCreateLabel}>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2">
              <Input
                value={newLabelName}
                onChange={(e) => setNewLabelName(e.target.value)}
                placeholder="Label name"
                aria-label="New label name"
                required
                maxLength={100}
              />
              <Button disabled={creatingLabel} type="submit">
                {creatingLabel ? <Spinner className="mr-2" /> : null}
                Create
              </Button>
            </div>
          </CardContent>
        </form>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Labels</CardTitle>
          <CardDescription>{customLabels.length} custom label{customLabels.length !== 1 ? "s" : ""}</CardDescription>
        </CardHeader>
        <CardContent>
          {labelsLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> Loading labels...
            </div>
          ) : labelsError ? (
            <div className="flex flex-col items-center gap-2 py-4 text-sm">
              <span className="text-destructive">{labelsError}</span>
              <Button variant="outline" size="sm" onClick={loadLabels}>Retry</Button>
            </div>
          ) : customLabels.length === 0 ? (
            <p className="text-sm text-muted-foreground">No custom labels yet.</p>
          ) : (
            <div className="divide-y">
              {customLabels.map((label, labelIdx) => (
                <div key={label.id} className="flex items-center justify-between py-2.5">
                  {editingLabelId === label.id ? (
                    <form
                      className="flex items-center gap-2 flex-1"
                      onSubmit={(ev) => {
                        ev.preventDefault();
                        handleRenameLabel(label.id, editingLabelName);
                      }}
                    >
                      <Input
                        className="h-7 text-sm flex-1"
                        value={editingLabelName}
                        onChange={(ev) => setEditingLabelName(ev.target.value)}
                        aria-label="Rename label"
                        autoFocus
                        maxLength={100}
                        onBlur={() => handleRenameLabel(label.id, editingLabelName)}
                        onKeyDown={(ev) => {
                          if (ev.key === "Escape") {
                            ev.preventDefault();
                            ev.stopPropagation();
                            editCancelledRef.current = true;
                            setEditingLabelId(null);
                          }
                        }}
                      />
                    </form>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Tag className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="text-sm">{label.name}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={labelIdx === 0}
                      title="Move up"
                      aria-label={`Move ${label.name} up`}
                      onClick={() => handleReorderLabel(label.id, "up")}
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={labelIdx === customLabels.length - 1}
                      title="Move down"
                      aria-label={`Move ${label.name} down`}
                      onClick={() => handleReorderLabel(label.id, "down")}
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      title="Rename label"
                      aria-label={`Rename ${label.name}`}
                      onClick={() => {
                        editCancelledRef.current = false;
                        editSubmittedRef.current = false;
                        setEditingLabelId(label.id);
                        setEditingLabelName(label.name);
                      }}
                    >
                      <Pencil className="h-3 w-3" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      title="Delete label"
                      aria-label={`Delete ${label.name}`}
                      onClick={() => handleDeleteLabel(label.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
