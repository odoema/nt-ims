export const ugx = (n: number | undefined | null) => `UGX ${Math.round(n ?? 0).toLocaleString('en-UG')}`;
export const num = (n: number | undefined | null, dp = 3) =>
  (n ?? 0).toLocaleString('en-UG', { maximumFractionDigits: dp });

/** Business dates are East Africa Time calendar days, whatever the device clock's zone. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala' }).format(new Date());
export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const date = (d?: string | null) =>
  d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
export const dateTime = (ms?: number) =>
  ms ? new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' }) : '';

export const JOURNAL_LABEL: Record<string, string> = {
  OPENING: 'Opening stock', RECEIPT: 'Received from supplier', ISSUE: 'Issued to production', USAGE: 'Production usage settled',
  PRODUCTION: 'Received from production', DISPATCH: 'Dispatched', CUSTOMER_RETURN: 'Customer return',
  DAMAGE: 'Damaged', EXPIRED: 'Expired', WASTAGE: 'Wastage', CORRECTION: 'Stock correction',
};
export const STATUS_LABEL: Record<string, string> = {
  planned: 'Planned', in_progress: 'In production', qc: 'Awaiting quality check', completed: 'Completed',
  rejected: 'Rejected', cancelled: 'Cancelled', draft: 'Awaiting approval', approved: 'Approved',
  part_received: 'Part received', received: 'Received', pending: 'Pending', part_dispatched: 'Part dispatched',
  dispatched: 'Dispatched', in_transit: 'In transit', delivered: 'Delivered',
  testing: 'Being tested', passed: 'Passed', part_passed: 'Partly passed', failed: 'Failed',
  partially_delivered: 'Partially delivered', returned: 'Returned',
};
