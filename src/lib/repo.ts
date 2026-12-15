import "server-only";
import { getKV, type WriteOp } from "./store/kv";
import { resetAndSeed } from "./seed/run";
import { srIndexOps } from "./repo-keys";
import type {
  Activity, CompanyReference, HardwareCatalogue, OpusTask, OutboundCall, Person, PurchaseOrder, QuoteOption, Rfq,
  RfqVendor, ServiceRequest, Vendor, VendorChoice,
} from "./types";

const j = JSON.stringify;
const parse = <T>(s: string | null | undefined): T | null => (s ? (JSON.parse(s) as T) : null);

const g = globalThis as unknown as { __ippSeeding?: Promise<void> | null };

/** Seed automatically on first use (empty store). */
export async function ensureSeeded(): Promise<void> {
  const kv = getKV();
  if (g.__ippSeeding) return g.__ippSeeding;
  if (await kv.exists("meta:seededAt")) return;
  g.__ippSeeding = resetAndSeed(kv).then(() => undefined).finally(() => { g.__ippSeeding = null; });
  return g.__ippSeeding;
}

async function kv() {
  await ensureSeeded();
  return getKV();
}

export async function resetDemo() {
  return resetAndSeed(getKV());
}

export const storeKind = () => getKV().kind;

/* ---------------- Service requests ---------------- */

export async function getSR(id: string): Promise<ServiceRequest | null> {
  return parse<ServiceRequest>(await (await kv()).get(`sr:${id}`));
}

export async function listSRs(): Promise<ServiceRequest[]> {
  const store = await kv();
  const ids = await store.zrange("sr:all", true);
  const vals = await store.mget(ids.map((id) => `sr:${id}`));
  return vals.map((v) => parse<ServiceRequest>(v)).filter((x): x is ServiceRequest => !!x);
}

/** Save an SR and push activity entries in the same MULTI transaction. */
export async function writeSR(sr: ServiceRequest, activities: Activity[] = [], extra: WriteOp[] = []) {
  const store = await kv();
  const ops: WriteOp[] = [...srIndexOps(sr), ...extra];
  for (const a of activities) ops.push({ op: "lpush", key: `sr:${a.requestId}:activity`, value: j(a) });
  await store.tx(ops);
}

export async function writeOps(ops: WriteOp[]) {
  await (await kv()).tx(ops);
}

export async function getActivity(id: string): Promise<Activity[]> {
  const list = await (await kv()).lrange(`sr:${id}:activity`, 0, -1);
  return list.map((s) => JSON.parse(s) as Activity);
}

export async function nextSeq(name: "sr" | "po" | "rfq"): Promise<number> {
  return (await kv()).incr(`seq:${name}`);
}

/* ---------------- Reference data ---------------- */

export async function getHardware(): Promise<HardwareCatalogue[]> {
  const h = await (await kv()).hgetall("ref:hardware");
  return Object.values(h).map((s) => JSON.parse(s) as HardwareCatalogue)
    .sort((a, b) => a.category.localeCompare(b.category) || a.hardwareType.localeCompare(b.hardwareType));
}

export async function getVendors(): Promise<Vendor[]> {
  const h = await (await kv()).hgetall("ref:vendors");
  return Object.values(h).map((s) => JSON.parse(s) as Vendor);
}

export async function getVendorPriority(category: string): Promise<{ vendorId: string; priority: number }[]> {
  const ids = await (await kv()).zrange(`ref:vendor-category:${category}`);
  return ids.map((vendorId, i) => ({ vendorId, priority: i + 1 }));
}

export async function getCompanies(): Promise<CompanyReference[]> {
  const h = await (await kv()).hgetall("ref:company");
  return Object.values(h).map((s) => JSON.parse(s) as CompanyReference);
}

export async function getPeople(): Promise<Person[]> {
  const h = await (await kv()).hgetall("ref:people");
  return Object.values(h).map((s) => JSON.parse(s) as Person);
}

/* ---------------- RFQ ---------------- */

export interface RfqBundle {
  rfq: Rfq;
  vendors: RfqVendor[];
  options: QuoteOption[];
}

export async function getRfqId(srId: string): Promise<string | null> {
  return (await kv()).get(`sr:${srId}:rfq`);
}

