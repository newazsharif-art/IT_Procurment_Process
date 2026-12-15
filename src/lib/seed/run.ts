import type { KV, WriteOp } from "../store/kv";
import { buildSeed, COMPANIES, HARDWARE, PEOPLE, VENDOR_CATEGORIES, VENDORS } from "./data";
import { srIndexOps } from "../repo-keys";

/** Delete every ipp: key (SCAN + DEL) and load the seed data again. */
export async function resetAndSeed(kv: KV): Promise<{ deleted: number; written: number }> {
  const deleted = await kv.deleteAllPrefixed();
  const ops: WriteOp[] = [];
  const j = JSON.stringify;

  for (const h of HARDWARE) ops.push({ op: "hset", key: "ref:hardware", field: h.hardwareType, value: j(h) });
  for (const v of VENDORS) ops.push({ op: "hset", key: "ref:vendors", field: v.vendorId, value: j(v) });
  for (const c of VENDOR_CATEGORIES) ops.push({ op: "zadd", key: `ref:vendor-category:${c.category}`, score: c.priority, member: c.vendorId });
  for (const c of COMPANIES) ops.push({ op: "hset", key: "ref:company", field: c.companyName, value: j(c) });
  for (const p of PEOPLE) ops.push({ op: "hset", key: "ref:people", field: p.email, value: j(p) });

  const seed = buildSeed();
  for (const s of seed.srs) ops.push(...srIndexOps(s));
  // Activity lists are newest first: LPUSH in chronological order.
  const sorted = [...seed.activities].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  for (const a of sorted) ops.push({ op: "lpush", key: `sr:${a.requestId}:activity`, value: j(a) });
  for (const r of seed.rfqs) {
    ops.push({ op: "set", key: `rfq:${r.rfqId}`, value: j(r) });
    ops.push({ op: "set", key: `sr:${r.requestId}:rfq`, value: r.rfqId });
  }
  for (const v of seed.rfqVendors) ops.push({ op: "hset", key: `rfq:${v.rfqId}:vendors`, field: v.vendorId, value: j(v) });
  for (const o of seed.options) ops.push({ op: "hset", key: `rfq:${o.rfqId}:options`, field: o.optionId, value: j(o) });
  for (const c of seed.choices) ops.push({ op: "set", key: `choice:${c.requestId}`, value: j(c) });
  for (const p of seed.pos) {
    ops.push({ op: "set", key: `po:${p.poId}`, value: j(p) });
    ops.push({ op: "set", key: `sr:${p.requestId}:po`, value: p.poId });
  }
  for (const t of seed.opusTasks) ops.push({ op: "set", key: `opustask:${t.requestId}`, value: j(t) });
  ops.push({ op: "set", key: "seq:sr", value: String(seed.seq.sr) });
  ops.push({ op: "set", key: "seq:po", value: String(seed.seq.po) });
  ops.push({ op: "set", key: "seq:rfq", value: String(seed.seq.rfq) });
  ops.push({ op: "set", key: "meta:seededAt", value: new Date().toISOString() });

  // Chunk to stay well inside Upstash request size limits.
  for (let i = 0; i < ops.length; i += 250) await kv.tx(ops.slice(i, i + 250));
  return { deleted, written: ops.length };
}
