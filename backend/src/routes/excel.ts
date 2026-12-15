import { Router, Request, Response } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { queryAll, queryOne, execute, persistDatabase, computeProductStatus, logAudit } from '../db/database.js';
import { authenticateHumanOrAgent, requireScope } from '../middleware/auth.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// Download Inventory as .xlsx or .csv
router.get('/excel/export/inventory', authenticateHumanOrAgent, requireScope('excel:download'), (req: Request, res: Response) => {
  const format = String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
  const products = queryAll('SELECT sku, name, brand, category, sub_category, price, cost, stock_quantity, reorder_point, warehouse, status, size_range, colorway FROM products ORDER BY id ASC');

  const worksheet = XLSX.utils.json_to_sheet(products);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Nike_Inventory');

  logAudit({
    actorType: req.actor!.type,
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'EXPORT_INVENTORY_EXCEL',
    resource: `/api/excel/export/inventory?format=${format}`,
    details: `Exported ${products.length} inventory rows as ${format.toUpperCase()}`,
  });

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="nike_inventory_export.csv"');
    res.send(csv);
    return;
  }

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="nike_inventory_export.xlsx"');
  res.send(buffer);
});

// Download Sales as .xlsx or .csv
router.get('/excel/export/sales', authenticateHumanOrAgent, requireScope('excel:download'), (req: Request, res: Response) => {
  const format = String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
  const sales = queryAll('SELECT order_id, sku, product_name, category, quantity, unit_price, total_amount, channel, region, sale_date FROM sales ORDER BY sale_date DESC');

  const worksheet = XLSX.utils.json_to_sheet(sales);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Nike_Sales');

  logAudit({
    actorType: req.actor!.type,
    actorId: req.actor!.id,
    actorRole: req.actor!.role,
    action: 'EXPORT_SALES_EXCEL',
    resource: `/api/excel/export/sales?format=${format}`,
    details: `Exported ${sales.length} sales rows as ${format.toUpperCase()}`,
  });

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="nike_sales_export.csv"');
    res.send(csv);
    return;
  }

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="nike_sales_export.xlsx"');
  res.send(buffer);
});

// Upload Inventory or Sales Excel/CSV (.xlsx / .csv)
router.post(
  '/excel/upload',
  authenticateHumanOrAgent,
  requireScope('excel:upload'),
  upload.single('file'),
  (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'ValidationError', message: 'No file uploaded. Attach a .xlsx or .csv file under field `file`.' });
      return;
    }

    const type = String(req.body.type || req.query.type || 'inventory').toLowerCase();
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      res.status(400).json({ error: 'InvalidFile', message: 'Spreadsheet contains no sheets.' });
      return;
    }

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[firstSheetName]);
    if (rows.length === 0) {
      res.status(400).json({ error: 'EmptyFile', message: 'Spreadsheet contains no data rows.' });
      return;
    }

    let inserted = 0;
    let updated = 0;
    const errors: string[] = [];

    if (type === 'sales') {
      rows.forEach((row, idx) => {
        const orderId = String(row.order_id || row.OrderID || `ORD-XLS-${Date.now()}-${idx}`).trim();
        const sku = String(row.sku || row.SKU || '').trim();
        const qty = Number(row.quantity ?? row.Quantity ?? 1);
        const unitPrice = Number(row.unit_price ?? row.Price ?? 0);
        const total = Number(row.total_amount ?? row.Total ?? qty * unitPrice);
        const productName = String(row.product_name || row.Product || sku);
        const category = String(row.category || row.Category || 'Footwear');
        const channel = String(row.channel || row.Channel || 'D2C Web');
        const region = String(row.region || row.Region || 'North America');
        const saleDate = String(row.sale_date || row.Date || new Date().toISOString().slice(0, 10));

        if (!sku || Number.isNaN(qty) || qty <= 0) {
          errors.push(`Row ${idx + 2}: Invalid sku or quantity`);
          return;
        }

        const existing = queryOne('SELECT id FROM sales WHERE order_id = ?', [orderId]);
        if (existing) {
          execute(
            `UPDATE sales SET sku=?, product_name=?, category=?, quantity=?, unit_price=?, total_amount=?, channel=?, region=?, sale_date=? WHERE order_id=?`,
            [sku, productName, category, qty, unitPrice, total, channel, region, saleDate, orderId],
            true
          );
          updated++;
        } else {
          execute(
            `INSERT INTO sales (order_id, sku, product_name, category, quantity, unit_price, total_amount, channel, region, sale_date)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [orderId, sku, productName, category, qty, unitPrice, total, channel, region, saleDate],
            true
          );
          inserted++;
        }
      });
    } else {
      // Inventory upsert
      rows.forEach((row, idx) => {
        const sku = String(row.sku || row.SKU || '').trim();
        const name = String(row.name || row.Name || row.product_name || '').trim();
        const category = String(row.category || row.Category || 'Footwear').trim();
        const subCategory = String(row.sub_category || row.SubCategory || 'General').trim();
        const brand = String(row.brand || row.Brand || 'Nike').trim();
        const price = Number(row.price ?? row.Price ?? 0);
        const cost = Number(row.cost ?? row.Cost ?? Number((price * 0.35).toFixed(2)));
        const stock = Math.max(0, Math.floor(Number(row.stock_quantity ?? row.Stock ?? row.stock ?? 0)));
        const reorder = Math.max(0, Math.floor(Number(row.reorder_point ?? row.ReorderPoint ?? 15)));
        const warehouse = String(row.warehouse || row.Warehouse || 'US-WEST-01').trim();
        const sizeRange = String(row.size_range || row.SizeRange || 'Standard').trim();
        const colorway = String(row.colorway || row.Colorway || 'Black/White').trim();

        if (!sku || !name || Number.isNaN(price)) {
          errors.push(`Row ${idx + 2}: Missing required sku, name, or valid price`);
          return;
        }

        const status = computeProductStatus(stock, reorder);
        const existing = queryOne('SELECT id FROM products WHERE sku = ?', [sku]);
        if (existing) {
          execute(
            `UPDATE products SET name=?, brand=?, category=?, sub_category=?, price=?, cost=?, stock_quantity=?, reorder_point=?, warehouse=?, status=?, size_range=?, colorway=?, updated_at=datetime('now') WHERE sku=?`,
            [name, brand, category, subCategory, price, cost, stock, reorder, warehouse, status, sizeRange, colorway, sku],
            true
          );
          updated++;
        } else {
          execute(
            `INSERT INTO products (sku, name, brand, category, sub_category, price, cost, stock_quantity, reorder_point, warehouse, status, size_range, colorway)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [sku, name, brand, category, subCategory, price, cost, stock, reorder, warehouse, status, sizeRange, colorway],
            true
          );
          inserted++;
        }
      });
    }

    persistDatabase();

    logAudit({
      actorType: req.actor!.type,
      actorId: req.actor!.id,
      actorRole: req.actor!.role,
      action: 'UPLOAD_EXCEL',
      resource: `/api/excel/upload?type=${type}`,
      details: `File '${req.file.originalname}': ${inserted} inserted, ${updated} updated, ${errors.length} errors`,
    });

    res.json({
      success: true,
      type,
      filename: req.file.originalname,
      total_rows: rows.length,
      inserted,
      updated,
      errors,
    });
  }
);

export default router;
