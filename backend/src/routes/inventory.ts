import { Router, Request, Response } from 'express';
import { z } from 'zod';
import {
  queryAll,
  queryOne,
  execute,
  computeProductStatus,
  logAudit,
} from '../db/database.js';
import { authenticateHumanOrAgent, requireScope } from '../middleware/auth.js';

const router = Router();

const createProductSchema = z.object({
  sku: z.string().min(2).max(40),
  name: z.string().min(2).max(160),
  brand: z.string().default('Nike'),
  category: z.string().min(2),
  sub_category: z.string().default('General'),
  price: z.number().nonnegative(),
  cost: z.number().nonnegative().default(0),
  stock_quantity: z.number().int().nonnegative().default(0),
  reorder_point: z.number().int().nonnegative().default(15),
  warehouse: z.string().default('US-WEST-01'),
  size_range: z.string().default('Standard'),
  colorway: z.string().default('Black/White'),
});

const updateProductSchema = z.object({
  name: z.string().min(2).optional(),
  category: z.string().min(2).optional(),
  sub_category: z.string().optional(),
  price: z.number().nonnegative().optional(),
  cost: z.number().nonnegative().optional(),
  stock_quantity: z.number().int().nonnegative().optional(),
  reorder_point: z.number().int().nonnegative().optional(),
  warehouse: z.string().optional(),
  status: z.enum(['active', 'low_stock', 'out_of_stock', 'discontinued']).optional(),
  size_range: z.string().optional(),
  colorway: z.string().optional(),
});

// List Products
router.get('/products', authenticateHumanOrAgent, requireScope('catalog:read'), (req: Request, res: Response) => {
  const { category, status, warehouse, search } = req.query;
  let sql = 'SELECT * FROM products WHERE 1=1';
  const params: unknown[] = [];

  if (category && category !== 'all') {
    sql += ' AND LOWER(category) = LOWER(?)';
    params.push(String(category));
  }
  if (status && status !== 'all') {
    sql += ' AND status = ?';
    params.push(String(status));
  }
  if (warehouse && warehouse !== 'all') {
    sql += ' AND warehouse = ?';
    params.push(String(warehouse));
  }
  if (search) {
    sql += ' AND (LOWER(name) LIKE LOWER(?) OR LOWER(sku) LIKE LOWER(?) OR LOWER(sub_category) LIKE LOWER(?))';
    const q = `%${String(search)}%`;
    params.push(q, q, q);
  }

  sql += ' ORDER BY id DESC';
  const products = queryAll(sql, params);
  res.json({ count: products.length, products });
});

// Get Single Product by SKU
router.get('/products/:sku', authenticateHumanOrAgent, requireScope('catalog:read'), (req: Request, res: Response) => {
  const product = queryOne('SELECT * FROM products WHERE sku = ?', [req.params.sku]);
  if (!product) {
    res.status(404).json({ error: 'NotFound', message: `Product ${req.params.sku} not found.` });
    return;
  }
  res.json({ product });
});

