import { Router, Request, Response } from 'express';
import { queryAll, queryOne, execute, computeProductStatus, logAudit } from '../db/database.js';
import { authenticateAgentOnly, requireScope } from '../middleware/auth.js';

const router = Router();

// Public Agentic Site Discovery Manifest
router.get('/agent/manifest', (_req: Request, res: Response) => {
  res.json({
    schema_version: '1.0.0',
    platform: 'Nike D2C Agentic Inventory & Admin Portal',
    description: 'Machine-readable JSON interface for AI Agents with strict JWT + RBAC enforcement.',
    authentication: {
      type: 'Bearer JWT',
      login_endpoint: '/api/agent/auth/login',
      method: 'POST',
      body_schema: { agent_id: 'string', api_key: 'string' },
      verify_endpoint: '/api/agent/auth/verify',
    },
    rbac_roles: {
      agent_readonly: ['catalog:read', 'inventory:read', 'sales:read', 'excel:download'],
      agent_manager: ['catalog:read', 'catalog:write', 'inventory:read', 'inventory:write', 'sales:read', 'prompt:execute'],
      agent_admin: ['*'],
    },
    endpoints: [
      { method: 'GET', path: '/api/agent/catalog', scope: 'catalog:read', description: 'Structured Nike D2C product catalog' },
      { method: 'GET', path: '/api/agent/inventory', scope: 'inventory:read', description: 'Live stock levels, reorder alerts, warehouse distribution' },
      { method: 'GET', path: '/api/agent/sales', scope: 'sales:read', description: 'D2C sales metrics and order transactions' },
      { method: 'POST', path: '/api/agent/products', scope: 'catalog:write', description: 'Create a new product in catalog' },
      { method: 'POST', path: '/api/agent/inventory/adjust', scope: 'inventory:write', description: 'Adjust stock quantity by SKU' },
      { method: 'DELETE', path: '/api/agent/products/:sku', scope: 'catalog:delete', description: 'Delete a product (agent_admin only)' },
    ],
  });
});

// Agentic JSON Catalog
router.get('/agent/catalog', authenticateAgentOnly, requireScope('catalog:read'), (req: Request, res: Response) => {
  const { category, status } = req.query;
  let sql = 'SELECT sku, name, brand, category, sub_category, price, status, size_range, colorway, updated_at FROM products WHERE 1=1';
  const params: unknown[] = [];

  if (category) {
    sql += ' AND LOWER(category) = LOWER(?)';
    params.push(String(category));
  }
  if (status) {
    sql += ' AND status = ?';
    params.push(String(status));
  }
  sql += ' ORDER BY id ASC';

  const items = queryAll(sql, params);
  logAudit({
    actorType: 'agent',
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'AGENT_READ_CATALOG',
    resource: '/api/agent/catalog',
    details: `Returned ${items.length} catalog items`,
  });

  res.json({
    _meta: {
      brand: 'Nike D2C',
      served_to_agent: req.actor!.id,
      agent_role: req.actor!.role,
      generated_at: new Date().toISOString(),
      total_items: items.length,
    },
    items,
  });
});

// Agentic JSON Inventory
router.get('/agent/inventory', authenticateAgentOnly, requireScope('inventory:read'), (req: Request, res: Response) => {
  const warehouse = req.query.warehouse ? String(req.query.warehouse) : null;
  let sql = 'SELECT sku, name, category, stock_quantity, reorder_point, warehouse, status, price, cost, updated_at FROM products';
  const params: unknown[] = [];

  if (warehouse) {
    sql += ' WHERE warehouse = ?';
    params.push(warehouse);
  }
  sql += ' ORDER BY stock_quantity ASC';

  const items = queryAll<Record<string, unknown>>(sql, params);
  const alerts = items.filter((i) => i.status === 'low_stock' || i.status === 'out_of_stock');

  logAudit({
    actorType: 'agent',
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'AGENT_READ_INVENTORY',
    resource: '/api/agent/inventory',
    details: `Returned ${items.length} inventory records (${alerts.length} alerts)`,
  });

  res.json({
    _meta: {
      served_to_agent: req.actor!.id,
      agent_role: req.actor!.role,
      generated_at: new Date().toISOString(),
      total_skus: items.length,
      alert_count: alerts.length,
    },
    low_stock_alerts: alerts,
    inventory: items,
  });
});

// Agentic JSON Sales
router.get('/agent/sales', authenticateAgentOnly, requireScope('sales:read'), (req: Request, res: Response) => {
  const summary = queryOne(`
    SELECT COUNT(*) as total_orders, COALESCE(SUM(quantity), 0) as total_units_sold,
    ROUND(COALESCE(SUM(total_amount), 0), 2) as total_revenue
    FROM sales
  `);
  const byChannel = queryAll('SELECT channel, COUNT(*) as orders, ROUND(SUM(total_amount), 2) as revenue FROM sales GROUP BY channel');
  const recentOrders = queryAll('SELECT order_id, sku, product_name, category, quantity, total_amount, channel, region, sale_date FROM sales ORDER BY sale_date DESC LIMIT 25');

  logAudit({
    actorType: 'agent',
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'AGENT_READ_SALES',
    resource: '/api/agent/sales',
  });

  res.json({
    _meta: {
      served_to_agent: req.actor!.id,
      agent_role: req.actor!.role,
      generated_at: new Date().toISOString(),
    },
    summary,
    by_channel: byChannel,
    recent_orders: recentOrders,
  });
});

