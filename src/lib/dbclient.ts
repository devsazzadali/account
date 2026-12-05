// AccountStoreOne — browser data client.
//
// Drop-in replacement for the old hosted-backend client, backed by the app's own
// API routes (/api/db/[table]) so every query is authorized on the server
// with the Neon Auth session. The chainable builder keeps the call shape
// the screens were written against:
//   db.from('products').select('*').eq('id', x).order('created_at').single()
//   db.from('products').insert({...}) / .update({...}).eq(...) / .delete().eq(...)
// Realtime channels are implemented as polling subscriptions (the Neon
// replacement for hosted realtime in this app): subscribe() polls the
// filtered table every few seconds and fires callbacks for inserted /
// updated rows.

type Result<T = any> = { data: T; error: { message: string; code?: string } | null; count?: number };

interface Filter {
  op: string;
  col: string;
  value: unknown;
}

const enc = encodeURIComponent;

class QueryBuilder implements PromiseLike<Result<any>> {
  private table: string;
  private mode: "select" | "insert" | "update" | "delete" = "select";
  private payload: unknown = null;
  private filters: Filter[] = [];
  private orders: { col: string; ascending: boolean }[] = [];
  private limitN: number | null = null;
  private selectCols = "*";
  private singleFlag = false;
  private maybeSingleFlag = false;

  constructor(table: string) {
    this.table = table;
  }

