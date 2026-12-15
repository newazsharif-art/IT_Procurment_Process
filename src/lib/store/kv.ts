import { Redis } from "@upstash/redis";

/**
 * Minimal key-value abstraction over Upstash Redis with an in-memory fallback.
 * Keys passed in are logical (e.g. "sr:SR-1042"); the "ipp:" prefix is added here.
 * Values are plain strings (records are JSON-encoded by the repository layer).
 */
export const PREFIX = "ipp:";

export type WriteOp =
  | { op: "set"; key: string; value: string }
  | { op: "del"; key: string }
  | { op: "sadd"; key: string; member: string }
  | { op: "srem"; key: string; member: string }
  | { op: "zadd"; key: string; score: number; member: string }
  | { op: "lpush"; key: string; value: string }
  | { op: "hset"; key: string; field: string; value: string };

export interface KV {
  readonly kind: "upstash" | "memory";
  get(key: string): Promise<string | null>;
  mget(keys: string[]): Promise<(string | null)[]>;
  smembers(key: string): Promise<string[]>;
  zrange(key: string, rev?: boolean): Promise<string[]>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
  hgetall(key: string): Promise<Record<string, string>>;
  hget(key: string, field: string): Promise<string | null>;
  incr(key: string): Promise<number>;
  /** SET NX EX; returns true if the key was set */
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  exists(key: string): Promise<boolean>;
  /** Apply several writes atomically (MULTI/EXEC). */
  tx(ops: WriteOp[]): Promise<void>;
  /** Delete every key with the ipp: prefix (SCAN + DEL, never FLUSHDB). Returns count. */
  deleteAllPrefixed(): Promise<number>;
}

const k = (key: string) => PREFIX + key;

/* ------------------------------------------------------------------ */
/* Upstash                                                             */
/* ------------------------------------------------------------------ */

class UpstashKV implements KV {
  readonly kind = "upstash" as const;
  constructor(private r: Redis) {}

  async get(key: string) {
    return (await this.r.get<string>(k(key))) ?? null;
  }
  async mget(keys: string[]) {
    if (keys.length === 0) return [];
    const res = await this.r.mget<(string | null)[]>(...keys.map(k));
    return res.map((v) => v ?? null);
  }
  async smembers(key: string) {
    return (await this.r.smembers(k(key))) as string[];
  }
  async zrange(key: string, rev = false) {
    return (await this.r.zrange(k(key), 0, -1, rev ? { rev: true } : undefined)) as string[];
  }
  async lrange(key: string, start: number, stop: number) {
    return (await this.r.lrange(k(key), start, stop)) as string[];
  }
  async hgetall(key: string) {
    // With automaticDeserialization off, Upstash returns HGETALL as a flat
    // [field, value, field, value, ...] array rather than an object.
    const raw = (await this.r.hgetall(k(key))) as unknown;
    if (!raw) return {};
    if (Array.isArray(raw)) {
      const out: Record<string, string> = {};
      for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = String(raw[i + 1]);
      return out;
    }
    return raw as Record<string, string>;
  }
  async hget(key: string, field: string) {
    return ((await this.r.hget<string>(k(key), field)) ?? null) as string | null;
  }
  async incr(key: string) {
    return await this.r.incr(k(key));
  }
  async setNx(key: string, value: string, ttlSeconds: number) {
    const res = await this.r.set(k(key), value, { nx: true, ex: ttlSeconds });
    return res === "OK";
  }
  async exists(key: string) {
    return (await this.r.exists(k(key))) > 0;
  }
  async tx(ops: WriteOp[]) {
    if (ops.length === 0) return;
    const m = this.r.multi();
    for (const o of ops) {
      switch (o.op) {
        case "set": m.set(k(o.key), o.value); break;
        case "del": m.del(k(o.key)); break;
        case "sadd": m.sadd(k(o.key), o.member); break;
        case "srem": m.srem(k(o.key), o.member); break;
        case "zadd": m.zadd(k(o.key), { score: o.score, member: o.member }); break;
        case "lpush": m.lpush(k(o.key), o.value); break;
        case "hset": m.hset(k(o.key), { [o.field]: o.value }); break;
      }
    }
    await m.exec();
  }
  async deleteAllPrefixed() {
    let cursor: string | number = 0;
    let count = 0;
    do {
      const [next, keys]: [string | number, string[]] = await this.r.scan(cursor, { match: PREFIX + "*", count: 200 });
      cursor = next;
      if (keys.length) {
        count += await this.r.del(...keys);
      }
    } while (String(cursor) !== "0");
    return count;
  }
}

