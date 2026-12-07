import fs from "node:fs";
import path from "node:path";
import type { OymasDashboardData } from "@/types/oymas";

type StoreMap = Record<string, OymasDashboardData>;

declare global {
  var __oymasStoreMap: StoreMap | null | undefined;
}

const CACHE_FILE = path.join(process.cwd(), ".oym-cache.json");
const DEFAULT_TOKEN = "local-default";
const UPSTASH_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export function sanitizeSyncToken(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return DEFAULT_TOKEN;
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 40);
  return cleaned.length >= 4 ? cleaned : DEFAULT_TOKEN;
}

function getUpstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (url && token) {
    return { url: url.replace(/\/+$/, ""), token };
  }
  return null;
}

function loadLocalStore(): StoreMap {
  if (globalThis.__oymasStoreMap) {
    return globalThis.__oymasStoreMap;
  }
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const raw = fs.readFileSync(CACHE_FILE, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object") {
        // Migrate legacy single-session file format automatically
        if ("student" in parsed && "mode" in parsed) {
          const migrated: StoreMap = { [DEFAULT_TOKEN]: parsed as OymasDashboardData };
          globalThis.__oymasStoreMap = migrated;
          return migrated;
        }
        globalThis.__oymasStoreMap = parsed as StoreMap;
        return globalThis.__oymasStoreMap;
      }
    }
  } catch {
    // Ignore corrupt or unreadable cache file
  }
  globalThis.__oymasStoreMap = {};
  return globalThis.__oymasStoreMap;
}

function persistLocalStore(store: StoreMap): void {
  globalThis.__oymasStoreMap = store;
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(store, null, 2), "utf8");
  } catch {
    // Gracefully skip disk write on read-only serverless filesystems
  }
}

export async function setSyncedOymasData(
  data: OymasDashboardData | null,
  rawToken?: string | null
): Promise<void> {
  const tokenKey = sanitizeSyncToken(rawToken);
  const upstash = getUpstashConfig();

  if (upstash) {
    const redisKey = `oym:sync:${tokenKey}`;
    try {
      if (data === null) {
        await fetch(`${upstash.url}/del/${encodeURIComponent(redisKey)}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${upstash.token}` },
        });
      } else {
        await fetch(
          `${upstash.url}/set/${encodeURIComponent(redisKey)}?EX=${UPSTASH_TTL_SECONDS}`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${upstash.token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(data),
          }
        );
      }
    } catch {
      // Fall through to local store fallback
    }
  }

  const store = loadLocalStore();
  if (data === null) {
    delete store[tokenKey];
  } else {
    store[tokenKey] = data;
  }
  persistLocalStore(store);
}

export async function getSyncedOymasData(
  rawToken?: string | null
): Promise<OymasDashboardData | null> {
  const tokenKey = sanitizeSyncToken(rawToken);
  const upstash = getUpstashConfig();

  if (upstash) {
    const redisKey = `oym:sync:${tokenKey}`;
    try {
      const res = await fetch(`${upstash.url}/get/${encodeURIComponent(redisKey)}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${upstash.token}` },
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as { result?: string | OymasDashboardData | null };
        if (json.result) {
          return typeof json.result === "string"
            ? (JSON.parse(json.result) as OymasDashboardData)
            : json.result;
        }
      }
    } catch {
      // Fall back to local store
    }
  }

  const store = loadLocalStore();
  return store[tokenKey] ?? null;
}
