// In-memory store for running on your own computer. Same behaviour as store-dynamo.mjs.
export function memoryStore() {
  const rows = new Map();
  const key = (o) => `${o.pk}|${o.sk}`;
  const holds = (row, when = {}) =>
    Boolean(row) && Object.entries(when).every(([k, v]) => (row[k] ?? null) === v);

  return {
    async list(pk) {
      return [...rows.values()].filter((r) => r.pk === pk)
        .sort((a, b) => (a.sk < b.sk ? -1 : 1)).map((r) => structuredClone(r));
    },
    async get(pk, sk) {
      return structuredClone(rows.get(key({ pk, sk })));
    },
    /** Rows whose index key `gpk` equals this value (the "geo" index on AWS). */
    async byIndex(gpk) {
      return [...rows.values()].filter((r) => r.gpk === gpk).map((r) => structuredClone(r));
    },
    async remove(pk, sk) {
      rows.delete(key({ pk, sk }));
    },
    async putMany(items) {
      for (const item of items) rows.set(key(item), structuredClone(item));
    },
    async transact(ops) {
      const ok = ops.every((op) => op.put ? !rows.has(key(op.put)) : holds(rows.get(key(op)), op.when));
      if (!ok) return false;
      for (const op of ops) {
        if (op.put) rows.set(key(op.put), structuredClone(op.put));
        else if (op.set) Object.assign(rows.get(key(op)), structuredClone(op.set));
      }
      return true;
    },
  };
}
