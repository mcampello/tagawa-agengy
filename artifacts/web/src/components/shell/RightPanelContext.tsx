import { createContext, useContext, useState, useCallback, useMemo } from "react";
import type { ReactNode } from "react";

export interface RightPanelEntry {
  title: string;
  content: ReactNode;
}

interface RightPanelContextValue {
  entry: RightPanelEntry | null;
  open: (entry: RightPanelEntry) => void;
  close: () => void;
  toggle: (entry: RightPanelEntry) => void;
  isOpen: boolean;
}

const Ctx = createContext<RightPanelContextValue | null>(null);

export function RightPanelProvider({ children }: { children: ReactNode }) {
  const [entry, setEntry] = useState<RightPanelEntry | null>(null);

  const open = useCallback((e: RightPanelEntry) => setEntry(e), []);
  const close = useCallback(() => setEntry(null), []);
  const toggle = useCallback(
    (e: RightPanelEntry) => setEntry((prev) => (prev && prev.title === e.title ? null : e)),
    [],
  );

  const value = useMemo<RightPanelContextValue>(
    () => ({ entry, open, close, toggle, isOpen: entry !== null }),
    [entry, open, close, toggle],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRightPanel(): RightPanelContextValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useRightPanel must be used inside <RightPanelProvider>");
  return ctx;
}
