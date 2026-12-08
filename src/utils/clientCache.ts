interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  savedAt: number;
}

interface CacheStore<T> {
  entries: Record<string, CacheEntry<T>>;
}

const CACHE_PREFIX = "trip_planner_cache_";

function readStore<T>(storageKey: string): CacheStore<T> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { entries: {} };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.entries && typeof parsed.entries === "object") {
      return { entries: parsed.entries as Record<string, CacheEntry<T>> };
    }
  } catch {
    // Ignore storage or JSON parse errors
  }
  return { entries: {} };
}

function writeStore<T>(storageKey: string, store: CacheStore<T>): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(store));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function getCachedValue<T>(namespace: string, key: string): T | null {
  if (typeof window === "undefined" || !key) return null;
  const storageKey = `${CACHE_PREFIX}${namespace}`;
  const store = readStore<T>(storageKey);
  const entry = store.entries[key];
  if (!entry) return null;

  if (typeof entry.expiresAt !== "number" || Date.now() > entry.expiresAt) {
    delete store.entries[key];
    writeStore(storageKey, store);
    return null;
  }

  return entry.value;
}

export function setCachedValue<T>(
  namespace: string,
  key: string,
  value: T,
  ttlMs: number,
  maxEntries = 20
): void {
  if (typeof window === "undefined" || !key) return;
  const storageKey = `${CACHE_PREFIX}${namespace}`;
  const now = Date.now();
  const store = readStore<T>(storageKey);

  // Prune expired entries first
  for (const [k, entry] of Object.entries(store.entries)) {
    if (!entry || typeof entry.expiresAt !== "number" || now > entry.expiresAt) {
      delete store.entries[k];
    }
  }

  store.entries[key] = {
    value,
    expiresAt: now + ttlMs,
    savedAt: now,
  };

  // Enforce bounded entry count by evicting oldest saved entries
  const keys = Object.keys(store.entries);
  if (keys.length > maxEntries) {
    keys.sort((a, b) => (store.entries[a]?.savedAt || 0) - (store.entries[b]?.savedAt || 0));
    const excess = keys.length - maxEntries;
    for (let i = 0; i < excess; i++) {
      delete store.entries[keys[i]];
    }
  }

  writeStore(storageKey, store);
}
