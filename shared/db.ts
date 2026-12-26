import { z } from 'zod';
import type { Database, TableName, Tables, TablesInsert, TablesUpdate } from './database.types.js';

export const RELATIONS = {
  semesters: { classes: { on: 'semester_id', many: true } },
  classes: { class_patterns: { on: 'class_id', many: true }, coursework: { on: 'class_id', many: true } },
  coursework: { classes: { on: 'class_id', many: false } },
  review_items: { classes: { on: 'class_id', many: false } },
} as const;

export const NO_ROW = 'no_row';
export const DUPLICATE = '23505';

const name = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);
const scalar = z.union([z.string(), z.number(), z.boolean()]);
const filterSchema = z.discriminatedUnion('op', [
  z.object({ column: name, op: z.enum(['eq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike']), value: scalar }),
  z.object({ column: name, op: z.literal('in'), value: z.array(scalar).max(2000) }),
  z.object({ column: name, op: z.literal('not_in'), value: z.array(scalar).max(2000) }),
  z.object({ column: name, op: z.enum(['is_null', 'is_not_null']) }),
]);
const row = z.record(name, z.json());
const target = {
  table: name,
  filters: z.array(filterSchema).max(20),
  anyOf: z.array(z.array(z.array(filterSchema).min(1).max(5)).min(1).max(10)).max(3),
  returning: z.string().max(1000).nullable(),
};

export const querySchema = z.discriminatedUnion('op', [
  z.object({
    ...target,
    op: z.literal('select'),
    order: z.array(z.object({ column: name, descending: z.boolean() })).max(5),
    limit: z.number().int().min(0).nullable(),
    countOnly: z.boolean(),
  }),
  z.object({
    ...target,
    op: z.literal('insert'),
    rows: z.array(row).max(2000),
    conflict: z.object({ columns: z.array(name).min(1).max(5).nullable(), ignore: z.boolean() }).nullable(),
  }),
  z.object({ ...target, op: z.literal('update'), values: row }),
  z.object({ ...target, op: z.literal('delete') }),
]);
export type Query = z.infer<typeof querySchema>;
export type Filter = z.infer<typeof filterSchema>;

export class DbError extends Error {
  constructor(message: string, public code = '') {
    super(message);
  }
}

export type Answer = { rows: unknown[]; count: number | null };
export type RunQuery = (query: Query) => Promise<Answer>;
type Success<T> = { data: T; error: null; count: number | null };
type Failure = { data: null; error: DbError; count: null };
export type Result<T> = Success<T> | Failure;

type Trim<S extends string> = S extends ` ${infer R}` ? Trim<R> : S extends `${infer L} ` ? Trim<L> : S;
type Opened<S extends string, Depth extends 1[]> = S extends `${string}(${infer R}` ? Opened<R, [...Depth, 1]> : Depth;
type Inside<S extends string, Text extends string = '', Depth extends 1[] = []> = S extends `${infer A})${infer B}`
  ? Opened<A, Depth> extends [1, ...infer Outer extends 1[]]
    ? Inside<B, `${Text}${A})`, Outer>
    : [text: `${Text}${A}`, rest: B]
  : never;
type Related<T, K, C extends string> = T extends keyof typeof RELATIONS
  ? K extends keyof (typeof RELATIONS)[T] & TableName
    ? (typeof RELATIONS)[T][K] extends { many: true } ? Selected<K, C>[] : Selected<K, C> | null
    : never
  : never;
type Column<T extends TableName, C extends string> = C extends '*' ? Tables<T> : C extends keyof Tables<T> ? Pick<Tables<T>, C> : C extends '' ? unknown : { [K in C]: never };
type Pieces<T extends TableName, S extends string> = S extends `${infer Head},${infer Rest}`
  ? Head extends `${infer K}(${string}`
    ? S extends `${string}(${infer After}`
      ? Inside<After> extends [infer C extends string, infer Tail extends string]
        ? { [P in Trim<K>]: Related<T, P, C> } & Pieces<T, Trim<Tail> extends `,${infer Next}` ? Next : ''>
        : never
      : never
    : Column<T, Trim<Head>> & Pieces<T, Rest>
  : S extends `${infer K}(${infer After}`
    ? Inside<After> extends [infer C extends string, string] ? { [P in Trim<K>]: Related<T, P, C> } : never
    : Column<T, Trim<S>>;
export type Selected<T extends TableName, S extends string> = Pieces<T, S> extends infer R ? { [K in keyof R]: R[K] } : never;

type Value<T extends TableName, C extends keyof Tables<T>> = NonNullable<Tables<T>[C]> & (string | number | boolean);
type ColumnOf<T extends TableName> = keyof Tables<T> & string;

export const where = {
  eq: (column: string, value: string | number | boolean): Filter => ({ column, op: 'eq', value }),
  gte: (column: string, value: string | number): Filter => ({ column, op: 'gte', value }),
  lt: (column: string, value: string | number): Filter => ({ column, op: 'lt', value }),
  like: (column: string, value: string): Filter => ({ column, op: 'like', value }),
  in: (column: string, value: string[]): Filter => ({ column, op: 'in', value }),
};

class Request<T extends TableName, D, Failed = Failure> implements PromiseLike<Success<D> | Failed> {
  constructor(
    private readonly run: RunQuery,
    private readonly query: Query,
    private readonly shape: 'rows' | 'one' | 'maybe' = 'rows',
    private readonly throws = false,
  ) {}

  private filter(filter: Filter) {
    return new Request<T, D, Failed>(this.run, { ...this.query, filters: [...this.query.filters, filter] }, this.shape, this.throws);
  }