  select(cols = "*") {
    this.selectCols = cols;
    return this;
  }
  insert(rows: unknown) {
    this.mode = "insert";
    this.payload = rows;
    return this;
  }
  update(fields: unknown) {
    this.mode = "update";
    this.payload = fields;
    return this;
  }
  delete() {
    this.mode = "delete";
    return this;
  }
  eq(col: string, value: unknown) { this.filters.push({ op: "eq", col, value }); return this; }
  neq(col: string, value: unknown) { this.filters.push({ op: "neq", col, value }); return this; }
  gt(col: string, value: unknown) { this.filters.push({ op: "gt", col, value }); return this; }
  gte(col: string, value: unknown) { this.filters.push({ op: "gte", col, value }); return this; }
  lt(col: string, value: unknown) { this.filters.push({ op: "lt", col, value }); return this; }
  lte(col: string, value: unknown) { this.filters.push({ op: "lte", col, value }); return this; }
  ilike(col: string, value: unknown) { this.filters.push({ op: "ilike", col, value }); return this; }
  in(col: string, values: unknown[]) { this.filters.push({ op: "in", col, value: (values as unknown[]).join(",") }); return this; }
  is(col: string, value: unknown) { this.filters.push({ op: "is", col, value: value === null ? "null" : value }); return this; }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }
  limit(n: number) { this.limitN = n; return this; }
  single() { this.singleFlag = true; return this; }
  maybeSingle() { this.maybeSingleFlag = true; return this; }

  private filterQuery(): string {
    return this.filters
      .map((f) => `${enc(`${f.op}.${f.col}`)}=${enc(String(f.value))}`)
      .join("&");
  }

  private async execute(): Promise<Result<any>> {
    try {
      if (this.mode === "select") {
        const params = new URLSearchParams();
        params.set("select", this.selectCols);
        for (const f of this.filters) params.set(`${f.op}.${f.col}`, String(f.value));
        for (const o of this.orders) params.append("order", `${o.col}.${o.ascending ? "asc" : "desc"}`);
        if (this.limitN != null) params.set("limit", String(this.limitN));
        if (this.singleFlag) params.set("single", "1");
        const res = await fetch(`/api/db/${this.table}?${params.toString()}`, { credentials: "same-origin", signal: AbortSignal.timeout(15_000) });
        const json = await res.json();
        if (this.maybeSingleFlag && json.error) return { data: null, error: null };
        return { data: json.data ?? null, error: json.error ?? null, count: typeof json.count === "number" ? json.count : undefined };
      }
      const q = this.filterQuery();
      const url = `/api/db/${this.table}${q ? `?${q}` : ""}`;
      if (this.mode === "insert") {
        const res = await fetch(url, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(this.payload),
          signal: AbortSignal.timeout(15_000),
        });
        const json = await res.json();
        if (json.error) return { data: null, error: json.error };
        const rows = json.data || [];
        return { data: this.singleFlag ? rows[0] ?? null : rows, error: null };
      }
      if (this.mode === "update") {
        const res = await fetch(url, {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(this.payload),
          signal: AbortSignal.timeout(15_000),
        });
        const json = await res.json();
        if (json.error) return { data: null, error: json.error };
        const rows = json.data || [];
        return { data: this.singleFlag ? rows[0] ?? null : rows, error: null };
      }
      // delete
      const res = await fetch(url, { method: "DELETE", credentials: "same-origin", signal: AbortSignal.timeout(15_000) });
      const json = await res.json();
      if (json.error) return { data: null, error: json.error };
      return { data: json.data || [], error: null };
    } catch (err) {
      return { data: null, error: { message: err instanceof Error ? err.message : "Network error" } };
    }
  }

  then<TResult1 = Result<any>, TResult2 = never>(
    onfulfilled?: ((value: Result<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

// ─── Polling "realtime" channels ───────────────────────────────────────────

interface ChannelHandler {
  event: string;
  table: string;
  filter?: string;
  callback: (payload: { new: any; old: any; eventType: string }) => void;
  // False until the handler's first SUCCESSFUL poll has built its
  // baseline snapshot. INSERT callbacks must never fire for rows that
  // already existed when the subscription started — the previous
  // size-based guard only suppressed the FIRST row of the first tick,
  // so every other pre-existing row replayed as a phantom "new" event
  // (e.g. a stale "New Order!" toast + chime on every admin login).
  // "Successful" is strict: an HTTP error status or an { error } body
  // means the poll FAILED even though fetch() itself resolved (ধাপ
  // ৫ক২ — such a response used to mark the handler initialized with
  // an EMPTY snapshot, so the whole recent window replayed as phantom
  // INSERTs on the next tick: 21 chimes + a saturated bell badge from
  // a single injected 500, measured in the browser).
  initialized?: boolean;
}

export class PollingChannel {
  private handlers: ChannelHandler[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private snapshot = new Map<string, string>();
  private ticking = false;

  on(type: string, filter: { event?: string; schema?: string; table?: string; filter?: string }, callback: ChannelHandler["callback"]) {
    if (type === "postgres_changes") {
      this.handlers.push({ event: filter.event || "*", table: filter.table || "", filter: filter.filter, callback });
    }
    return this;
  }

  subscribe() {
    if (this.timer) return this;
    const tick = async () => {
      // A slow poll (cold database, flaky network) must not stack
      // overlapping ticks on top of itself — the next interval tick
      // retries instead.
      if (this.ticking) return;
      this.ticking = true;
      try {
        for (const h of this.handlers) {
          try {
            let url = `/api/db/${h.table}?order=created_at.desc&limit=25`;
            if (h.filter) {
              const m = h.filter.match(/^([a-z_]+)=eq\.(.+)$/);
              if (m) url += `&eq.${m[1]}=${enc(m[2])}`;
            }
            const res = await fetch(url, { credentials: "same-origin", signal: AbortSignal.timeout(15_000) });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json || json.error || !Array.isArray(json.data)) {
              // Failed poll: leave the snapshot AND the initialized
              // flag untouched, so the first successful poll becomes
              // the silent baseline (never a phantom replay).
              throw new Error(`poll failed for ${h.table}`);
            }
            const rows: any[] = json.data;
            for (const row of rows) {
              const key = `${h.table}:${row.id}`;
              const serialized = JSON.stringify(row);
              const prev = this.snapshot.get(key);
              if (prev === undefined) {
                if (h.initialized && (h.event === "INSERT" || h.event === "*")) {
                  h.callback({ new: row, old: null, eventType: "INSERT" });
                }
              } else if (prev !== serialized && (h.event === "UPDATE" || h.event === "*")) {
                h.callback({ new: row, old: null, eventType: "UPDATE" });
              }
              this.snapshot.set(key, serialized);
            }
            // Baseline for this handler is only trusted after a full,
            // successful first poll — a failed first fetch must not turn
            // history into "new" events on the next tick either.
            h.initialized = true;
          } catch {
            // polling is best-effort; next tick retries
          }
        }
      } finally {
        this.ticking = false;
      }
    };
    // First tick only builds the snapshot so we don't replay history.
    tick();
    this.timer = setInterval(tick, 4000);
    return this;
  }

  unsubscribe() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

// ─── Storage (local uploads via /api/upload) ───────────────────────────────

function storageBucket(bucket: string) {
  return {
    async upload(path: string, file: File | Blob) {
      const form = new FormData();
      form.set("file", file as Blob, (file as File).name || path.split("/").pop() || "upload");
      form.set("bucket", bucket);
      const res = await fetch("/api/upload", { method: "POST", credentials: "same-origin", body: form, signal: AbortSignal.timeout(30_000) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return { data: null, error: { message: json.error || "Upload failed" } };
      return { data: { path: json.url, fullPath: json.url }, error: null };
    },
    getPublicUrl(path: string) {
      const url = path.startsWith("/uploads/") ? path : `/uploads/${bucket}/${path}`;
      return { data: { publicUrl: url } };
    },
  };
}

export const db = {
  from(table: string) {
    return new QueryBuilder(table);
  },
  channel(_name: string) {
    return new PollingChannel();
  },
  removeChannel(channel: PollingChannel) {
    channel?.unsubscribe?.();
    return Promise.resolve();
  },
  storage: { from: storageBucket },
};