/* ------------------------------------------------------------------ */
/* In-memory (module singleton, survives HMR via globalThis)          */
/* ------------------------------------------------------------------ */

type MemVal =
  | { t: "s"; v: string; exp?: number }
  | { t: "set"; v: Set<string> }
  | { t: "z"; v: Map<string, number> }
  | { t: "l"; v: string[] }
  | { t: "h"; v: Map<string, string> };

class MemoryKV implements KV {
  readonly kind = "memory" as const;
  private m = new Map<string, MemVal>();

  private live(key: string): MemVal | undefined {
    const v = this.m.get(k(key));
    if (v && v.t === "s" && v.exp && v.exp < Date.now()) {
      this.m.delete(k(key));
      return undefined;
    }
    return v;
  }
  async get(key: string) {
    const v = this.live(key);
    return v && v.t === "s" ? v.v : null;
  }
  async mget(keys: string[]) {
    return Promise.all(keys.map((x) => this.get(x)));
  }
  async smembers(key: string) {
    const v = this.live(key);
    return v && v.t === "set" ? [...v.v] : [];
  }
  async zrange(key: string, rev = false) {
    const v = this.live(key);
    if (!v || v.t !== "z") return [];
    const arr = [...v.v.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
    if (rev) arr.reverse();
    return arr.map((e) => e[0]);
  }
  async lrange(key: string, start: number, stop: number) {
    const v = this.live(key);
    if (!v || v.t !== "l") return [];
    return v.v.slice(start, stop === -1 ? undefined : stop + 1);
  }
  async hgetall(key: string) {
    const v = this.live(key);
    return v && v.t === "h" ? Object.fromEntries(v.v) : {};
  }
  async hget(key: string, field: string) {
    const v = this.live(key);
    return v && v.t === "h" ? v.v.get(field) ?? null : null;
  }
  async incr(key: string) {
    const cur = Number((await this.get(key)) ?? "0") + 1;
    this.m.set(k(key), { t: "s", v: String(cur) });
    return cur;
  }
  async setNx(key: string, value: string, ttlSeconds: number) {
    if (this.live(key)) return false;
    this.m.set(k(key), { t: "s", v: value, exp: Date.now() + ttlSeconds * 1000 });
    return true;
  }
  async exists(key: string) {
    return !!this.live(key);
  }
  async tx(ops: WriteOp[]) {
    for (const o of ops) {
      const key = k(o.key);
      const cur = this.m.get(key);
      switch (o.op) {
        case "set": this.m.set(key, { t: "s", v: o.value }); break;
        case "del": this.m.delete(key); break;
        case "sadd": {
          const s = cur && cur.t === "set" ? cur : { t: "set" as const, v: new Set<string>() };
          s.v.add(o.member); this.m.set(key, s); break;
        }
        case "srem": if (cur && cur.t === "set") cur.v.delete(o.member); break;
        case "zadd": {
          const z = cur && cur.t === "z" ? cur : { t: "z" as const, v: new Map<string, number>() };
          z.v.set(o.member, o.score); this.m.set(key, z); break;
        }
        case "lpush": {
          const l = cur && cur.t === "l" ? cur : { t: "l" as const, v: [] as string[] };
          l.v.unshift(o.value); this.m.set(key, l); break;
        }
        case "hset": {
          const h = cur && cur.t === "h" ? cur : { t: "h" as const, v: new Map<string, string>() };
          h.v.set(o.field, o.value); this.m.set(key, h); break;
        }
      }
    }
  }
  async deleteAllPrefixed() {
    let n = 0;
    for (const key of [...this.m.keys()]) {
      if (key.startsWith(PREFIX)) { this.m.delete(key); n++; }
    }
    return n;
  }
}

/* ------------------------------------------------------------------ */

const g = globalThis as unknown as { __ippKv?: KV };

export function redisCredentials(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

export function getKV(): KV {
  if (g.__ippKv) return g.__ippKv;
  const creds = redisCredentials();
  g.__ippKv = creds
    ? new UpstashKV(new Redis({ url: creds.url, token: creds.token, automaticDeserialization: false }))
    : new MemoryKV();
  return g.__ippKv;
}
