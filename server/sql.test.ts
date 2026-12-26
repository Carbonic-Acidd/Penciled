import { describe, expect, it } from 'vitest';
import { createDb, where, type Query } from '../shared/db.js';
import { compile } from './sql.js';

const queries: Query[] = [];
const db = createDb(async (query) => (queries.push(query), { rows: [], count: null }));
async function sqlOf(request: PromiseLike<unknown>) {
  await request;
  return compile(queries.pop()!);
}

describe('compile', () => {
  it('sends every value as a parameter, never in the text', async () => {
    const evil = "x'; drop table events; --";
    const { text, values } = (await sqlOf(db.from('events').select('id').eq('title', evil).in('id', [evil]).anyOf(where.eq('repeat', evil), [where.gte('starts_at', evil), where.lt('starts_at', evil)])))!;
    expect(text).not.toContain('drop');
    expect(text).toContain('t."title" = $1 and t."id" = any($2) and ((t."repeat" = $3) or (t."starts_at" >= $4 and t."starts_at" < $5))');
    expect(values).toEqual([evil, [evil], evil, evil, evil]);
  });

  it('refuses a name that is not a plain column', () => {
    const query: Query = { op: 'select', table: 'events', filters: [], anyOf: [], returning: 'id', order: [], limit: null, countOnly: false };
    for (const returning of ['id" from app.users --', 'id::text', 'ID', '', 'a(b', 'a)b(']) expect(() => compile({ ...query, returning }), returning).toThrow();
    expect(() => compile({ ...query, table: 'app.users' })).toThrow();
    expect(() => compile({ ...query, returning: 'constructor(id)' })).toThrow('has no constructor');
  });

  it('refuses a select that multiplies its own rows', () => {
    const query: Query = { op: 'select', table: 'coursework', filters: [], anyOf: [], returning: 'id', order: [], limit: null, countOnly: false };
    for (const returning of ['classes(coursework(*))', 'classes(class_patterns(*))']) expect(() => compile({ ...query, returning }), returning).toThrow('can’t go inside');
    expect(() => compile({ ...query, table: 'semesters', returning: 'classes(coursework(classes(id)))' })).toThrow('can’t go inside');
    expect(compile({ ...query, table: 'semesters', returning: '*, classes(*, class_patterns(*), coursework(id))' })).not.toBeNull();
    for (const returning of ['details, details', 'classes(id), classes (name)', 'classes(name, name)']) expect(() => compile({ ...query, returning }), returning).toThrow('twice');
    expect(compile({ ...query, returning: '*, classes(name, color)' })).not.toBeNull();
  });

  it('refuses to change or delete every row', async () => {
    await expect(sqlOf(db.from('events').delete())).rejects.toThrow('needs a filter');
    await expect(sqlOf(db.from('events').update({ title: 'x' }))).rejects.toThrow('needs a filter');
  });

  it('writes nothing for an empty insert', async () => {
    expect(await sqlOf(db.from('events').insert([]))).toBeNull();
  });
});
