import bcrypt from 'bcryptjs';
import { initDatabase, queryOne, execute, persistDatabase, computeProductStatus, logAudit } from './database.js';
import { fileURLToPath } from 'url';

const SEED_PRODUCTS = [
  { sku: 'NKE-AF1-001', name: "Nike Air Force 1 '07", category: 'Footwear', sub_category: 'Lifestyle', price: 115.0, cost: 42.0, stock: 145, reorder: 25, warehouse: 'US-WEST-01', size_range: 'US 6-14', colorway: 'Triple White' },
  { sku: 'NKE-AM90-002', name: 'Nike Air Max 90', category: 'Footwear', sub_category: 'Lifestyle', price: 130.0, cost: 48.0, stock: 88, reorder: 20, warehouse: 'US-WEST-01', size_range: 'US 7-13', colorway: 'Infrared/White' },
  { sku: 'NKE-AJ1-003', name: 'Air Jordan 1 Retro High OG', category: 'Footwear', sub_category: 'Basketball', price: 180.0, cost: 64.0, stock: 12, reorder: 20, warehouse: 'US-EAST-02', size_range: 'US 7-14', colorway: 'Chicago Lost & Found' },
  { sku: 'NKE-PEG41-004', name: 'Nike Pegasus 41', category: 'Footwear', sub_category: 'Running', price: 140.0, cost: 51.0, stock: 210, reorder: 30, warehouse: 'US-WEST-01', size_range: 'US 6-14', colorway: 'Volt/Black' },
  { sku: 'NKE-VAP3-005', name: 'Nike Vaporfly 3', category: 'Footwear', sub_category: 'Running', price: 260.0, cost: 92.0, stock: 8, reorder: 15, warehouse: 'US-EAST-02', size_range: 'US 7-12', colorway: 'Hyper Pink/Laser Orange' },
  { sku: 'NKE-DNK-006', name: 'Nike Dunk Low Retro', category: 'Footwear', sub_category: 'Lifestyle', price: 115.0, cost: 40.0, stock: 0, reorder: 25, warehouse: 'US-WEST-01', size_range: 'US 6-13', colorway: 'Panda Black/White' },
  { sku: 'NKE-MET9-007', name: 'Nike Metcon 9', category: 'Footwear', sub_category: 'Training', price: 150.0, cost: 55.0, stock: 64, reorder: 15, warehouse: 'EU-CENTRAL-01', size_range: 'US 7-13', colorway: 'Obsidian/Gum' },
  { sku: 'NKE-KOB8-008', name: 'Nike Kobe 8 Protro', category: 'Footwear', sub_category: 'Basketball', price: 190.0, cost: 68.0, stock: 5, reorder: 15, warehouse: 'US-EAST-02', size_range: 'US 8-13', colorway: 'Halo White' },
  { sku: 'NKE-TFH-009', name: 'Nike Tech Fleece Full-Zip Hoodie', category: 'Apparel', sub_category: 'Hoodies', price: 145.0, cost: 46.0, stock: 120, reorder: 25, warehouse: 'US-WEST-01', size_range: 'XS-XXL', colorway: 'Heather Grey/Black' },
  { sku: 'NKE-TFJ-010', name: 'Nike Tech Fleece Joggers', category: 'Apparel', sub_category: 'Pants', price: 125.0, cost: 39.0, stock: 95, reorder: 20, warehouse: 'US-WEST-01', size_range: 'XS-XXL', colorway: 'Black' },
  { sku: 'NKE-DFM-011', name: 'Nike Dri-FIT Miler Running Tee', category: 'Apparel', sub_category: 'Tops', price: 40.0, cost: 12.0, stock: 310, reorder: 40, warehouse: 'US-EAST-02', size_range: 'S-XXL', colorway: 'University Red' },
  { sku: 'NKE-PRO-012', name: 'Nike Pro Compression Shorts', category: 'Apparel', sub_category: 'Shorts', price: 35.0, cost: 10.5, stock: 240, reorder: 35, warehouse: 'EU-CENTRAL-01', size_range: 'S-XL', colorway: 'Carbon Heather' },
  { sku: 'NKE-WDR-013', name: 'Nike Sportswear Windrunner Jacket', category: 'Apparel', sub_category: 'Outerwear', price: 110.0, cost: 36.0, stock: 14, reorder: 20, warehouse: 'EU-CENTRAL-01', size_range: 'S-XXL', colorway: 'Midnight Navy/White' },
  { sku: 'NKE-ACG-014', name: 'Nike ACG Storm-FIT Cascade Jacket', category: 'Apparel', sub_category: 'Outerwear', price: 220.0, cost: 78.0, stock: 32, reorder: 10, warehouse: 'US-WEST-01', size_range: 'S-XL', colorway: 'Cargo Khaki' },
  { sku: 'NKE-CLB-015', name: 'Nike Sportswear Club Fleece Crew', category: 'Apparel', sub_category: 'Sweatshirts', price: 65.0, cost: 20.0, stock: 175, reorder: 30, warehouse: 'US-EAST-02', size_range: 'XS-XXL', colorway: 'Dark Green' },
  { sku: 'NKE-ELT-016', name: 'Nike Hoops Elite Backpack (32L)', category: 'Accessories', sub_category: 'Bags', price: 87.0, cost: 27.0, stock: 74, reorder: 15, warehouse: 'US-WEST-01', size_range: 'One Size', colorway: 'Black/Metallic Gold' },
  { sku: 'NKE-BRS-017', name: 'Nike Brasilia 9.5 Training Duffel', category: 'Accessories', sub_category: 'Bags', price: 47.0, cost: 15.0, stock: 112, reorder: 20, warehouse: 'US-EAST-02', size_range: 'Medium 60L', colorway: 'Midnight Navy' },
  { sku: 'NKE-EVD-018', name: 'Nike Everyday Plus Cushioned Socks (6-Pack)', category: 'Accessories', sub_category: 'Socks', price: 28.0, cost: 7.5, stock: 420, reorder: 50, warehouse: 'US-WEST-01', size_range: 'M/L/XL', colorway: 'White/Black' },
  { sku: 'NKE-HER-019', name: 'Nike Heritage86 Futura Cap', category: 'Accessories', sub_category: 'Headwear', price: 26.0, cost: 8.0, stock: 9, reorder: 20, warehouse: 'EU-CENTRAL-01', size_range: 'Adjustable', colorway: 'Washed Black' },
  { sku: 'NKE-FLT-020', name: 'Nike Flight Premier League Soccer Ball', category: 'Equipment', sub_category: 'Soccer', price: 165.0, cost: 52.0, stock: 28, reorder: 10, warehouse: 'EU-CENTRAL-01', size_range: 'Size 5', colorway: 'White/Crimson' },
  { sku: 'NKE-HYP-021', name: 'Nike Hyperfuel Water Bottle (32 oz)', category: 'Equipment', sub_category: 'Hydration', price: 18.0, cost: 5.0, stock: 0, reorder: 25, warehouse: 'US-WEST-01', size_range: '32 oz', colorway: 'Volt/Black' },
  { sku: 'NKE-YOG-022', name: 'Nike Move Yoga Mat (4mm)', category: 'Equipment', sub_category: 'Training', price: 50.0, cost: 16.0, stock: 54, reorder: 12, warehouse: 'US-EAST-02', size_range: 'Standard', colorway: 'Smoke Grey' },
];

