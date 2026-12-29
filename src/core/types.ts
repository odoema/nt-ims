/** Shared data types. Every quantity is held in the item's own stock unit; every amount is in UGX. */

export type StockKind = 'm' | 'p'; // m = raw or packaging material, p = finished product

export interface Meta {
  id: string;
  createdAt?: number;
  createdBy?: string;
  createdByName?: string;
  updatedAt?: number;
  updatedByName?: string;
}

/** A physical batch or delivery on the shelf. Costs belong to lots, so stock value is always actual cost. */
export interface Lot {
  no: string;
  qty: number;
  cost: number;
  got: number; // quantity originally received
  in: string; // date received or made, YYYY-MM-DD
  exp?: string | null;
  src?: string | null; // purchase order or production batch it came from
  loc?: string | null;
}
export type Lots = Record<string, Lot>;

export interface Material extends Meta {
  name: string;
  kind: 'raw' | 'pack';
  category: string;
  unit: string;
  min: number;
  price: number; // latest purchase price per unit
  supplierId?: string | null;
  location?: string | null;
  notes?: string | null;
  active: boolean;
  qty: number;
  value: number;
  lots: Lots;
}

export interface Product extends Meta {
  name: string;
  category: string;
  size: string;
  price: number;
  min: number;
  shelfMonths: number;
  batchCode: string; // letters printed before the date in the batch number, such as WFW
  notes?: string | null;
  active: boolean;
  qty: number;
  reserved: number;
  value: number;
  lots: Lots;
  photos?: ProductPhoto[];
  thumb?: string | null; // small copy of the first photo, for lists
  produced: number;
  dispatched: number;
  damaged: number;
}

export interface FormulaLine { m: string; name: string; kind: 'raw' | 'pack'; qty: number; unit: string }
export interface Formula extends Meta {
  productId: string;
  productName: string;
  name: string;
  version: number;
  batchQty: number; // pieces this formula makes as written
  lines: FormulaLine[];
  overhead: number; // labour, energy and other cost for the batch as written
  method?: string | null;
  change?: string | null;
  active: boolean;
}

export interface LotUse { id: string; no: string; qty: number; cost: number; exp?: string | null }
export interface ProductionLine {
  m: string; name: string; kind: 'raw' | 'pack'; unit: string;
  need: number; issued: number; used: number; wasted: number; lots: LotUse[];
}
export type ProductionStatus = 'planned' | 'in_progress' | 'qc' | 'completed' | 'rejected' | 'cancelled';
export interface QcResult {
  colour: string; aroma: string; appearance: string; texture: string; ph: string; brix: string;
  weight: string; packaging: string; remarks: string; approved: boolean; accepted: number;
  sampleQty: number; sampleAt: string; sampleUntil: string;
  inspector: string; date: string;
}
export interface Production extends Meta {
  productId: string; productName: string;
  formulaId: string; formulaName: string; formulaVersion: number;
  qty: number; date: string; responsible: string; notes?: string | null;
  status: ProductionStatus;
  lines: ProductionLine[];
  overhead: number;
  batchNo?: string | null; // printed on the product, such as WFW141226
  startedOn?: string | null; finishedOn?: string | null; expiry?: string | null;
  good: number; lost: number; lossReason?: string | null;
  overrideReason?: string | null; overrideBy?: string | null;
  cancelReason?: string | null;
  costRaw: number; costPack: number; costTotal: number; unitCost: number;
  qc?: QcResult | null;
}

export interface Partner extends Meta {
  name: string; phone?: string; email?: string; address?: string; contact?: string; tin?: string;
  notes?: string; active: boolean;
}

export interface PurchaseLine {
  m: string; name: string; unit: string; qty: number; price: number; received: number; rejected: number;
  testing: number; // arrived and held until the quality test is done
}
export type PurchaseStatus = 'draft' | 'approved' | 'part_received' | 'received' | 'cancelled';
export interface Purchase extends Meta {
  supplierId: string; supplierName: string; date: string; expected?: string | null;
  lines: PurchaseLine[]; status: PurchaseStatus; total: number; receivedValue: number; paid: number;
  invoiceNo?: string | null; notes?: string | null; approvedBy?: string | null;
  
  payments: { date: string; amount: number; method: string; ref: string; by: string }[];
}

/** Goods that arrived from a supplier: received, tested, sampled, then released into stock. */
export interface IntakeLine {
  m: string; name: string; unit: string; price: number; arrived: number;
  lotNo: string; exp: string | null; loc: string | null;
  accepted: number; rejected: number; sample: number; sampleAt: string; sampleUntil: string | null;
  tests: { colour: string; smell: string; appearance: string; purity: string; moisture: string; packaging: string };
  remarks: string;
}
export interface Intake extends Meta {
  purchaseId: string; supplierId: string; supplierName: string; date: string; invoiceNo?: string | null;
  deliveredBy?: string | null; note?: string | null; lines: IntakeLine[];
  status: 'testing' | 'passed' | 'part_passed' | 'failed'; testedBy?: string | null; testedOn?: string | null;
}

