import { createContext, useContext } from "react";
import type { RoomReport, RoomScenarioId } from "../rooms/domain/room";

// This is a presentation boundary. Neither private room answers nor archived
// conversations are accepted as arguments to the chat entry points.
export type ReadyReport = Extract<RoomReport, { status: "ready" }> & { readonly scenarioId?: RoomScenarioId };
export type PanelSize = "closed" | "half" | "full";
export type MemoryLink = Readonly<{ id: string; title: string; kind: "created" | "reference" }>;
export type ChatLine = Readonly<{
  id: string; role: "user" | "assistant"; text: string; links?: readonly MemoryLink[];
}>;
export type OverlayProps = Readonly<{
  panel: PanelSize;
  onPanelChange: (size: PanelSize) => void;
  greeting: string | null;
  onDismissGreeting: () => void;
  onLauncherHeight?: (height: number) => void;
  messages: readonly ChatLine[];
  openingReady?: boolean;
  suggestions: readonly string[];
  draft: string;
  onDraftChange: (value: string, source?: "suggestion") => void;
  onSend: (text: string) => void;
  onNewConversation?: () => void;
  busy: boolean;
  error: string | null;
  remaining: number | null;
  onRetry: () => void;
  retryable?: boolean;
  localSaveRetry?: boolean;
  onOpenRooms: () => void;
  onOpenMemory: (id?: string) => void;
}>;

export type MemoryView = Readonly<{
  id: string; title: string; summary: string; category: string; updatedAt: string;
  revision: string; aiEnabled: boolean;
  timeline: readonly Readonly<{ id: string; date: string; text: string }>[];
}>;
export type MemoryEdit = Pick<MemoryView, "title" | "summary" | "aiEnabled" | "timeline">;
export type HistoryItem = Readonly<{
  id: string; title: string; updatedAt: string; messages: readonly ChatLine[];
}>;
export type Library = Readonly<{
  memories: readonly MemoryView[];
  history: readonly HistoryItem[];
  loading: boolean;
  error: string | null;
  syncNotice: string | null;
  conflicts?: readonly Readonly<{ local: MemoryView; current: MemoryView }>[];
  discardConflict?: (id: string, revision: string) => Promise<void>;
  refresh: () => void;
  updateMemory: (id: string, revision: string, edit: MemoryEdit) => Promise<void>;
  deleteMemory: (id: string, revision: string) => Promise<void>;
  deleteHistory: (id: string) => Promise<void>;
}>;

export type CaveActions = Readonly<{
  canDiscuss?: boolean;
  openAI: () => void;
  discussReport: (report: ReadyReport) => void;
  openMemory: (id?: string) => void;
  openRooms: () => void;
}>;

export const CaveActionsContext = createContext<CaveActions | null>(null);
export const CaveLibraryContext = createContext<Library | null>(null);

export function useCaveActions() {
  return useContext(CaveActionsContext);
}

export function useCaveLibrary() {
  return useContext(CaveLibraryContext);
}
