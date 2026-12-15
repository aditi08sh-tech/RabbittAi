import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, Sparkles } from 'lucide-react';
import { apiFetch, User } from '../api';

interface LoginViewProps {
  onLogin: (token: string, user: User) => void;
}

const DEMO_USERS = [
  { label: 'Super Admin', email: 'admin@nike-admin.com', pass: 'Admin@123', badge: 'Full CRUD + Delete + RBAC' },
  { label: 'Inventory Manager', email: 'manager@nike-admin.com', pass: 'Manager@123', badge: 'CRUD + Excel (No Delete)' },
  { label: 'Data Analyst', email: 'analyst@nike-admin.com', pass: 'Analyst@123', badge: 'Read-Only + Dashboards' },
];

export const LoginView: React.FC<LoginViewProps> = ({ onLogin }) => {
  const [email, setEmail] = useState('admin@nike-admin.com');
  const [password, setPassword] = useState('Admin@123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      localStorage.setItem('nike_admin_token', res.token);
      onLogin(res.token, res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-orange-400">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">Nike D2C Admin Portal</h1>
            <p className="text-xs text-slate-400">Agentic Inventory &amp; MCP Management System</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Admin Email</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-2.5 text-sm text-white focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-2.5 text-sm text-white focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold py-2.5 rounded-lg text-sm transition cursor-pointer"
          >
            {loading ? 'Signing in...' : 'Sign In to Admin Console'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-800">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-3">
            <Sparkles className="w-3.5 h-3.5 text-orange-400" />
            <span>Quick-Fill RBAC Demo Credentials</span>
          </div>
          <div className="space-y-2">
            {DEMO_USERS.map((u) => (
              <button
                key={u.email}
                type="button"
                onClick={() => {
                  setEmail(u.email);
                  setPassword(u.pass);
                }}
                className="w-full text-left px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800/80 border border-slate-800 transition flex items-center justify-between cursor-pointer"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-200">{u.label}</div>
                  <div className="text-[11px] text-slate-500">{u.email}</div>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                  {u.badge}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