// Agentic Inventory Adjustment (RBAC: inventory:write)
router.post('/agent/inventory/adjust', authenticateAgentOnly, requireScope('inventory:write'), (req: Request, res: Response) => {
  const { sku, delta, quantity } = req.body as { sku?: string; delta?: number; quantity?: number };
  if (!sku) {
    res.status(400).json({ error: 'ValidationError', message: 'Field `sku` is required.' });
    return;
  }

  const existing = queryOne<{ stock_quantity: number; reorder_point: number; status: string }>(
    'SELECT stock_quantity, reorder_point, status FROM products WHERE sku = ?',
    [sku]
  );
  if (!existing) {
    res.status(404).json({ error: 'NotFound', message: `SKU '${sku}' not found.` });
    return;
  }

  let newStock = existing.stock_quantity;
  if (typeof quantity === 'number' && quantity >= 0) {
    newStock = Math.floor(quantity);
  } else if (typeof delta === 'number') {
    newStock = Math.max(0, existing.stock_quantity + Math.floor(delta));
  } else {
    res.status(400).json({ error: 'ValidationError', message: 'Provide numeric `delta` or `quantity`.' });
    return;
  }

  const newStatus = computeProductStatus(newStock, existing.reorder_point, existing.status);
  execute("UPDATE products SET stock_quantity = ?, status = ?, updated_at = datetime('now') WHERE sku = ?", [
    newStock,
    newStatus,
    sku,
  ]);

  const updated = queryOne('SELECT * FROM products WHERE sku = ?', [sku]);
  logAudit({
    actorType: 'agent',
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'AGENT_ADJUST_INVENTORY',
    resource: `products/${sku}`,
    details: `Stock ${existing.stock_quantity} -> ${newStock}`,
  });

  res.json({
    _meta: { executed_by_agent: req.actor!.id, role: req.actor!.role },
    updated_product: updated,
  });
});

// Agentic Create Product (RBAC: catalog:write)
router.post('/agent/products', authenticateAgentOnly, requireScope('catalog:write'), (req: Request, res: Response) => {
  const { sku, name, category = 'Footwear', price, stock_quantity = 0, warehouse = 'US-WEST-01' } = req.body as {
    sku?: string;
    name?: string;
    category?: string;
    price?: number;
    stock_quantity?: number;
    warehouse?: string;
  };

  if (!sku || !name || typeof price !== 'number') {
    res.status(400).json({ error: 'ValidationError', message: 'Fields `sku`, `name`, and numeric `price` are required.' });
    return;
  }

  const existing = queryOne('SELECT sku FROM products WHERE sku = ?', [sku]);
  if (existing) {
    res.status(409).json({ error: 'Conflict', message: `SKU '${sku}' already exists.` });
    return;
  }

  const status = computeProductStatus(stock_quantity, 15);
  execute(
    `INSERT INTO products (sku, name, brand, category, sub_category, price, cost, stock_quantity, reorder_point, warehouse, status)
     VALUES (?, ?, 'Nike', ?, 'General', ?, ?, ?, 15, ?, ?)`,
    [sku, name, category, price, Number((price * 0.38).toFixed(2)), stock_quantity, warehouse, status]
  );

  const created = queryOne('SELECT * FROM products WHERE sku = ?', [sku]);
  logAudit({
    actorType: 'agent',
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'AGENT_CREATE_PRODUCT',
    resource: `products/${sku}`,
    details: `Created ${name}`,
  });

  res.status(201).json({
    _meta: { executed_by_agent: req.actor!.id, role: req.actor!.role },
    product: created,
  });
});

// Agentic Delete Product (RBAC: catalog:delete -> agent_admin only)
router.delete('/agent/products/:sku', authenticateAgentOnly, requireScope('catalog:delete'), (req: Request, res: Response) => {
  const existing = queryOne('SELECT sku FROM products WHERE sku = ?', [req.params.sku]);
  if (!existing) {
    res.status(404).json({ error: 'NotFound', message: `SKU '${req.params.sku}' not found.` });
    return;
  }

  execute('DELETE FROM products WHERE sku = ?', [req.params.sku]);
  logAudit({
    actorType: 'agent',
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'AGENT_DELETE_PRODUCT',
    resource: `products/${req.params.sku}`,
  });

  res.json({ deleted: true, sku: req.params.sku, executed_by_agent: req.actor!.id });
});

export default router;