// Create Product
router.post('/products', authenticateHumanOrAgent, requireScope('catalog:write'), (req: Request, res: Response) => {
  const parsed = createProductSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'ValidationError', details: parsed.error.flatten() });
    return;
  }

  const p = parsed.data;
  const existing = queryOne('SELECT sku FROM products WHERE sku = ?', [p.sku]);
  if (existing) {
    res.status(409).json({ error: 'Conflict', message: `SKU '${p.sku}' already exists.` });
    return;
  }

  const status = computeProductStatus(p.stock_quantity, p.reorder_point);
  execute(
    `INSERT INTO products (sku, name, brand, category, sub_category, price, cost, stock_quantity, reorder_point, warehouse, status, size_range, colorway)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      p.sku,
      p.name,
      p.brand,
      p.category,
      p.sub_category,
      p.price,
      p.cost,
      p.stock_quantity,
      p.reorder_point,
      p.warehouse,
      status,
      p.size_range,
      p.colorway,
    ]
  );

  const created = queryOne('SELECT * FROM products WHERE sku = ?', [p.sku]);
  logAudit({
    actorType: req.actor!.type,
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'CREATE_PRODUCT',
    resource: `products/${p.sku}`,
    details: `Created '${p.name}' ($${p.price}, stock=${p.stock_quantity})`,
  });

  res.status(201).json({ product: created });
});

// Update Product
router.patch('/products/:sku', authenticateHumanOrAgent, requireScope('catalog:write'), (req: Request, res: Response) => {
  const existing = queryOne<Record<string, unknown>>('SELECT * FROM products WHERE sku = ?', [req.params.sku]);
  if (!existing) {
    res.status(404).json({ error: 'NotFound', message: `Product ${req.params.sku} not found.` });
    return;
  }

  const parsed = updateProductSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'ValidationError', details: parsed.error.flatten() });
    return;
  }

  const data = parsed.data;
  const nextStock = data.stock_quantity ?? Number(existing.stock_quantity);
  const nextReorder = data.reorder_point ?? Number(existing.reorder_point);
  const nextStatus = data.status ?? computeProductStatus(nextStock, nextReorder, String(existing.status));

  execute(
    `UPDATE products SET
      name = ?, category = ?, sub_category = ?, price = ?, cost = ?,
      stock_quantity = ?, reorder_point = ?, warehouse = ?, status = ?,
      size_range = ?, colorway = ?, updated_at = datetime('now')
     WHERE sku = ?`,
    [
      data.name ?? existing.name,
      data.category ?? existing.category,
      data.sub_category ?? existing.sub_category,
      data.price ?? existing.price,
      data.cost ?? existing.cost,
      nextStock,
      nextReorder,
      data.warehouse ?? existing.warehouse,
      nextStatus,
      data.size_range ?? existing.size_range,
      data.colorway ?? existing.colorway,
      req.params.sku,
    ]
  );

  const updated = queryOne('SELECT * FROM products WHERE sku = ?', [req.params.sku]);
  logAudit({
    actorType: req.actor!.type,
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'UPDATE_PRODUCT',
    resource: `products/${req.params.sku}`,
    details: JSON.stringify(data),
  });

  res.json({ product: updated });
});

// Adjust Stock Quantity
router.post('/products/:sku/adjust-stock', authenticateHumanOrAgent, requireScope('inventory:write'), (req: Request, res: Response) => {
  const existing = queryOne<{ stock_quantity: number; reorder_point: number; status: string }>(
    'SELECT stock_quantity, reorder_point, status FROM products WHERE sku = ?',
    [req.params.sku]
  );
  if (!existing) {
    res.status(404).json({ error: 'NotFound', message: `Product ${req.params.sku} not found.` });
    return;
  }

  const { delta, quantity } = req.body as { delta?: number; quantity?: number };
  let newStock = existing.stock_quantity;
  if (typeof quantity === 'number' && quantity >= 0) {
    newStock = Math.floor(quantity);
  } else if (typeof delta === 'number') {
    newStock = Math.max(0, existing.stock_quantity + Math.floor(delta));
  } else {
    res.status(400).json({ error: 'ValidationError', message: 'Provide either numeric `delta` or non-negative `quantity`.' });
    return;
  }

  const newStatus = computeProductStatus(newStock, existing.reorder_point, existing.status);
  execute(
    "UPDATE products SET stock_quantity = ?, status = ?, updated_at = datetime('now') WHERE sku = ?",
    [newStock, newStatus, req.params.sku]
  );

  const updated = queryOne('SELECT * FROM products WHERE sku = ?', [req.params.sku]);
  logAudit({
    actorType: req.actor!.type,
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'ADJUST_STOCK',
    resource: `products/${req.params.sku}`,
    details: `Stock changed from ${existing.stock_quantity} to ${newStock}`,
  });

  res.json({ product: updated });
});

// Delete Product (Admin / Agent Admin ONLY)
router.delete('/products/:sku', authenticateHumanOrAgent, requireScope('catalog:delete'), (req: Request, res: Response) => {
  const existing = queryOne('SELECT sku, name FROM products WHERE sku = ?', [req.params.sku]);
  if (!existing) {
    res.status(404).json({ error: 'NotFound', message: `Product ${req.params.sku} not found.` });
    return;
  }

  execute('DELETE FROM products WHERE sku = ?', [req.params.sku]);
  logAudit({
    actorType: req.actor!.type,
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'DELETE_PRODUCT',
    resource: `products/${req.params.sku}`,
    details: `Deleted product ${req.params.sku}`,
  });

  res.json({ deleted: true, sku: req.params.sku });
});

// List Sales
router.get('/sales', authenticateHumanOrAgent, requireScope('sales:read'), (req: Request, res: Response) => {
  const { category, channel, region } = req.query;
  let sql = 'SELECT * FROM sales WHERE 1=1';
  const params: unknown[] = [];

  if (category && category !== 'all') {
    sql += ' AND LOWER(category) = LOWER(?)';
    params.push(String(category));
  }
  if (channel && channel !== 'all') {
    sql += ' AND channel = ?';
    params.push(String(channel));
  }
  if (region && region !== 'all') {
    sql += ' AND region = ?';
    params.push(String(region));
  }

  sql += ' ORDER BY sale_date DESC, id DESC';
  const sales = queryAll(sql, params);
  res.json({ count: sales.length, sales });
});

// Record Sale
router.post('/sales', authenticateHumanOrAgent, requireScope('sales:write'), (req: Request, res: Response) => {
  const { sku, quantity, channel = 'D2C Web', region = 'North America', sale_date } = req.body as {
    sku?: string;
    quantity?: number;
    channel?: string;
    region?: string;
    sale_date?: string;
  };

  if (!sku || !quantity || quantity <= 0) {
    res.status(400).json({ error: 'ValidationError', message: 'Valid sku and positive quantity required.' });
    return;
  }

  const product = queryOne<{
    sku: string;
    name: string;
    category: string;
    price: number;
    stock_quantity: number;
    reorder_point: number;
  }>('SELECT * FROM products WHERE sku = ?', [sku]);

  if (!product) {
    res.status(404).json({ error: 'NotFound', message: `Product ${sku} not found.` });
    return;
  }

  const orderId = `ORD-NKE-${Date.now().toString().slice(-6)}`;
  const totalAmount = Number((product.price * quantity).toFixed(2));
  const dateStr = sale_date || new Date().toISOString().slice(0, 10);

  execute(
    `INSERT INTO sales (order_id, sku, product_name, category, quantity, unit_price, total_amount, channel, region, sale_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [orderId, product.sku, product.name, product.category, quantity, product.price, totalAmount, channel, region, dateStr]
  );

  // Decrement stock
  const newStock = Math.max(0, product.stock_quantity - quantity);
  const newStatus = computeProductStatus(newStock, product.reorder_point);
  execute("UPDATE products SET stock_quantity = ?, status = ?, updated_at = datetime('now') WHERE sku = ?", [
    newStock,
    newStatus,
    product.sku,
  ]);

  logAudit({
    actorType: req.actor!.type,
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'RECORD_SALE',
    resource: `sales/${orderId}`,
    details: `Sold ${quantity}x ${product.sku} ($${totalAmount})`,
  });

  res.status(201).json({ order_id: orderId, total_amount: totalAmount, remaining_stock: newStock });
});

