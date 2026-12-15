-- Human Admin Users (RBAC: admin, inventory_manager, analyst)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'inventory_manager', 'analyst')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- AI Agents (RBAC: agent_readonly, agent_manager, agent_admin)
CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  api_key_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('agent_readonly', 'agent_manager', 'agent_admin')),
  allowed_scopes TEXT NOT NULL, -- JSON array of scopes
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Nike D2C Product & Inventory Catalog
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT 'Nike',
  category TEXT NOT NULL,
  sub_category TEXT NOT NULL DEFAULT 'General',
  price REAL NOT NULL CHECK (price >= 0),
  cost REAL NOT NULL DEFAULT 0 CHECK (cost >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  reorder_point INTEGER NOT NULL DEFAULT 15,
  warehouse TEXT NOT NULL DEFAULT 'US-WEST-01',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'low_stock', 'out_of_stock', 'discontinued')),
  size_range TEXT DEFAULT 'US 7-13',
  colorway TEXT DEFAULT 'Black/White',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sales & Order Transactions
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT UNIQUE NOT NULL,
  sku TEXT NOT NULL,
  product_name TEXT NOT NULL,
  category TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price REAL NOT NULL CHECK (unit_price >= 0),
  total_amount REAL NOT NULL CHECK (total_amount >= 0),
  channel TEXT NOT NULL DEFAULT 'D2C Web',
  region TEXT NOT NULL DEFAULT 'North America',
  sale_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (sku) REFERENCES products(sku) ON DELETE CASCADE
);

-- Audit Logs (Tracks both Human and AI Agent actions)
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('human', 'agent', 'system')),
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'denied', 'error')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_sales_sku ON sales(sku);
CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(sale_date);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
