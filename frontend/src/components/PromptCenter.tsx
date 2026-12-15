import React, { useState } from 'react';
import {
  Sparkles,
  Send,
  BarChart3,
  Download,
  Upload,
  AlertCircle,
  CheckCircle2,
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
import { apiFetch, downloadWithAuth } from '../api';

interface PromptCenterProps {
  onDataMutated: () => void;
  onOpenUploadModal: () => void;
}

interface ChartSpec {
  id: string;
  title: string;
  chartType: 'bar' | 'pie' | 'line';
  xKey: string;
  yKey: string;
  data: Record<string, unknown>[];
}

interface PromptResponse {
  intent: string;
  message: string;
  rows?: Record<string, unknown>[];
  product?: Record<string, unknown>;
  download?: { url: string; filename: string };
  dashboard?: {
    title: string;
    kpis: { label: string; value: string; subtext: string }[];
    charts: ChartSpec[];
    table?: { title: string; columns: string[]; rows: Record<string, unknown>[] };
  };
}

const COLORS = ['#f97316', '#3b82f6', '#10b981', '#a855f7', '#eab308'];

const EXAMPLE_PROMPTS = [
  'Generate sales and revenue overview dashboard',
  'Generate inventory and warehouse stock dashboard',
  'Show low stock products',
  'Add Nike ZoomX Invincible 3 in Footwear for $180 with 40 stock',
  'Update stock of NKE-AF1-001 to 175',
  'Export inventory as Excel',
  'Download sales report as CSV',
  'Delete product NKE-ZOOM-001',
];

export const PromptCenter: React.FC<PromptCenterProps> = ({ onDataMutated, onOpenUploadModal }) => {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PromptResponse | null>(null);

  const runPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<PromptResponse>('/api/prompt/execute', {
        method: 'POST',
        body: JSON.stringify({ prompt: trimmed }),
      });
      setResult(res);

      if (res.intent === 'create' || res.intent === 'update' || res.intent === 'delete') {
        onDataMutated();
      }
      if (res.intent === 'export' && res.download) {
        await downloadWithAuth(res.download.url, res.download.filename);
      }
      if (res.intent === 'upload_trigger') {
        onOpenUploadModal();
      }
    } catch (err) {
      setError((err as Error).message);
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Prompt Input Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6">
        <div className="flex items-center gap-2 mb-3">
          <Sparkles className="w-5 h-5 text-orange-400" />
          <h2 className="text-lg font-semibold text-white">Prompt-Ready Command &amp; Dashboard Engine</h2>
        </div>
        <p className="text-xs text-slate-400 mb-4">
          Execute natural-language CRUD, trigger Excel/CSV exports &amp; uploads, or generate live analytics dashboards. All actions enforce your RBAC permissions.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runPrompt(prompt);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder='Try: "Generate sales and revenue overview dashboard" or "Add Nike VaporMax in Footwear for $210 with 30 stock"'
            className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-orange-500"
          />
          <button
            type="submit"
            disabled={loading}
            className="bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white px-5 py-3 rounded-lg text-sm font-semibold flex items-center gap-2 transition cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>{loading ? 'Running...' : 'Execute'}</span>
          </button>
        </form>

        <div className="mt-4 flex flex-wrap gap-2">
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setPrompt(ex);
                runPrompt(ex);
              }}
              className="text-xs px-3 py-1.5 rounded-full bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 transition cursor-pointer"
            >
              {ex}
            </button>
          ))}
        </div>
      </div>

      {/* Error Banner (e.g. RBAC 403) */}
      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-3 text-red-300 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Execution Blocked / Error</div>
            <div className="text-xs text-red-200/90 mt-0.5">{error}</div>
          </div>
        </div>
      )}

      {/* Result Banner */}
      {result && (
        <div className="space-y-6">
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-emerald-300 text-sm">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>{result.message}</span>
            </div>
            <span className="text-[11px] uppercase tracking-wider px-2.5 py-0.5 rounded bg-emerald-500/20 font-semibold">
              intent: {result.intent}
            </span>
          </div>

          {/* Export Action */}
          {result.download && (
            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm text-slate-200">
                <Download className="w-4 h-4 text-orange-400" />
                <span>File: {result.download.filename}</span>
              </div>
              <button
                onClick={() => downloadWithAuth(result.download!.url, result.download!.filename)}
                className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
              >
                Download Again
              </button>
            </div>
          )}

          {result.intent === 'upload_trigger' && (
            <button
              onClick={onOpenUploadModal}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-sm font-medium cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Open Excel/CSV Uploader</span>
            </button>
          )}

          {/* Single Product Create/Update Result */}
          {result.product && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 overflow-x-auto">
              <pre className="text-xs text-slate-300">{JSON.stringify(result.product, null, 2)}</pre>
            </div>
          )}

          {/* Read Query Table */}
          {result.rows && result.rows.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400 uppercase">
                    <tr>
                      {Object.keys(result.rows[0])
                        .slice(0, 8)
                        .map((col) => (
                          <th key={col} className="px-4 py-3 font-medium">
                            {col}
                          </th>
                        ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {result.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-800/40">
                        {Object.keys(result.rows![0])
                          .slice(0, 8)
                          .map((col) => (
                            <td key={col} className="px-4 py-2.5 text-slate-200 whitespace-nowrap">
                              {String(row[col] ?? '')}
                            </td>
                          ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Prompt-Generated Dashboard */}
          {result.dashboard && (
            <div className="space-y-6">
              <div className="flex items-center gap-2 text-white font-semibold">
                <BarChart3 className="w-5 h-5 text-orange-400" />
                <h3>{result.dashboard.title}</h3>
              </div>

              {/* KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {result.dashboard.kpis.map((kpi) => (
                  <div key={kpi.label} className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                    <div className="text-xs text-slate-400">{kpi.label}</div>
                    <div className="text-2xl font-bold text-white mt-1">{kpi.value}</div>
                    <div className="text-[11px] text-slate-500 mt-1">{kpi.subtext}</div>
                  </div>
                ))}
              </div>

              {/* Dynamic Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {result.dashboard.charts.map((chart) => (
                  <div key={chart.id} className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                    <h4 className="text-sm font-semibold text-slate-200 mb-4">{chart.title}</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        {chart.chartType === 'bar' ? (
                          <BarChart data={chart.data}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                            <XAxis dataKey={chart.xKey} stroke="#94a3b8" fontSize={11} />
                            <YAxis stroke="#94a3b8" fontSize={11} />
                            <Tooltip
                              contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#f8fafc' }}
                            />
                            <Bar dataKey={chart.yKey} fill="#f97316" radius={[6, 6, 0, 0]} />
                          </BarChart>
                        ) : chart.chartType === 'pie' ? (
                          <PieChart>
                            <Pie
                              data={chart.data}
                              dataKey={chart.yKey}
                              nameKey={chart.xKey}
                              cx="50%"
                              cy="50%"
                              outerRadius={85}
                              label
                            >
                              {chart.data.map((_, i) => (
                                <Cell key={i} fill={COLORS[i % COLORS.length]} />
                              ))}
                            </Pie>
                            <Tooltip
                              contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#f8fafc' }}
                            />
                          </PieChart>
                        ) : (
                          <LineChart data={chart.data}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                            <XAxis dataKey={chart.xKey} stroke="#94a3b8" fontSize={11} />
                            <YAxis stroke="#94a3b8" fontSize={11} />
                            <Tooltip
                              contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#f8fafc' }}
                            />
                            <Line type="monotone" dataKey={chart.yKey} stroke="#3b82f6" strokeWidth={2.5} dot={{ r: 3 }} />
                          </LineChart>
                        )}
                      </ResponsiveContainer>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