export async function getRfqBundle(srId: string): Promise<RfqBundle | null> {
  const store = await kv();
  const rfqId = await store.get(`sr:${srId}:rfq`);
  if (!rfqId) return null;
  const rfq = parse<Rfq>(await store.get(`rfq:${rfqId}`));
  if (!rfq) return null;
  const [v, o] = await Promise.all([store.hgetall(`rfq:${rfqId}:vendors`), store.hgetall(`rfq:${rfqId}:options`)]);
  return {
    rfq,
    vendors: Object.values(v).map((s) => JSON.parse(s) as RfqVendor),
    options: Object.values(o).map((s) => JSON.parse(s) as QuoteOption).sort((a, b) => a.optionNumber - b.optionNumber),
  };
}

export async function listAllRfqVendors(srIds: string[]): Promise<{ rfq: Rfq; vendors: RfqVendor[] }[]> {
  const store = await kv();
  const rfqIds = (await store.mget(srIds.map((id) => `sr:${id}:rfq`))).filter((x): x is string => !!x);
  const out: { rfq: Rfq; vendors: RfqVendor[] }[] = [];
  const rfqs = await store.mget(rfqIds.map((id) => `rfq:${id}`));
  for (let i = 0; i < rfqIds.length; i++) {
    const rfq = parse<Rfq>(rfqs[i]);
    if (!rfq) continue;
    const v = await store.hgetall(`rfq:${rfqIds[i]}:vendors`);
    out.push({ rfq, vendors: Object.values(v).map((s) => JSON.parse(s) as RfqVendor) });
  }
  return out;
}

export const rfqOps = {
  rfq: (r: Rfq): WriteOp[] => [
    { op: "set", key: `rfq:${r.rfqId}`, value: j(r) },
    { op: "set", key: `sr:${r.requestId}:rfq`, value: r.rfqId },
  ],
  vendor: (v: RfqVendor): WriteOp => ({ op: "hset", key: `rfq:${v.rfqId}:vendors`, field: v.vendorId, value: j(v) }),
  option: (o: QuoteOption): WriteOp => ({ op: "hset", key: `rfq:${o.rfqId}:options`, field: o.optionId, value: j(o) }),
};

/* ---------------- Choice and PO ---------------- */

export async function getChoice(srId: string): Promise<VendorChoice | null> {
  return parse<VendorChoice>(await (await kv()).get(`choice:${srId}`));
}

export const choiceOp = (c: VendorChoice): WriteOp => ({ op: "set", key: `choice:${c.requestId}`, value: j(c) });

export async function getPO(poId: string): Promise<PurchaseOrder | null> {
  return parse<PurchaseOrder>(await (await kv()).get(`po:${poId}`));
}

export async function getPOForSR(srId: string): Promise<PurchaseOrder | null> {
  const store = await kv();
  const poId = await store.get(`sr:${srId}:po`);
  return poId ? parse<PurchaseOrder>(await store.get(`po:${poId}`)) : null;
}

export async function listPOs(srIds: string[]): Promise<PurchaseOrder[]> {
  const store = await kv();
  const poIds = (await store.mget(srIds.map((id) => `sr:${id}:po`))).filter((x): x is string => !!x);
  const vals = await store.mget(poIds.map((id) => `po:${id}`));
  return vals.map((v) => parse<PurchaseOrder>(v)).filter((x): x is PurchaseOrder => !!x);
}

export const poOps = (p: PurchaseOrder): WriteOp[] => [
  { op: "set", key: `po:${p.poId}`, value: j(p) },
  { op: "set", key: `sr:${p.requestId}:po`, value: p.poId },
];

/* ---------------- Opus off-platform tasks (spec 02) ---------------- */

/** The open off-platform task of an SR, with its callback. Server-side only. */
export async function getOpusTask(srId: string): Promise<OpusTask | null> {
  return parse<OpusTask>(await (await kv()).get(`opustask:${srId}`));
}

export const opusTaskOps = {
  set: (t: OpusTask): WriteOp => ({ op: "set", key: `opustask:${t.requestId}`, value: j(t) }),
  del: (srId: string): WriteOp => ({ op: "del", key: `opustask:${srId}` }),
};

/* ---------------- Opus outbound log and event idempotency ---------------- */

export async function recordOutbound(c: OutboundCall) {
  await (await kv()).tx([{ op: "lpush", key: "opus:outbound", value: j(c) }]);
}

export async function listOutbound(limit = 50): Promise<OutboundCall[]> {
  const list = await (await kv()).lrange("opus:outbound", 0, limit - 1);
  return list.map((s) => JSON.parse(s) as OutboundCall);
}

/** Returns true the first time an eventId is seen (SET NX, 7-day TTL). */
export async function markEventProcessed(eventId: string): Promise<boolean> {
  return (await kv()).setNx(`evt:${eventId}`, new Date().toISOString(), 7 * 24 * 3600);
}
