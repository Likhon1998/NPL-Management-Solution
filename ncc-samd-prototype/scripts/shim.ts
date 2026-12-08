/* In-memory localStorage shim for Node-side verification scripts. Import this module first. */
export class MemStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.has(k) ? (this.m.get(k) as string) : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
export const ls = new MemStorage();
(globalThis as any).localStorage = ls;
(globalThis as any).window = { addEventListener() {}, dispatchEvent() { return true; } };
