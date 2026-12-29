import { useState } from 'react';
import type { AdjustType, Lots, StockKind } from '../core/types';
import { addMonths, JOURNAL_LABEL, num, today } from '../core/format';
import { r6 } from '../core/units';
import { submitAdjustment } from '../core/flows/stock';
import { Area, Note, NumField, PickField, Sheet, Text } from './kit';
import { useCan, useSession } from './store';

interface Item { id: string; name: string; lots: Lots }
const doneText = (r: any) => (r.posted ? `Stock updated. Reference ${r.no}` : `Sent for approval. Reference ${r.no}`);
const Approval = () => (useCan()('stock.approve') ? null : <Note>An administrator will check this before stock changes.</Note>);

export function AdjustSheet({ k, item, unit, onClose }: { k: StockKind; item: Item; unit: string; onClose: () => void }) {
  const { ctx } = useSession();
  const lots = Object.entries(item.lots).filter(([, l]) => l.qty > 0);
  const [type, setType] = useState<AdjustType>('CORRECTION');
  const [lotId, setLot] = useState(lots[0]?.[0] ?? '');
  const [n, setN] = useState(0);
  const [reason, setReason] = useState('');
  const lot = item.lots[lotId];
  const count = type === 'CORRECTION';
  const d = !lot ? 0 : count ? r6(n - lot.qty) : -n;
  return (
    <Sheet title={`Count or adjust ${item.name}`} onClose={onClose} saveLabel="Submit" done={doneText} onSave={() => submitAdjustment(ctx, { type, reason, lines: [{ k, id: item.id, name: item.name, unit, lotId, lotNo: lot.no, d, counted: count ? n : null }] })}>
      <Approval />
      <div className="form">
        <PickField label="What happened" value={type} onChange={(v) => setType(v as AdjustType)} placeholder={null} options={[['CORRECTION', 'Stock count: enter what is really there'], ['DAMAGE', JOURNAL_LABEL.DAMAGE], ['EXPIRED', JOURNAL_LABEL.EXPIRED], ['WASTAGE', JOURNAL_LABEL.WASTAGE]]} wide />
        <PickField label="Lot or batch" value={lotId} onChange={setLot} placeholder={null} options={lots.map(([id, l]) => [id, `${l.no}: ${num(l.qty)} ${unit}`])} wide />
        <NumField label={count ? `Counted (${unit})` : `Quantity lost (${unit})`} value={n} onChange={setN} hint={lot && `System shows ${num(lot.qty)}. ${d ? `Stock will change by ${d > 0 ? '+' : ''}${num(d)}.` : 'No change.'}`} wide />
        <Area label="Reason" value={reason} onChange={setReason} hint="Required. It stays in the stock history with your name." />
      </div>
    </Sheet>
  );
}

export function OpeningSheet({ k, item, unit, price, shelfMonths, onClose }: { k: StockKind; item: Item; unit: string; price: number; shelfMonths?: number; onClose: () => void }) {
  const { ctx } = useSession();
  const [v, set] = useState({ qty: 0, cost: price, no: '', exp: shelfMonths ? addMonths(today(), shelfMonths) : '', loc: '', reason: 'Opening stock count' });
  return (
    <Sheet title={`Opening stock for ${item.name}`} onClose={onClose} saveLabel="Submit" done={doneText} onSave={() => submitAdjustment(ctx, { type: 'OPENING', reason: v.reason, lines: [{ k, id: item.id, name: item.name, unit, lotId: null, lotNo: v.no, d: v.qty, cost: v.cost, exp: v.exp || null, loc: v.loc || null }] })}>
      <p>Use this once, for stock you already had before starting the system. New deliveries go through Purchases, and new batches through Production.</p><Approval />
      <div className="form">
        <NumField label={`Quantity (${unit})`} value={v.qty} onChange={(qty) => set({ ...v, qty })} /><NumField label={`Cost per ${unit === 'pcs' ? 'piece' : unit} (UGX)`} value={v.cost} onChange={(cost) => set({ ...v, cost })} hint={k === 'p' ? 'What it cost to make, not the selling price.' : undefined} />
        <Text label="Lot or batch number" value={v.no} onChange={(no) => set({ ...v, no })} placeholder="If known" /><Text label="Expiry date" type="date" value={v.exp} onChange={(exp) => set({ ...v, exp })} />
        <Text label="Location" value={v.loc} onChange={(loc) => set({ ...v, loc })} wide /><Area label="Reason" value={v.reason} onChange={(reason) => set({ ...v, reason })} />
      </div>
    </Sheet>
  );
}
