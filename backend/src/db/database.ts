import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let dbInstance: SqlJsDatabase | null = null;

export async function initDatabase(): Promise<SqlJsDatabase> {
  if (dbInstance) return dbInstance;

  const SQL = await initSqlJs();
  const dbDir = path.dirname(config.databasePath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  if (fs.existsSync(config.databasePath)) {
    const fileBuffer = fs.readFileSync(config.databasePath);
    dbInstance = new SQL.Database(fileBuffer);
  } else {
    dbInstance = new SQL.Database();
  }

  // Run schema migrations
  const schemaPath = path.resolve(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
  dbInstance.run(schemaSql);
  persistDatabase();

  return dbInstance;
}

export function getDb(): SqlJsDatabase {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

export function persistDatabase(): void {
  if (!dbInstance) return;
  const data = dbInstance.export();
  const buffer = Buffer.from(data);
  const dbDir = path.dirname(config.databasePath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  fs.writeFileSync(config.databasePath, buffer);
}

export function queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
  const db = getDb();
  const stmt = db.prepare(sql);
  stmt.bind(params as (string | number | null | Uint8Array)[]);
  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as T);
  }
  stmt.free();
  return rows;
}

export function queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | undefined {
  const rows = queryAll<T>(sql, params);
  return rows[0];
}

export function execute(sql: string, params: unknown[] = [], skipPersist = false): { changes: number } {
  const db = getDb();
  db.run(sql, params as (string | number | null | Uint8Array)[]);
  const changes = db.getRowsModified();
  if (!skipPersist) {
    persistDatabase();
  }
  return { changes };
}

export function computeProductStatus(stock: number, reorderPoint: number, currentStatus?: string): string {
  if (currentStatus === 'discontinued') return 'discontinued';
  if (stock <= 0) return 'out_of_stock';
  if (stock <= reorderPoint) return 'low_stock';
  return 'active';
}

export function logAudit(params: {
  actorType: 'human' | 'agent' | 'system';
  actorId: string;
  actorRole: string;
  action: string;
  resource: string;
  details?: string;
  status?: 'success' | 'denied' | 'error';
}): void {
  try {
    execute(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_role, action, resource, details, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        params.actorType,
        params.actorId,
        params.actorRole,
        params.action,
        params.resource,
        params.details || null,
        params.status || 'success',
      ]
    );
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}
