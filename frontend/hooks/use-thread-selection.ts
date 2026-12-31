"use client";

import { useState, useCallback, useMemo, useRef } from "react";

export function useThreadSelection(threadIds: string[]) {
  const [selection, setSelectedIds] = useState(() => new Set<string>());
  const anchor = useRef<string | null>(null);
  const selectedIds = useMemo(() => {
    if (!selection.size) return selection;
    const visible = new Set(threadIds);
    return new Set([...selection].filter(id => visible.has(id)));
  }, [threadIds, selection]);
  if (selectedIds.size !== selection.size) setSelectedIds(selectedIds);

  const toggleSelect = useCallback((id: string) => {
    anchor.current = null;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  // selectClick handles a checkbox click with range support: a shift-click
  // selects everything between the last clicked row and this one.
  const selectClick = useCallback(
    (id: string, index: number, shiftKey: boolean) => {
      const startIndex = anchor.current ? threadIds.indexOf(anchor.current) : -1;
      if (shiftKey && startIndex >= 0) {
        const start = Math.min(startIndex, index);
        const end = Math.max(startIndex, index);
        const range = threadIds.slice(start, end + 1);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const rangeId of range) next.add(rangeId);
          return next;
        });
      } else {
        toggleSelect(id);
      }
      anchor.current = id;
    },
    [threadIds, toggleSelect]
  );

  const allSelected = threadIds.length > 0 && selectedIds.size === threadIds.length;
  const someSelected = selectedIds.size > 0 && !allSelected;

  const selectIds = useCallback((ids: string[]) => {
    anchor.current = null;
    setSelectedIds(new Set(ids));
  }, []);
  const clearSelection = useCallback(() => selectIds([]), [selectIds]);
  const toggleSelectAll = useCallback(() => {
    selectIds(allSelected ? [] : threadIds);
  }, [allSelected, threadIds, selectIds]);

  return useMemo(
    () => ({
      selectedIds,
      toggleSelect,
      selectClick,
      toggleSelectAll,
      clearSelection,
      selectIds,
      allSelected,
      someSelected,
    }),
    [selectedIds, toggleSelect, selectClick, toggleSelectAll, clearSelection, selectIds, allSelected, someSelected]
  );
}
