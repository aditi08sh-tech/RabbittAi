export type HumanRole = 'admin' | 'inventory_manager' | 'analyst';

export interface User {
  id: number;
  email: string;
  name: string;
  role: HumanRole;
  scopes: string[];
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  brand: string;
  category: string;
  sub_category: string;
  price: number;
  cost: number;
  stock_quantity: number;
  reorder_point: number;
  warehouse: string;
  status: 'active' | 'low_stock' | 'out_of_stock' | 'discontinued';
  size_range: string;
  colorway: string;
  updated_at: string;
}

export interface Sale {
  id: number;
  order_id: string;
  sku: string;
  product_name: string;
  category: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  channel: string;
  region: string;
  sale_date: string;
}

export interface AuditLog {
  id: number;
  actor_type: 'human' | 'agent' | 'system';
  actor_id: string;
  actor_role: string;
  action: string;
  resource: string;
  details: string | null;
  status: 'success' | 'denied' | 'error';
  created_at: string;
}

const API_BASE = import.meta.env.VITE_API_URL || '';
const MCP_BASE = import.meta.env.VITE_MCP_URL || '';

export function getToken(): string | null {
  return localStorage.getItem('nike_admin_token');
}

export async function apiFetch<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function downloadWithAuth(path: string, filename: string): Promise<void> {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function callMcpEndpoint<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${MCP_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    },
  });
  const data = await res.json().catch(() => ({}));
  return data as T;
}
