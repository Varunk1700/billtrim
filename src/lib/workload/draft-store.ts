import { emptyDraft, parseDraft, serializeDraft, type Draft } from "./draft";

/**
 * Keeps the form's draft in browser storage so it survives a reload, and lets React read
 * it with useSyncExternalStore. The server has no storage, so it renders the empty draft;
 * after hydration the browser switches to the saved one.
 */

export const DRAFT_STORAGE_KEY = "billtrim:draft:v1";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface DraftStore {
  getSnapshot(): Draft;
  getServerSnapshot(): Draft;
  subscribe(listener: () => void): () => void;
  set(draft: Draft): void;
  reset(): void;
}

export function createDraftStore(storage: StorageLike | null, key = DRAFT_STORAGE_KEY): DraftStore {
  const fallback = emptyDraft();
  const listeners = new Set<() => void>();
  // Memory copy for when storage is unavailable or full (private mode, quota).
  let memory: string | null = null;
  let useMemory = storage === null;
  // Cache by raw string so getSnapshot returns the same object until the data changes.
  let cachedRaw: string | null | undefined;
  let cached: Draft = fallback;

  const read = (): string | null => {
    if (useMemory) return memory;
    try {
      return storage!.getItem(key);
    } catch {
      useMemory = true;
      return memory;
    }
  };
  const notify = () => listeners.forEach((l) => l());

  return {
    getSnapshot() {
      const raw = read();
      if (raw !== cachedRaw) {
        cachedRaw = raw;
        cached = parseDraft(raw) ?? fallback;
      }
      return cached;
    },
    getServerSnapshot: () => fallback,
    subscribe(listener) {
      listeners.add(listener);
      // Another tab saved a change: show it here too.
      const onStorage = (e: StorageEvent) => e.key === key && listener();
      if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
      };
    },
    set(draft) {
      const raw = serializeDraft(draft);
      memory = raw;
      if (!useMemory) {
        try {
          storage!.setItem(key, raw);
        } catch {
          // Storage full or blocked: the memory copy keeps the form working for this visit.
          useMemory = true;
        }
      }
      notify();
    },
    reset() {
      memory = null;
      try {
        storage?.removeItem(key);
      } catch {
        // Nothing saved to remove.
      }
      notify();
    },
  };
}

let browserStore: DraftStore | null = null;

/** The store for this browser tab, created on first use. */
export function draftStore(): DraftStore {
  if (!browserStore) {
    let storage: StorageLike | null = null;
    try {
      storage = typeof window !== "undefined" ? window.localStorage : null;
    } catch {
      storage = null;
    }
    browserStore = createDraftStore(storage);
  }
  return browserStore;
}
