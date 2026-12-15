import React, { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard,
  Package,
  Sparkles,
  Bot,
  FileSpreadsheet,
  Shield,
  LogOut,
  Plus,
  Download,
  Upload,
  Trash2,
  AlertTriangle,
  Search,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiFetch, downloadWithAuth, User, Product, AuditLog, getToken } from './api';
import { LoginView } from './components/LoginView';
import { PromptCenter } from './components/PromptCenter';
import { AgentMcpPortal } from './components/AgentMcpPortal';

type Tab = 'overview' | 'inventory' | 'prompt' | 'agent' | 'rbac';

const CHART_COLORS = ['#f97316', '#3b82f6', '#10b981', '#a855f7'];

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('overview');

  const [products, setProducts] = useState<Product[]>([]);
  const [overview, setOverview] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadType, setUploadType] = useState<'inventory' | 'sales'>('inventory');
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  const [newProduct, setNewProduct] = useState({
    sku: '',
    name: '',
    category: 'Footwear',
    sub_category: 'Lifestyle',
    price: 120,
    cost: 42,
    stock_quantity: 30,
    reorder_point: 15,
    warehouse: 'US-WEST-01',
  });

  const showToast = (ok: boolean, msg: string) => {
    setToast({ ok, msg });
    setTimeout(() => setToast(null), 4500);
  };

  const loadData = useCallback(async () => {
    if (!getToken()) return;
    try {
      const [prodRes, ovRes] = await Promise.all([
        apiFetch<{ products: Product[] }>('/api/products'),
        apiFetch<any>('/api/analytics/overview'),
      ]);
      setProducts(prodRes.products);
      setOverview(ovRes);

      try {
        const auditRes = await apiFetch<{ logs: AuditLog[] }>('/api/audit-logs?limit=40');
        setAuditLogs(auditRes.logs);
      } catch {
        // Ignore if role lacks audit:read
      }
    } catch (err) {
      showToast(false, (err as Error).message);
    }
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    apiFetch<{ actor: User }>('/api/auth/me')
      .then((res) => {
        setUser(res.actor);
        loadData();
      })
      .catch(() => {
        localStorage.removeItem('nike_admin_token');
      })
      .finally(() => setAuthChecked(true));
  }, [loadData]);

  const handleLogout = () => {
    localStorage.removeItem('nike_admin_token');
    setUser(null);
  };

  const canWrite = user?.role === 'admin' || user?.role === 'inventory_manager';
  const canDelete = user?.role === 'admin';

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/products', {
        method: 'POST',
        body: JSON.stringify(newProduct),
      });
      showToast(true, `Created ${newProduct.sku}`);
      setShowAddModal(false);
      setNewProduct({
        sku: '',
        name: '',
        category: 'Footwear',
        sub_category: 'Lifestyle',
        price: 120,
        cost: 42,
        stock_quantity: 30,
        reorder_point: 15,
        warehouse: 'US-WEST-01',
      });
      loadData();
    } catch (err) {
      showToast(false, (err as Error).message);
    }
  };

  const handleAdjustStock = async (sku: string, delta: number) => {
    try {
      await apiFetch(`/api/products/${encodeURIComponent(sku)}/adjust-stock`, {
        method: 'POST',
        body: JSON.stringify({ delta }),
      });
      showToast(true, `Updated stock for ${sku}`);
      loadData();
    } catch (err) {
      showToast(false, (err as Error).message);
    }
  };

  const handleDeleteProduct = async (sku: string) => {
    try {
      await apiFetch(`/api/products/${encodeURIComponent(sku)}`, { method: 'DELETE' });
      showToast(true, `Deleted ${sku}`);
      loadData();
    } catch (err) {
      showToast(false, (err as Error).message);
    }
  };

  const handleExcelUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) return;
    const fd = new FormData();
    fd.append('file', uploadFile);
    fd.append('type', uploadType);
    try {
      const res = await apiFetch<{ inserted: number; updated: number }>(`/api/excel/upload?type=${uploadType}`, {
        method: 'POST',
        body: fd,
      });
      showToast(true, `Uploaded ${uploadFile.name}: ${res.inserted} inserted, ${res.updated} updated.`);
      setShowUploadModal(false);
      setUploadFile(null);
      loadData();
    } catch (err) {
      showToast(false, (err as Error).message);
    }
  };

  if (!authChecked) {
    return <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">Loading...</div>;
  }

  if (!user) {
    return (
      <LoginView
        onLogin={(_token, loggedInUser) => {
          setUser(loggedInUser);
          loadData();
        }}
      />
    );
  }

  const filteredProducts = products.filter((p) => {
    const matchesSearch =
      !search ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.sku.toLowerCase().includes(search.toLowerCase());
    const matchesCat = categoryFilter === 'all' || p.category === categoryFilter;
    return matchesSearch && matchesCat;
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Sidebar */}
      <aside className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col justify-between p-4 shrink-0">
        <div>
          <div className="px-2 py-3 mb-6">
            <div className="text-xs font-bold tracking-widest uppercase text-orange-400">Nike D2C Admin</div>
            <div className="text-base font-bold text-white mt-0.5">Agentic Inventory</div>
          </div>

          <nav className="space-y-1">
            {[
              { id: 'overview', label: 'Overview & Analytics', icon: LayoutDashboard },
              { id: 'inventory', label: 'Inventory & Excel', icon: Package },
              { id: 'prompt', label: 'Prompt Center', icon: Sparkles },
              { id: 'agent', label: 'Agentic JSON & MCP', icon: Bot },
              { id: 'rbac', label: 'RBAC & Audit Logs', icon: Shield },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id as Tab)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition cursor-pointer ${
                    active
                      ? 'bg-orange-500/15 text-orange-400 border border-orange-500/30'
                      : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-slate-800">
          <div className="px-2 mb-3">
            <div className="text-xs font-semibold text-white truncate">{user.name}</div>
            <div className="text-[11px] text-orange-400 uppercase tracking-wider mt-0.5">{user.role}</div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-slate-400 hover:bg-slate-800 hover:text-white transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 lg:p-8 overflow-y-auto">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white">
              {activeTab === 'overview' && 'Executive Inventory & Sales Overview'}
              {activeTab === 'inventory' && 'Catalog, Stock & Excel Workflows'}
              {activeTab === 'prompt' && 'Prompt-Ready CRUD & Dashboards'}
              {activeTab === 'agent' && 'Agent-Ready JSON Portal & MCP Server'}
              {activeTab === 'rbac' && 'RBAC Matrix & Live Audit Trail'}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Admin-only D2C backend · Human &amp; AI Agent RBAC enforced
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={loadData}
              className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              onClick={() => downloadWithAuth('/api/excel/export/inventory?format=xlsx', 'nike_inventory_export.xlsx')}
              className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Export .xlsx</span>
            </button>
            {canWrite && (
              <button
                onClick={() => setShowUploadModal(true)}
                className="px-3 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Excel/CSV</span>
              </button>
            )}
          </div>
        </header>

        {toast && (
          <div
            className={`mb-5 p-3.5 rounded-xl border text-xs font-medium ${
              toast.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {toast.msg}
          </div>
        )}

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-400">Active SKUs</div>
                <div className="text-2xl font-bold text-white mt-1">{overview.kpis.total_skus}</div>
                <div className="text-xs text-slate-500 mt-1">{overview.kpis.total_units} total units in stock</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-400">Inventory Retail Value</div>
                <div className="text-2xl font-bold text-white mt-1">
                  ${Number(overview.kpis.inventory_retail_value).toLocaleString()}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Cost basis: ${Number(overview.kpis.inventory_cost_value).toLocaleString()}
                </div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-400">D2C Revenue (30d)</div>
                <div className="text-2xl font-bold text-emerald-400 mt-1">
                  ${Number(overview.kpis.total_revenue).toLocaleString()}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {overview.kpis.total_orders} orders · {overview.kpis.total_units_sold} units
                </div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-400">Stock Alerts</div>
                <div className="text-2xl font-bold text-orange-400 mt-1">
                  {Number(overview.kpis.low_stock_count) + Number(overview.kpis.out_of_stock_count)}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {overview.kpis.out_of_stock_count} out of stock · {overview.kpis.low_stock_count} low
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-white mb-4">Inventory Valuation by Category ($)</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overview.byCategory}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="category" stroke="#94a3b8" fontSize={11} />
                      <YAxis stroke="#94a3b8" fontSize={11} />
                      <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }} />
                      <Bar dataKey="stock_value" fill="#f97316" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-white mb-4">Revenue by D2C Channel</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={overview.salesByChannel} dataKey="revenue" nameKey="channel" cx="50%" cy="50%" outerRadius={85} label>
                        {overview.salesByChannel.map((_: any, i: number) => (
                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-white mb-4">Daily Revenue Trend</h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={overview.dailySales}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }} />
                    <Line type="monotone" dataKey="revenue" stroke="#3b82f6" strokeWidth={2.5} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Low Stock Table */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-orange-400" />
                <h3 className="text-sm font-semibold text-white">Low &amp; Out-of-Stock Alerts</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400">
                    <tr>
                      <th className="px-4 py-3">SKU</th>
                      <th className="px-4 py-3">Product</th>
                      <th className="px-4 py-3">Warehouse</th>
                      <th className="px-4 py-3">Stock</th>
                      <th className="px-4 py-3">Reorder Pt</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {overview.lowStockItems.map((item: any) => (
                      <tr key={item.sku}>
                        <td className="px-4 py-2.5 font-mono text-orange-300">{item.sku}</td>
                        <td className="px-4 py-2.5 text-white">{item.name}</td>
                        <td className="px-4 py-2.5 text-slate-400">{item.warehouse}</td>
                        <td className="px-4 py-2.5 font-semibold text-white">{item.stock_quantity}</td>
                        <td className="px-4 py-2.5 text-slate-400">{item.reorder_point}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                              item.status === 'out_of_stock'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {item.status.replace('_', ' ')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* INVENTORY TAB */}
        {activeTab === 'inventory' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="flex items-center gap-3 flex-1 min-w-[240px]">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by SKU or product name..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-xs text-white"
                  />
                </div>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                >
                  <option value="all">All Categories</option>
                  <option value="Footwear">Footwear</option>
                  <option value="Apparel">Apparel</option>
                  <option value="Accessories">Accessories</option>
                  <option value="Equipment">Equipment</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => downloadWithAuth('/api/excel/export/sales?format=csv', 'nike_sales_export.csv')}
                  className="px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-blue-400" />
                  <span>Sales CSV</span>
                </button>
                {canWrite && (
                  <button
                    onClick={() => setShowAddModal(true)}
                    className="px-3 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Product</span>
                  </button>
                )}
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400 uppercase">
                    <tr>
                      <th className="px-4 py-3">SKU</th>
                      <th className="px-4 py-3">Product Name</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Price</th>
                      <th className="px-4 py-3">Stock</th>
                      <th className="px-4 py-3">Warehouse</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {filteredProducts.map((p) => (
                      <tr key={p.sku} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono text-orange-300">{p.sku}</td>
                        <td className="px-4 py-3 font-medium text-white">{p.name}</td>
                        <td className="px-4 py-3 text-slate-300">{p.category}</td>
                        <td className="px-4 py-3 text-slate-200">${p.price.toFixed(2)}</td>
                        <td className="px-4 py-3 font-semibold text-white">{p.stock_quantity}</td>
                        <td className="px-4 py-3 text-slate-400">{p.warehouse}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                              p.status === 'active'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : p.status === 'low_stock'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-red-500/20 text-red-300'
                            }`}
                          >
                            {p.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          {canWrite && (
                            <>
                              <button
                                onClick={() => handleAdjustStock(p.sku, 10)}
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 cursor-pointer"
                              >
                                +10
                              </button>
                              <button
                                onClick={() => handleAdjustStock(p.sku, -5)}
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 cursor-pointer"
                              >
                                -5
                              </button>
                            </>
                          )}
                          {canDelete && (
                            <button
                              onClick={() => handleDeleteProduct(p.sku)}
                              className="p-1.5 rounded bg-red-500/15 hover:bg-red-500/30 text-red-400 cursor-pointer inline-flex items-center"
                              title="Delete Product (Admin Only)"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* PROMPT CENTER TAB */}
        {activeTab === 'prompt' && (
          <PromptCenter onDataMutated={loadData} onOpenUploadModal={() => setShowUploadModal(true)} />
        )}

        {/* AGENT & MCP TAB */}
        {activeTab === 'agent' && <AgentMcpPortal onDataMutated={loadData} />}

        {/* RBAC & AUDIT LOGS TAB */}
        {activeTab === 'rbac' && (
          <div className="space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-white mb-3">RBAC Roles &amp; Permissions Matrix</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Actor Type</th>
                      <th className="px-4 py-2.5">Role</th>
                      <th className="px-4 py-2.5">Granted Scopes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    <tr>
                      <td className="px-4 py-2.5">Human</td>
                      <td className="px-4 py-2.5 text-orange-400 font-semibold">admin</td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">* (Full Access + Delete + RBAC)</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">Human</td>
                      <td className="px-4 py-2.5 text-blue-400 font-semibold">inventory_manager</td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">
                        catalog:read, catalog:write, inventory:read, inventory:write, excel:upload/download, prompt:execute
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">Human</td>
                      <td className="px-4 py-2.5 text-emerald-400 font-semibold">analyst</td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">
                        catalog:read, inventory:read, sales:read, excel:download, prompt:read
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">AI Agent</td>
                      <td className="px-4 py-2.5 text-emerald-400 font-semibold">agent_readonly</td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">catalog:read, inventory:read, sales:read</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">AI Agent</td>
                      <td className="px-4 py-2.5 text-blue-400 font-semibold">agent_manager</td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">
                        catalog:read/write, inventory:read/write, sales:read, prompt:execute
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">AI Agent</td>
                      <td className="px-4 py-2.5 text-orange-400 font-semibold">agent_admin</td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">* (Full Agent &amp; MCP Access)</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800">
                <h3 className="text-sm font-semibold text-white">Recent Audit Logs (Human &amp; AI Agent Actions)</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Time</th>
                      <th className="px-4 py-2.5">Actor</th>
                      <th className="px-4 py-2.5">Role</th>
                      <th className="px-4 py-2.5">Action</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-4 py-2 text-slate-400 whitespace-nowrap">{log.created_at}</td>
                        <td className="px-4 py-2 text-white">
                          <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-800 mr-1.5">
                            {log.actor_type}
                          </span>
                          {log.actor_id}
                        </td>
                        <td className="px-4 py-2 text-slate-300">{log.actor_role}</td>
                        <td className="px-4 py-2 font-mono text-orange-300">{log.action}</td>
                        <td className="px-4 py-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] uppercase font-semibold ${
                              log.status === 'success'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-red-500/20 text-red-300'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-slate-400 max-w-xs truncate">{log.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Add Product Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateProduct}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-md space-y-4"
          >
            <h3 className="text-base font-bold text-white">Add Nike Product</h3>
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="SKU (e.g. NKE-NEW-01)"
                value={newProduct.sku}
                onChange={(e) => setNewProduct({ ...newProduct, sku: e.target.value })}
                className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
              />
              <select
                value={newProduct.category}
                onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })}
                className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
              >
                <option value="Footwear">Footwear</option>
                <option value="Apparel">Apparel</option>
                <option value="Accessories">Accessories</option>
                <option value="Equipment">Equipment</option>
              </select>
            </div>
            <input
              required
              placeholder="Product Name"
              value={newProduct.name}
              onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
            />
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[10px] text-slate-400">Price ($)</label>
                <input
                  type="number"
                  required
                  value={newProduct.price}
                  onChange={(e) => setNewProduct({ ...newProduct, price: Number(e.target.value) })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">Stock</label>
                <input
                  type="number"
                  required
                  value={newProduct.stock_quantity}
                  onChange={(e) => setNewProduct({ ...newProduct, stock_quantity: Number(e.target.value) })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">Warehouse</label>
                <input
                  value={newProduct.warehouse}
                  onChange={(e) => setNewProduct({ ...newProduct, warehouse: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-orange-500 text-xs font-semibold text-white cursor-pointer"
              >
                Save Product
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Excel/CSV Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleExcelUpload}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-md space-y-4"
          >
            <h3 className="text-base font-bold text-white">Upload Inventory or Sales (.xlsx / .csv)</h3>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Dataset Type</label>
              <select
                value={uploadType}
                onChange={(e) => setUploadType(e.target.value as 'inventory' | 'sales')}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
              >
                <option value="inventory">Inventory Catalog (Bulk Upsert)</option>
                <option value="sales">Sales Orders</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Select .xlsx or .csv file</label>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                required
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-800 file:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-orange-500 text-xs font-semibold text-white cursor-pointer"
              >
                Upload &amp; Process
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default App;
