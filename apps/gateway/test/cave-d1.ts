import type { DatabaseSync, SQLInputValue } from "node:sqlite";

// Exercise the actual D1 statements locally, including atomic batch rollback.
export function caveD1(db: DatabaseSync): D1Database {
  function prepare(sql: string) {
    return {
      bind(...params: SQLInputValue[]) {
        return {
          first: async () => db.prepare(sql).get(...params) ?? null,
          all: async () => ({ success: true, results: db.prepare(sql).all(...params), meta: { changes: 0 } }),
          run() {
            const statement = db.prepare(sql);
            if (statement.columns().length > 0) {
              return { success: true, results: statement.all(...params), meta: { changes: 0 } };
            }
            const { changes } = statement.run(...params);
            return { success: true, results: [], meta: { changes: Number(changes) } };
          },
        };
      },
    };
  }
  return {
    prepare,
    async batch(statements: ReturnType<ReturnType<typeof prepare>["bind"]>[]) {
      db.exec("BEGIN");
      try {
        const results = statements.map(statement => statement.run());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}
