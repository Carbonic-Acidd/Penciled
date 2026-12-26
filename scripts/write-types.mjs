import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const TYPES = {
  uuid: 'string', text: 'string', date: 'string', time: 'string', timestamptz: 'string', bool: 'boolean',
  int2: 'number', int4: 'number', int8: 'number', float8: 'number', jsonb: 'Json', _text: 'string[]', _int2: 'number[]',
};

function typeOf({ table_name, column_name, udt_name, is_nullable }) {
  const type = TYPES[udt_name];
  if (!type) throw new Error(`No TypeScript type for ${udt_name} (${table_name}.${column_name}). Add it to scripts/write-types.mjs.`);
  return is_nullable === 'YES' ? `${type} | null` : type;
}

export async function renderTypes(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  const { rows } = await client.query(`select table_name, column_name, udt_name, is_nullable, column_default
    from information_schema.columns where table_schema = 'public' and table_name <> 'schema_migrations' order by table_name, column_name`);
  await client.end();
  const tables = Map.groupBy(rows, (r) => r.table_name);
  const fields = (columns, optional) => columns.map((c) => `          ${c.column_name}${optional(c) ? '?' : ''}: ${typeOf(c)};`).join('\n');
  const body = [...tables].map(([name, columns]) => `      ${name}: {
        Row: {
${fields(columns, () => false)}
        };
        Insert: {
${fields(columns, (c) => c.is_nullable === 'YES' || c.column_default !== null)}
        };
        Update: {
${fields(columns, () => true)}
        };
      };`).join('\n');
  return `export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
${body}
    };
  };
};

export type TableName = keyof Database['public']['Tables'];
export type Tables<T extends TableName> = Database['public']['Tables'][T]['Row'];
export type TablesInsert<T extends TableName> = Database['public']['Tables'][T]['Insert'];
export type TablesUpdate<T extends TableName> = Database['public']['Tables'][T]['Update'];
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync('shared/database.types.ts', await renderTypes(process.env.MIGRATE_DATABASE_URL));
  console.log('Wrote shared/database.types.ts.');
}