// Analytics Overview
router.get('/analytics/overview', authenticateHumanOrAgent, requireScope('inventory:read'), (_req: Request, res: Response) => {
  const kpiProducts = queryOne<{
    total_skus: number;
    total_units: number;
    inventory_retail_value: number;
    inventory_cost_value: number;
    low_stock_count: number;
    out_of_stock_count: number;
  }>(`
    SELECT
      COUNT(*) as total_skus,
      COALESCE(SUM(stock_quantity), 0) as total_units,
      ROUND(COALESCE(SUM(price * stock_quantity), 0), 2) as inventory_retail_value,
      ROUND(COALESCE(SUM(cost * stock_quantity), 0), 2) as inventory_cost_value,
      SUM(CASE WHEN status = 'low_stock' THEN 1 ELSE 0 END) as low_stock_count,
      SUM(CASE WHEN status = 'out_of_stock' THEN 1 ELSE 0 END) as out_of_stock_count
    FROM products
  `);

  const kpiSales = queryOne<{
    total_orders: number;
    total_units_sold: number;
    total_revenue: number;
  }>(`
    SELECT
      COUNT(*) as total_orders,
      COALESCE(SUM(quantity), 0) as total_units_sold,
      ROUND(COALESCE(SUM(total_amount), 0), 2) as total_revenue
    FROM sales
  `);

  const byCategory = queryAll(`
    SELECT
      p.category,
      COUNT(DISTINCT p.sku) as sku_count,
      COALESCE(SUM(p.stock_quantity), 0) as total_stock,
      ROUND(COALESCE(SUM(p.price * p.stock_quantity), 0), 2) as stock_value
    FROM products p
    GROUP BY p.category
    ORDER BY stock_value DESC
  `);

  const salesByCategory = queryAll(`
    SELECT
      category,
      COUNT(*) as orders,
      SUM(quantity) as units_sold,
      ROUND(SUM(total_amount), 2) as revenue
    FROM sales
    GROUP BY category
    ORDER BY revenue DESC
  `);

  const salesByChannel = queryAll(`
    SELECT
      channel,
      COUNT(*) as orders,
      ROUND(SUM(total_amount), 2) as revenue
    FROM sales
    GROUP BY channel
    ORDER BY revenue DESC
  `);

  const dailySales = queryAll(`
    SELECT
      sale_date as date,
      COUNT(*) as orders,
      SUM(quantity) as units,
      ROUND(SUM(total_amount), 2) as revenue
    FROM sales
    GROUP BY sale_date
    ORDER BY sale_date ASC
  `);

  const lowStockItems = queryAll(`
    SELECT sku, name, category, stock_quantity, reorder_point, warehouse, status
    FROM products
    WHERE status IN ('low_stock', 'out_of_stock')
    ORDER BY stock_quantity ASC
  `);

  res.json({
    kpis: { ...kpiProducts, ...kpiSales },
    byCategory,
    salesByCategory,
    salesByChannel,
    dailySales,
    lowStockItems,
  });
});

// Audit Logs
router.get('/audit-logs', authenticateHumanOrAgent, requireScope('audit:read'), (req: Request, res: Response) => {
  const limit = Math.min(200, parseInt(String(req.query.limit || '50'), 10));
  const logs = queryAll('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?', [limit]);
  res.json({ count: logs.length, logs });
});

export default router;
