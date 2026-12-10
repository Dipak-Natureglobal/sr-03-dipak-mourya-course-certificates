import type pg from "pg";

/** Anything that can run a query: a pool or a checked-out client inside a transaction. */
export type Queryable = Pick<pg.Pool, "query">;
