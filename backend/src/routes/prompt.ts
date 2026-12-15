import { Router, Request, Response } from 'express';
import { queryAll, queryOne, execute, computeProductStatus, logAudit } from '../db/database.js';
import { authenticateHumanOrAgent, hasScope } from '../middleware/auth.js';

const router = Router();

interface PromptChart {
  id: string;
  title: string;
  chartType: 'bar' | 'pie' | 'line';
  xKey: string;
  yKey: string;
  data: Record<string, unknown>[];
}

function forbiddenResponse(res: Response, req: Request, scope: string) {
  logAudit({
    actorType: req.actor!.type,
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: `PROMPT_DENIED_${scope.toUpperCase()}`,
    resource: '/api/prompt/execute',
    details: `Prompt blocked: role '${req.actor!.role}' lacks '${scope}'`,
    status: 'denied',
  });
  return res.status(403).json({
    error: 'Forbidden',
    message: `RBAC Denied: Your role '${req.actor!.role}' cannot execute this action (requires '${scope}').`,
    required_scope: scope,
  });
}

router.post('/prompt/execute', authenticateHumanOrAgent, (req: Request, res: Response) => {
  const rawPrompt = String((req.body as { prompt?: string }).prompt || '').trim();
  if (!rawPrompt) {
    res.status(400).json({ error: 'ValidationError', message: 'Prompt text is required.' });
    return;
  }

  const lower = rawPrompt.toLowerCase();
  const actor = req.actor!;

  // 1. PROMPT DOWNLOADS / EXPORTS
  if (/(export|download).*(inventory|products|catalog|sales)/i.test(lower)) {
    if (!hasScope(actor, 'excel:download')) return forbiddenResponse(res, req, 'excel:download');
    const target = lower.includes('sales') ? 'sales' : 'inventory';
    const format = lower.includes('csv') ? 'csv' : 'xlsx';
    const url = `/api/excel/export/${target}?format=${format}`;

    logAudit({
      actorType: actor.type,
      actorId: actor.id,
      actorRole: actor.role,
      action: 'PROMPT_EXPORT',
      resource: url,
      details: rawPrompt,
    });

    res.json({
      intent: 'export',
      message: `Prepared ${target} export in ${format.toUpperCase()} format.`,
      download: { url, filename: `nike_${target}_export.${format}`, format, target },
    });
    return;
  }

  // 2. PROMPT UPLOAD TRIGGER
  if (/(upload|import).*(excel|csv|spreadsheet|inventory|sales)/i.test(lower)) {
    if (!hasScope(actor, 'excel:upload')) return forbiddenResponse(res, req, 'excel:upload');
    const target = lower.includes('sales') ? 'sales' : 'inventory';
    res.json({
      intent: 'upload_trigger',
      target,
      message: `Ready to upload ${target} spreadsheet. Opening Excel/CSV upload panel for ${target}.`,
    });
    return;
  }

  // 3. PROMPT DASHBOARDS
  if (/(dashboard|chart|graph|analytics|report|visuali[sz]e|overview|trend|breakdown)/i.test(lower)) {
    if (!hasScope(actor, 'inventory:read')) return forbiddenResponse(res, req, 'inventory:read');

    const kpisProd = queryOne<Record<string, number>>(`
      SELECT COUNT(*) as total_skus, COALESCE(SUM(stock_quantity),0) as total_units,
      ROUND(COALESCE(SUM(price * stock_quantity),0),2) as inventory_value,
      SUM(CASE WHEN status IN ('low_stock','out_of_stock') THEN 1 ELSE 0 END) as alert_count
      FROM products
    `);
    const kpisSales = queryOne<Record<string, number>>(`
      SELECT COUNT(*) as total_orders, COALESCE(SUM(quantity),0) as units_sold,
      ROUND(COALESCE(SUM(total_amount),0),2) as total_revenue
      FROM sales
    `);

    const charts: PromptChart[] = [];

    if (lower.includes('sales') || lower.includes('revenue') || lower.includes('channel') || lower.includes('overview') || lower.includes('trend')) {
      const salesByCat = queryAll('SELECT category, ROUND(SUM(total_amount),2) as revenue, SUM(quantity) as units FROM sales GROUP BY category ORDER BY revenue DESC');
      charts.push({
        id: 'sales-by-category',
        title: 'Revenue by Product Category ($)',
        chartType: 'bar',
        xKey: 'category',
        yKey: 'revenue',
        data: salesByCat,
      });

      const salesByChannel = queryAll('SELECT channel, ROUND(SUM(total_amount),2) as revenue FROM sales GROUP BY channel ORDER BY revenue DESC');
      charts.push({
        id: 'sales-by-channel',
        title: 'Revenue Share by Sales Channel',
        chartType: 'pie',
        xKey: 'channel',
        yKey: 'revenue',
        data: salesByChannel,
      });

      const dailyTrend = queryAll('SELECT sale_date as date, ROUND(SUM(total_amount),2) as revenue FROM sales GROUP BY sale_date ORDER BY sale_date ASC');
      charts.push({
        id: 'daily-revenue-trend',
        title: 'Daily D2C Revenue Trend',
        chartType: 'line',
        xKey: 'date',
        yKey: 'revenue',
        data: dailyTrend,
      });
    }

    if (lower.includes('inventory') || lower.includes('stock') || lower.includes('warehouse') || lower.includes('low') || charts.length === 0) {
      const stockByCat = queryAll('SELECT category, SUM(stock_quantity) as units, ROUND(SUM(price * stock_quantity),2) as value FROM products GROUP BY category ORDER BY units DESC');
      charts.push({
        id: 'stock-by-category',
        title: 'Inventory Units by Category',
        chartType: 'bar',
        xKey: 'category',
        yKey: 'units',
        data: stockByCat,
      });

      const stockByWarehouse = queryAll('SELECT warehouse, SUM(stock_quantity) as units FROM products GROUP BY warehouse ORDER BY units DESC');
      charts.push({
        id: 'stock-by-warehouse',
        title: 'Stock Distribution by Warehouse',
        chartType: 'pie',
        xKey: 'warehouse',
        yKey: 'units',
        data: stockByWarehouse,
      });
    }

    const lowStockRows = queryAll(
      "SELECT sku, name, category, stock_quantity, reorder_point, warehouse, status FROM products WHERE status IN ('low_stock','out_of_stock') ORDER BY stock_quantity ASC LIMIT 10"
    );

    logAudit({
      actorType: actor.type,
      actorId: actor.id,
      actorRole: actor.role,
      action: 'PROMPT_DASHBOARD',
      resource: '/api/prompt/execute',
      details: rawPrompt,
    });

    res.json({
      intent: 'dashboard',
      message: `Generated live dashboard for: "${rawPrompt}"`,
      dashboard: {
        title: rawPrompt.length > 60 ? `${rawPrompt.slice(0, 57)}...` : rawPrompt,
        kpis: [
          { label: 'Total SKUs', value: String(kpisProd?.total_skus ?? 0), subtext: `${kpisProd?.total_units ?? 0} total units` },
          { label: 'Inventory Value', value: `$${Number(kpisProd?.inventory_value ?? 0).toLocaleString()}`, subtext: 'Retail valuation' },
          { label: 'Total Revenue', value: `$${Number(kpisSales?.total_revenue ?? 0).toLocaleString()}`, subtext: `${kpisSales?.total_orders ?? 0} orders` },
          { label: 'Stock Alerts', value: String(kpisProd?.alert_count ?? 0), subtext: 'Low or out of stock' },
        ],
        charts,
        table: {
          title: 'Low & Out-of-Stock Priority Items',
          columns: ['sku', 'name', 'category', 'stock_quantity', 'reorder_point', 'warehouse', 'status'],
          rows: lowStockRows,
        },
      },
    });
    return;
  }

  // 4. PROMPT DELETE
  if (/^(delete|remove)\b/i.test(lower)) {
    if (!hasScope(actor, 'catalog:delete')) return forbiddenResponse(res, req, 'catalog:delete');

    const skuMatch = rawPrompt.match(/\b(NKE-[A-Z0-9-]+|[A-Z]{2,5}-[A-Z0-9-]+)\b/i);
    if (!skuMatch) {
      res.status(400).json({
        intent: 'error',
        message: 'Could not identify a SKU to delete. Example: "Delete product NKE-TEST-001".',
      });
      return;
    }

    const sku = skuMatch[1].toUpperCase();
    const existing = queryOne('SELECT sku, name FROM products WHERE UPPER(sku) = ?', [sku]);
    if (!existing) {
      res.status(404).json({ intent: 'error', message: `Product with SKU '${sku}' not found.` });
      return;
    }

    execute('DELETE FROM products WHERE UPPER(sku) = ?', [sku]);
    logAudit({
      actorType: actor.type,
      actorId: actor.id,
      actorRole: actor.role,
      action: 'PROMPT_DELETE_PRODUCT',
      resource: `products/${sku}`,
      details: rawPrompt,
    });

    res.json({
      intent: 'delete',
      message: `Deleted product ${sku} (${String(existing.name)}).`,
      deleted_sku: sku,
    });
    return;
  }

  // 5. PROMPT UPDATE / RESTOCK
  if (/^(update|set|restock|adjust|change|increase|decrease)\b/i.test(lower)) {
    if (!hasScope(actor, 'inventory:write')) return forbiddenResponse(res, req, 'inventory:write');

    const skuMatch = rawPrompt.match(/\b(NKE-[A-Z0-9-]+|[A-Z]{2,5}-[A-Z0-9-]+)\b/i);
    if (!skuMatch) {
      res.status(400).json({
        intent: 'error',
        message: 'Specify a SKU to update. Example: "Update stock of NKE-AF1-001 to 180" or "Set price of NKE-AM90-002 to $140".',
      });
      return;
    }

    const sku = skuMatch[1].toUpperCase();
    const existing = queryOne<Record<string, unknown>>('SELECT * FROM products WHERE UPPER(sku) = ?', [sku]);
    if (!existing) {
      res.status(404).json({ intent: 'error', message: `Product '${sku}' not found.` });
      return;
    }

    let updatedFields: string[] = [];
    let newStock = Number(existing.stock_quantity);
    let newPrice = Number(existing.price);

    if (lower.includes('price') || rawPrompt.includes('$')) {
      const priceMatch = rawPrompt.match(/\$?\s*(\d+(?:\.\d{1,2})?)\b(?!.*stock)/i) || rawPrompt.match(/to\s+\$?(\d+(?:\.\d{1,2})?)/i);
      if (priceMatch) {
        newPrice = parseFloat(priceMatch[1]);
        updatedFields.push(`price=$${newPrice}`);
      }
    }

    if (lower.includes('stock') || lower.includes('restock') || lower.includes('quantity') || updatedFields.length === 0) {
      const plusMatch = rawPrompt.match(/(?:by|\+)\s*(\d+)/i);
      const toMatch = rawPrompt.match(/(?:to|=)\s*(\d+)/i);
      const anyNum = rawPrompt.match(/\b(\d+)\b(?!.*\b\d+\b)/);
      if (lower.includes('restock') && plusMatch) {
        newStock = newStock + parseInt(plusMatch[1], 10);
        updatedFields.push(`stock=${newStock} (+${plusMatch[1]})`);
      } else if (toMatch) {
        newStock = parseInt(toMatch[1], 10);
        updatedFields.push(`stock=${newStock}`);
      } else if (anyNum && !lower.includes('price')) {
        newStock = parseInt(anyNum[1], 10);
        updatedFields.push(`stock=${newStock}`);
      }
    }

    if (updatedFields.length === 0) {
      res.status(400).json({ intent: 'error', message: 'Could not parse new stock or price value from prompt.' });
      return;
    }

    const newStatus = computeProductStatus(newStock, Number(existing.reorder_point), String(existing.status));
    execute(
      "UPDATE products SET stock_quantity = ?, price = ?, status = ?, updated_at = datetime('now') WHERE UPPER(sku) = ?",
      [newStock, newPrice, newStatus, sku]
    );

    const updated = queryOne('SELECT * FROM products WHERE UPPER(sku) = ?', [sku]);
    logAudit({
      actorType: actor.type,
      actorId: actor.id,
      actorRole: actor.role,
      action: 'PROMPT_UPDATE_PRODUCT',
      resource: `products/${sku}`,
      details: `${rawPrompt} -> ${updatedFields.join(', ')}`,
    });

    res.json({
      intent: 'update',
      message: `Updated ${sku}: ${updatedFields.join(', ')}.`,
      product: updated,
    });
    return;
  }

  // 6. PROMPT CREATE / ADD PRODUCT
  if (/^(add|create|insert|new)\b/i.test(lower)) {
    if (!hasScope(actor, 'catalog:write')) return forbiddenResponse(res, req, 'catalog:write');

    const skuMatch = rawPrompt.match(/\b(NKE-[A-Z0-9-]+|[A-Z]{2,5}-[A-Z0-9-]+)\b/i);
    const priceMatch = rawPrompt.match(/\$\s*(\d+(?:\.\d{1,2})?)|price\s*(?:of|is|=|:)?\s*\$?(\d+(?:\.\d{1,2})?)/i);
    const stockMatch = rawPrompt.match(/(\d+)\s*(?:stock|units|qty|quantity)|(?:stock|units|qty|quantity)\s*(?:of|is|=|:)?\s*(\d+)/i);

    const categories = ['Footwear', 'Apparel', 'Accessories', 'Equipment'];
    const detectedCategory = categories.find((c) => lower.includes(c.toLowerCase())) || 'Footwear';

    // Extract product name cleanly
    let name = rawPrompt
      .replace(/^(add|create|insert|new)\s+(?:product\s+)?/i, '')
      .replace(/\bSKU\s*:?\s*[A-Z0-9-]+\b/i, '')
      .replace(/\b(NKE-[A-Z0-9-]+)\b/i, '')
      .replace(/\b(in|under|category)\s+(footwear|apparel|accessories|equipment)\b/gi, '')
      .replace(/\b(for|at|with|price|stock|units|qty|quantity)\b.*$/i, '')
      .trim();

    if (!name || name.length < 2) {
      name = `Nike Custom ${detectedCategory} Item`;
    }

    const sku = skuMatch
      ? skuMatch[1].toUpperCase()
      : `NKE-${name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase()}-${String(Date.now()).slice(-3)}`;
    const price = priceMatch ? parseFloat(priceMatch[1] || priceMatch[2]) : 99.0;
    const stock = stockMatch ? parseInt(stockMatch[1] || stockMatch[2], 10) : 25;
    const cost = Number((price * 0.38).toFixed(2));
    const status = computeProductStatus(stock, 15);

    const existing = queryOne('SELECT sku FROM products WHERE sku = ?', [sku]);
    if (existing) {
      res.status(409).json({ intent: 'error', message: `SKU '${sku}' already exists.` });
      return;
    }

    execute(
      `INSERT INTO products (sku, name, brand, category, sub_category, price, cost, stock_quantity, reorder_point, warehouse, status)
       VALUES (?, ?, 'Nike', ?, 'General', ?, ?, ?, 15, 'US-WEST-01', ?)`,
      [sku, name, detectedCategory, price, cost, stock, status]
    );

    const created = queryOne('SELECT * FROM products WHERE sku = ?', [sku]);
    logAudit({
      actorType: actor.type,
      actorId: actor.id,
      actorRole: actor.role,
      action: 'PROMPT_CREATE_PRODUCT',
      resource: `products/${sku}`,
      details: rawPrompt,
    });

    res.status(201).json({
      intent: 'create',
      message: `Created '${name}' (${sku}) in ${detectedCategory} at $${price} with ${stock} units in stock.`,
      product: created,
    });
    return;
  }

  // 7. PROMPT READ / SEARCH / LIST (Default)
  if (!hasScope(actor, 'catalog:read')) return forbiddenResponse(res, req, 'catalog:read');

  if (lower.includes('sales') || lower.includes('order')) {
    const channelMatch = ['D2C Web', 'Nike App', 'SNKRS App', 'Retail POS'].find((c) => lower.includes(c.toLowerCase()));
    let sql = 'SELECT * FROM sales WHERE 1=1';
    const params: unknown[] = [];
    if (channelMatch) {
      sql += ' AND channel = ?';
      params.push(channelMatch);
    }
    sql += ' ORDER BY sale_date DESC LIMIT 25';
    const rows = queryAll(sql, params);
    res.json({
      intent: 'read',
      entity: 'sales',
      message: `Found ${rows.length} sales records${channelMatch ? ` for ${channelMatch}` : ''}.`,
      rows,
    });
    return;
  }

  let sql = 'SELECT * FROM products WHERE 1=1';
  const params: unknown[] = [];

  if (lower.includes('low stock') || lower.includes('low-stock') || lower.includes('alert')) {
    sql += " AND status IN ('low_stock', 'out_of_stock')";
  } else if (lower.includes('out of stock')) {
    sql += " AND status = 'out_of_stock'";
  }

  const belowMatch = lower.match(/(?:below|under|less than|<)\s*(\d+)/);
  if (belowMatch) {
    sql += ' AND stock_quantity < ?';
    params.push(parseInt(belowMatch[1], 10));
  }

  const aboveMatch = lower.match(/(?:above|over|more than|>)\s*(\d+)/);
  if (aboveMatch) {
    sql += ' AND stock_quantity > ?';
    params.push(parseInt(aboveMatch[1], 10));
  }

  const catMatch = ['Footwear', 'Apparel', 'Accessories', 'Equipment'].find((c) => lower.includes(c.toLowerCase()));
  if (catMatch) {
    sql += ' AND category = ?';
    params.push(catMatch);
  }

  const whMatch = ['US-WEST-01', 'US-EAST-02', 'EU-CENTRAL-01'].find((w) => lower.includes(w.toLowerCase()));
  if (whMatch) {
    sql += ' AND warehouse = ?';
    params.push(whMatch);
  }

  // Keyword search fallback if no structural filters matched
  if (params.length === 0 && !lower.includes('all') && !lower.includes('low') && !lower.includes('out of stock')) {
    const tokens = rawPrompt
      .replace(/^(show|list|find|get|search|fetch|display)\s+/i, '')
      .replace(/\b(products?|items?|inventory|me|the|all)\b/gi, '')
      .trim();
    if (tokens.length >= 2) {
      sql += ' AND (LOWER(name) LIKE LOWER(?) OR LOWER(sku) LIKE LOWER(?) OR LOWER(sub_category) LIKE LOWER(?))';
      const q = `%${tokens}%`;
      params.push(q, q, q);
    }
  }

  sql += ' ORDER BY stock_quantity ASC';
  const rows = queryAll(sql, params);

  logAudit({
    actorType: actor.type,
    actorId: actor.id,
    actorRole: actor.role,
    action: 'PROMPT_READ',
    resource: '/api/prompt/execute',
    details: `${rawPrompt} (${rows.length} results)`,
  });

  res.json({
    intent: 'read',
    entity: 'products',
    message: `Found ${rows.length} matching product(s).`,
    rows,
  });
});

export default router;
