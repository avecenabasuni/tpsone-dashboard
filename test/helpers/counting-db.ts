// Drizzle di atas binding D1 yang menghitung query per invocation, mengikuti
// cara D1 menghitung batas "queries per Worker invocation": satu `batch()`
// dihitung satu query, bukan satu per statement.
//
// Yang dihitung adalah eksekusi (`all`, `run`, `first`, `raw`, `batch`), bukan
// `prepare`, karena Drizzle kadang menyiapkan statement batch dua kali.
import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { type Db, schema } from "../../worker/db/client";

const EXECUTE_METHODS = ["all", "run", "first", "raw"] as const;

export function countingDb(): { db: Db; count: () => number } {
  let queries = 0;

  function track(stmt: D1PreparedStatement): D1PreparedStatement {
    const target = stmt as unknown as Record<string, unknown>;
    for (const name of EXECUTE_METHODS) {
      const original = target[name] as (...args: unknown[]) => unknown;
      target[name] = (...args: unknown[]) => {
        queries += 1;
        return original.apply(stmt, args);
      };
    }
    const bind = target.bind as (...args: unknown[]) => D1PreparedStatement;
    target.bind = (...args: unknown[]) => track(bind.apply(stmt, args));
    return stmt;
  }

  const raw = env.DB;
  const d1 = new Proxy(raw, {
    get(target, prop) {
      if (prop === "prepare") {
        return (query: string) => track(target.prepare(query));
      }
      if (prop === "batch") {
        return (statements: D1PreparedStatement[]) => {
          queries += 1;
          return target.batch(statements);
        };
      }
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { db: drizzle(d1, { schema }), count: () => queries };
}