  eq<C extends ColumnOf<T>>(column: C, value: Value<T, C>) { return this.filter({ column, op: 'eq', value }); }
  gt<C extends ColumnOf<T>>(column: C, value: Value<T, C>) { return this.filter({ column, op: 'gt', value }); }
  gte<C extends ColumnOf<T>>(column: C, value: Value<T, C>) { return this.filter({ column, op: 'gte', value }); }
  lt<C extends ColumnOf<T>>(column: C, value: Value<T, C>) { return this.filter({ column, op: 'lt', value }); }
  lte<C extends ColumnOf<T>>(column: C, value: Value<T, C>) { return this.filter({ column, op: 'lte', value }); }
  like(column: ColumnOf<T>, value: string) { return this.filter({ column, op: 'like', value }); }
  ilike(column: ColumnOf<T>, value: string) { return this.filter({ column, op: 'ilike', value }); }
  in<C extends ColumnOf<T>>(column: C, value: readonly Value<T, C>[]) { return this.filter({ column, op: 'in', value: [...value] }); }
  notIn<C extends ColumnOf<T>>(column: C, value: readonly Value<T, C>[]) { return this.filter({ column, op: 'not_in', value: [...value] }); }
  isNull(column: ColumnOf<T>) { return this.filter({ column, op: 'is_null' }); }
  isNotNull(column: ColumnOf<T>) { return this.filter({ column, op: 'is_not_null' }); }

  anyOf(...groups: (Filter | Filter[])[]) {
    const group = groups.map((g) => (Array.isArray(g) ? g : [g]));
    return new Request<T, D, Failed>(this.run, { ...this.query, anyOf: [...this.query.anyOf, group] }, this.shape, this.throws);
  }

  select<const S extends string = '*'>(columns: S = '*' as S) {
    return new Request<T, Selected<T, S>[], Failed>(this.run, { ...this.query, returning: columns }, 'rows', this.throws);
  }

  order(column: ColumnOf<T>, { ascending = true }: { ascending?: boolean } = {}) {
    if (this.query.op !== 'select') throw new Error('Only a select can be ordered');
    return new Request<T, D, Failed>(this.run, { ...this.query, order: [...this.query.order, { column, descending: !ascending }] }, this.shape, this.throws);
  }

  limit(limit: number) {
    if (this.query.op !== 'select') throw new Error('Only a select can be limited');
    return new Request<T, D, Failed>(this.run, { ...this.query, limit }, this.shape, this.throws);
  }

  single() { return new Request<T, D extends (infer R)[] ? R : never, Failed>(this.run, this.query, 'one', this.throws); }
  maybeSingle() { return new Request<T, D extends (infer R)[] ? R | null : never, Failed>(this.run, this.query, 'maybe', this.throws); }
  throwOnError() { return new Request<T, D, never>(this.run, this.query, this.shape, true); }

  private async send(): Promise<Success<D> | Failed> {
    try {
      const { rows, count } = await this.run(this.query);
      if (this.shape !== 'rows' && (rows.length > 1 || (this.shape === 'one' && !rows.length))) {
        throw new DbError(rows.length ? 'More than one row found' : 'Not found', NO_ROW);
      }
      const data = this.shape !== 'rows' ? (rows[0] ?? null) : this.query.returning === null ? null : rows;
      return { data: data as D, error: null, count };
    } catch (e) {
      const error = e instanceof DbError ? e : new DbError(e instanceof Error ? e.message : String(e));
      if (this.throws) throw error;
      return { data: null, error, count: null } as Failed;
    }
  }

  then<A = Success<D> | Failed, B = never>(done?: ((result: Success<D> | Failed) => A | PromiseLike<A>) | null, failed?: ((reason: unknown) => B | PromiseLike<B>) | null) {
    return this.send().then(done, failed);
  }
}

const everything = { filters: [], anyOf: [], returning: null };

class Table<T extends TableName> {
  constructor(private readonly run: RunQuery, private readonly table: T) {}

  select<const S extends string = '*'>(columns: S = '*' as S) {
    return new Request<T, Selected<T, S>[]>(this.run, { ...everything, table: this.table, op: 'select', returning: columns, order: [], limit: null, countOnly: false });
  }

  count() {
    return new Request<T, null>(this.run, { ...everything, table: this.table, op: 'select', order: [], limit: null, countOnly: true });
  }

  insert(rows: TablesInsert<T> | TablesInsert<T>[]) {
    return this.write(rows, null);
  }

  upsert(rows: TablesInsert<T> | TablesInsert<T>[], { onConflict, ignoreDuplicates = false }: { onConflict?: ColumnOf<T>[]; ignoreDuplicates?: boolean } = {}) {
    return this.write(rows, { columns: onConflict ?? null, ignore: ignoreDuplicates });
  }

  private write(rows: TablesInsert<T> | TablesInsert<T>[], conflict: Extract<Query, { op: 'insert' }>['conflict']) {
    const list = (Array.isArray(rows) ? rows : [rows]) as Extract<Query, { op: 'insert' }>['rows'];
    return new Request<T, null>(this.run, { ...everything, table: this.table, op: 'insert', rows: list, conflict });
  }

  update(values: TablesUpdate<T>) {
    return new Request<T, null>(this.run, { ...everything, table: this.table, op: 'update', values: values as Extract<Query, { op: 'update' }>['values'] });
  }

  delete() {
    return new Request<T, null>(this.run, { ...everything, table: this.table, op: 'delete' });
  }
}

export type Db = { from<T extends keyof Database['public']['Tables']>(table: T): Table<T> };
export const createDb = (run: RunQuery): Db => ({ from: (table) => new Table(run, table) });
