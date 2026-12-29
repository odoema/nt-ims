/**
 * The storage contract. Two implementations exist: Firestore (live) and memory (demo and tests).
 * Workflows only ever talk to this interface, so what the tests exercise is what runs live.
 */
export interface Query {
  where?: [field: string, op: '==' | '>=' | '<=' | 'in', value: unknown][];
  orderBy?: [field: string, dir: 'asc' | 'desc'];
  limit?: number;
}
export interface RawTx {
  get(path: string): Promise<any | null>;
  set(path: string, data: any): void;
  update(path: string, patch: any): void;
}
export interface Db {
  mode: 'live' | 'demo';
  serverTime(): any;
  newId(): string;
  run<T>(fn: (tx: RawTx) => Promise<T>): Promise<T>;
  watch(col: string, q: Query, cb: (docs: any[]) => void, onError: (e: Error) => void): () => void;
  list(col: string, q?: Query): Promise<any[]>;
  get(path: string): Promise<any | null>;
}