export interface OrderLine {
  p: string; name: string; qty: number; list: number; price: number;
  reserved: number; preparing: number; dispatched: number; returned: number;
  lots?: LotUse[]; // kept on outlet sales, which have no dispatch of their own
}
export type OrderStatus = 'pending' | 'part_dispatched' | 'completed' | 'cancelled';
export interface Order extends Meta {
  customerId: string; customerName: string; date: string; due?: string | null; destination?: string | null;
  lines: OrderLine[]; subtotal: number; discount: number; total: number;
  paid: number; returnsValue: number; cogs: number;
  status: OrderStatus; counter?: boolean; outlet?: boolean; notes?: string | null; cancelReason?: string | null;
}

export interface Payment extends Meta {
  orderId: string; customerId: string; customerName: string;
  date: string; amount: number; method: string; ref?: string | null; reversalOf?: string | null; reason?: string | null;
}

export type DispatchStatus =
  | 'pending' | 'dispatched' | 'in_transit' | 'delivered' | 'partially_delivered' | 'returned' | 'cancelled';
export interface DispatchLine {
  p: string; name: string; qty: number; price: number;
  lots: LotUse[]; delivered: number; returned: number; damaged: number;
}
export interface Dispatch extends Meta {
  orderId: string; customerId: string; customerName: string; date: string;
  lines: DispatchLine[]; status: DispatchStatus;
  destination: string; method: string; vehicle?: string | null; driver?: string | null; phone?: string | null;
  parcelRef?: string | null; authorizedBy?: string | null; recipient?: string | null; deliveredOn?: string | null;
  remarks?: string | null; photos: { id: string; kind: string }[];
  /** Copied from the paper dispatch book. Goods had already left, so stock is not touched. */
  transportCost?: number; counter?: boolean; outlet?: boolean;
  legacy?: boolean; signedBy?: string | null;
}

/** Goods of ours on someone else's shelf. Not sold until the outlet reports the sale. */
export interface Outlet extends Meta { name: string; qty: number; stock: Record<string, { name: string; qty: number; lots: LotUse[] }> }
export type OutletEventType = 'SENT' | 'SOLD' | 'BACK' | 'COUNT' | 'UNDONE';
export interface OutletEvent extends Meta {
  type: OutletEventType; outletId: string; outletName: string; date: string; ref: string; note: string; prev: number; bal: number;
  /** value is the sale amount on SOLD and UNDONE, and cost on the others */
  lines: { p: string; name: string; d: number; bal: number; value: number }[];
}

/** Messages, receipts and reports from before the system. For looking up only: they never touch stock or money. */
export interface Lists { people: string[]; places: string[]; storage: string[]; carriers: string[] }
export interface RecordRow { ref: string; date: string; from: string; kind: string; text: string; amount: number }
export interface RecordBook extends Meta { month: string; rows: RecordRow[] }

export type JournalType =
  | 'OPENING' | 'RECEIPT' | 'ISSUE' | 'USAGE' | 'PRODUCTION' | 'DISPATCH' | 'SALE' | 'CUSTOMER_RETURN'
  | 'DAMAGE' | 'EXPIRED' | 'WASTAGE' | 'CORRECTION';
export interface JournalLine {
  k: StockKind; id: string; name: string; unit: string; kind: string;
  prev: number; bal: number; d: number; value: number; damaged?: number;
  lots: { id: string; no: string; d: number; cost: number; exp?: string | null }[];
}
/** The stock ledger. Entries are only ever added, never edited or removed. */
export interface Journal extends Meta {
  type: JournalType; date: string; ref: string; reason: string; party?: string | null;
  at: number; by: string; byName: string; lines: Record<string, JournalLine>;
}

export interface AdjustmentLine {
  k: StockKind; id: string; name: string; unit: string; lotId: string | null; lotNo: string;
  d: number; counted?: number | null; cost?: number; exp?: string | null; loc?: string | null;
}
export type AdjustType = 'OPENING' | 'DAMAGE' | 'EXPIRED' | 'WASTAGE' | 'CORRECTION';
export interface Adjustment extends Meta {
  type: AdjustType; date: string; reason: string; lines: AdjustmentLine[];
  status: 'pending' | 'approved' | 'rejected'; decidedBy?: string | null; decisionNote?: string | null;
}

export interface AuditEntry extends Meta { at: number; uid: string; name: string; action: string; entity: string; ref: string; summary: string }

export interface AppUser { uid: string; email: string; name: string; role: string; perms: string[]; active: boolean }
export interface Invite extends Meta { email: string; name: string; role: string; perms: string[] }

export interface Company {
  name: string; address: string; phone: string; email: string; tin: string; payTo: string;
  expiryDays: number;
}

export interface ProductPhoto { id: string; label: string }

export interface CostLine { m: string | null; name: string; kind: 'raw' | 'pack'; qty: number; unit: string; per: string; price: number }
/** A worked costing, kept exactly as it was on the day. It never changes stock, formulas or prices. */
export interface Costing extends Meta {
  title: string; productId: string | null; date: string;
  planned: number; good: number;
  lines: CostLine[];
  labour: number; power: number; transport: number; other: number;
  wholesale: number; retail: number; paper: number; notes: string | null;
  total: number; each: number;
}

/** One stretch of time somebody had the app open. What they changed is in the audit log under the same uid. */
export interface Visit {
  id: string; uid: string; name: string; email: string;
  start: number; seen: number; fresh: boolean; out: boolean;
  device: string; opened: string[]; files: { at: number; what: string }[];
}
