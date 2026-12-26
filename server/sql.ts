import { DbError, RELATIONS, type Filter, type Query } from '../shared/db.js';

type Relation = { on: string; many: boolean };
type Statement = { text: string; values: unknown[] };

const COMPARE = { eq: '=', gt: '>', gte: '>=', lt: '<', lte: '<=', like: 'like', ilike: 'ilike' } as const;

function ident(name: string): string {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(name)) throw new DbError(`Not a name: ${name}`, '42601');
  return `"${name}"`;
}

function splitColumns(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (depth < 0) break;
    if (i === text.length || (c === ',' && depth === 0)) {
      parts.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  if (depth !== 0) throw new DbError('Unbalanced columns', '42601');
  return parts;
}

function relationOf(table: string, name: string): Relation {
  const known: Record<string, Record<string, Relation>> = RELATIONS;
  const relation = Object.hasOwn(known, table) && Object.hasOwn(known[table], name) ? known[table][name] : undefined;
  if (!relation) throw new DbError(`${table} has no ${name}`, '42703');
  return relation;
}

function columnList(table: string, text: string, above: string[] = [], canNest = true): string {
  const alias = above.length ? `t_${above.length}` : 't';
  const parts = splitColumns(text);
  if (new Set(parts.map((p) => p.split('(')[0].trim())).size < parts.length) throw new DbError('The same column twice', '42601');
  return parts.map((part) => {
    if (part === '*') return `${alias}.*`;
    const embed = /^([a-z_]+)\s*\((.*)\)$/s.exec(part);
    if (!embed) return `${alias}.${ident(part)}`;
    const [, name, columns] = embed;
    const { on, many } = relationOf(table, name);
    if (!canNest || above.includes(name)) throw new DbError(`${name} can’t go inside ${table} here`, '42601');
    const inner = `t_${above.length + 1}`;
    const from = `from public.${ident(name)} ${inner} where`;
    const list = columnList(name, columns, [...above, table], many);
    return many
      ? `(select coalesce(json_agg(e), '[]'::json) from (select ${list} ${from} ${inner}.${ident(on)} = ${alias}."id" order by ${inner}."created_at", ${inner}."id") e) as ${ident(name)}`
      : `(select row_to_json(e) from (select ${list} ${from} ${inner}."id" = ${alias}.${ident(on)}) e) as ${ident(name)}`;
  }).join(', ');
}

function conditions(query: Query, bind: (value: unknown) => string): string {
  const one = (f: Filter): string => {
    const column = `t.${ident(f.column)}`;
    switch (f.op) {
      case 'in': return `${column} = any(${bind(f.value)})`;
      case 'not_in': return `${column} <> all(${bind(f.value)})`;
      case 'is_null': return `${column} is null`;
      case 'is_not_null': return `${column} is not null`;
      default: return `${column} ${COMPARE[f.op]} ${bind(f.value)}`;
    }
  };
  const all = [
    ...query.filters.map(one),
    ...query.anyOf.map((groups) => `(${groups.map((group) => `(${group.map(one).join(' and ')})`).join(' or ')})`),
  ];
  return all.length ? ` where ${all.join(' and ')}` : '';
}

const definedColumns = (rows: Record<string, unknown>[]) => [...new Set(rows.flatMap((r) => Object.keys(r).filter((k) => r[k] !== undefined)))].map(ident);

function writeStatement(query: Exclude<Query, { op: 'select' }>, table: string, bind: (value: unknown) => string): string {
  if (query.op === 'insert') {
    const columns = definedColumns(query.rows);
    const list = columns.join(', ');
    const from = `insert into ${table} as t (${list}) select ${list} from json_populate_recordset(null::${table}, ${bind(JSON.stringify(query.rows))})`;
    if (!query.conflict) return from;
    const key = (query.conflict.columns ?? ['id']).map(ident);
    if (query.conflict.ignore) return `${from} on conflict (${key.join(', ')}) do nothing`;
    const set = columns.filter((c) => !key.includes(c)).map((c) => `${c} = excluded.${c}`);
    return `${from} on conflict (${key.join(', ')}) do ${set.length ? `update set ${set.join(', ')}` : 'nothing'}`;
  }
  if (!query.filters.length) throw new DbError(`${query.op} needs a filter`, '21000');
  if (query.op === 'delete') return `delete from ${table} t${conditions(query, bind)}`;
  const columns = definedColumns([query.values]);
  if (!columns.length) throw new DbError('Nothing to update', '42601');
  return `update ${table} t set ${columns.map((c) => `${c} = v.${c}`).join(', ')} from json_populate_record(null::${table}, ${bind(JSON.stringify(query.values))}) v${conditions(query, bind)}`;
}

export function compile(query: Query): Statement | null {
  const values: unknown[] = [];
  const bind = (value: unknown) => `$${values.push(value)}`;
  const table = `public.${ident(query.table)}`;
  if (query.op === 'select') {
    if (query.countOnly) return { text: `select count(*)::int as count from ${table} t${conditions(query, bind)}`, values };
    const order = query.order.map((o) => `t.${ident(o.column)}${o.descending ? ' desc' : ''}`).join(', ');
    const rows = `select ${columnList(query.table, query.returning ?? '*')} from ${table} t${conditions(query, bind)}`
      + (order && ` order by ${order}`) + (query.limit === null ? '' : ` limit ${bind(query.limit)}`);
    return { text: `select coalesce(json_agg(r), '[]'::json) as rows from (${rows}) r`, values };
  }
  if (query.op === 'insert' && !query.rows.length) return null;
  const write = writeStatement(query, table, bind);
  if (query.returning === null) return { text: write, values };
  const columns = columnList(query.table, query.returning);
  return { text: `with t as (${write} returning t.*) select coalesce(json_agg(r), '[]'::json) as rows from (select ${columns} from t) r`, values };
}