const CHANNELS = ['D2C Web', 'Nike App', 'SNKRS App', 'Retail POS'];
const REGIONS = ['North America', 'Europe', 'Asia Pacific'];

export async function seedDatabaseIfEmpty(force = false): Promise<void> {
  await initDatabase();

  const existingUser = queryOne<{ count: number }>('SELECT COUNT(*) as count FROM users');
  if (!force && existingUser && existingUser.count > 0) {
    return;
  }

  if (force) {
    execute('DELETE FROM audit_logs', [], true);
    execute('DELETE FROM sales', [], true);
    execute('DELETE FROM products', [], true);
    execute('DELETE FROM agents', [], true);
    execute('DELETE FROM users', [], true);
  }

  // 1. Seed Human Users
  const users = [
    { email: 'admin@nike-admin.com', name: 'Alex Mercer (Super Admin)', pass: 'Admin@123', role: 'admin' },
    { email: 'manager@nike-admin.com', name: 'Jordan Lee (Inventory Mgr)', pass: 'Manager@123', role: 'inventory_manager' },
    { email: 'analyst@nike-admin.com', name: 'Sam Rivera (Data Analyst)', pass: 'Analyst@123', role: 'analyst' },
  ];

  for (const u of users) {
    const hash = bcrypt.hashSync(u.pass, 10);
    execute(
      `INSERT OR IGNORE INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)`,
      [u.email, u.name, hash, u.role],
      true
    );
  }

  // 2. Seed AI Agents
  const agents = [
    {
      agentId: 'agent-viewer-01',
      name: 'Catalog Reader Agent',
      apiKey: 'nke_agent_view_secret_2026',
      role: 'agent_readonly',
      scopes: ['catalog:read', 'inventory:read', 'sales:read'],
    },
    {
      agentId: 'agent-manager-01',
      name: 'Supply Chain Copilot Agent',
      apiKey: 'nke_agent_mgr_secret_2026',
      role: 'agent_manager',
      scopes: ['catalog:read', 'catalog:write', 'inventory:read', 'inventory:write', 'sales:read', 'prompt:execute'],
    },
    {
      agentId: 'agent-admin-01',
      name: 'Autonomous Ops Admin Agent',
      apiKey: 'nke_agent_adm_secret_2026',
      role: 'agent_admin',
      scopes: ['*'],
    },
  ];

  for (const a of agents) {
    const hash = bcrypt.hashSync(a.apiKey, 10);
    execute(
      `INSERT OR IGNORE INTO agents (agent_id, name, api_key_hash, role, allowed_scopes) VALUES (?, ?, ?, ?, ?)`,
      [a.agentId, a.name, hash, a.role, JSON.stringify(a.scopes)],
      true
    );
  }

  // 3. Seed Nike Products
  for (const p of SEED_PRODUCTS) {
    const status = computeProductStatus(p.stock, p.reorder);
    execute(
      `INSERT OR IGNORE INTO products (sku, name, brand, category, sub_category, price, cost, stock_quantity, reorder_point, warehouse, status, size_range, colorway)
       VALUES (?, ?, 'Nike', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [p.sku, p.name, p.category, p.sub_category, p.price, p.cost, p.stock, p.reorder, p.warehouse, status, p.size_range, p.colorway],
      true
    );
  }

  // 4. Seed 45 Realistic Sales Transactions across past 30 days
  const today = new Date('2026-12-15T12:00:00Z');
  for (let i = 1; i <= 45; i++) {
    const product = SEED_PRODUCTS[(i * 7) % SEED_PRODUCTS.length];
    const qty = ((i * 3) % 5) + 1;
    const total = Number((product.price * qty).toFixed(2));
    const daysAgo = (i * 2) % 28;
    const saleDate = new Date(today.getTime() - daysAgo * 86400000).toISOString().slice(0, 10);
    const channel = product.sub_category === 'Basketball' && i % 2 === 0 ? 'SNKRS App' : CHANNELS[i % CHANNELS.length];
    const region = REGIONS[i % REGIONS.length];
    const orderId = `ORD-NKE-${String(1000 + i)}`;

    execute(
      `INSERT OR IGNORE INTO sales (order_id, sku, product_name, category, quantity, unit_price, total_amount, channel, region, sale_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [orderId, product.sku, product.name, product.category, qty, product.price, total, channel, region, saleDate],
      true
    );
  }

  persistDatabase();

  logAudit({
    actorType: 'system',
    actorId: 'seed-script',
    actorRole: 'system',
    action: 'SEED_DATABASE',
    resource: 'database',
    details: `Seeded ${SEED_PRODUCTS.length} Nike products, 45 sales orders, 3 human users, and 3 AI agents.`,
  });
}

// Allow direct execution via `npm run seed`
const isDirectRun = process.argv[1] && pathResolveEqual(process.argv[1], fileURLToPath(import.meta.url));
function pathResolveEqual(a: string, b: string) {
  return a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();
}

if (isDirectRun) {
  const force = process.argv.includes('--force');
  seedDatabaseIfEmpty(force)
    .then(() => {
      console.log('Database seeded successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
