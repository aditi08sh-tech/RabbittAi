import React, { useState, useEffect } from 'react';
import { Bot, KeyRound, Server, Play, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { callMcpEndpoint } from '../api';

const AGENT_PRESETS = [
  {
    id: 'agent-viewer-01',
    key: 'nke_agent_view_secret_2026',
    role: 'agent_readonly',
    desc: 'Read-only catalog/inventory/sales (writes & deletes blocked)',
  },
  {
    id: 'agent-manager-01',
    key: 'nke_agent_mgr_secret_2026',
    role: 'agent_manager',
    desc: 'Read + Write inventory/products + Prompt (delete blocked)',
  },
  {
    id: 'agent-admin-01',
    key: 'nke_agent_adm_secret_2026',
    role: 'agent_admin',
    desc: 'Full admin agent access (*)',
  },
];

export const AgentMcpPortal: React.FC<{ onDataMutated: () => void }> = ({ onDataMutated }) => {
  const [agentId, setAgentId] = useState('agent-viewer-01');
  const [apiKey, setApiKey] = useState('nke_agent_view_secret_2026');
  const [agentToken, setAgentToken] = useState<string | null>(null);
  const [agentInfo, setAgentInfo] = useState<Record<string, unknown> | null>(null);
  const [jsonOutput, setJsonOutput] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [mcpTool, setMcpTool] = useState('get_low_stock_alerts');
  const [mcpArgsText, setMcpArgsText] = useState('{}');

  useEffect(() => {
    fetch('/api/agent/manifest')
      .then((r) => r.json())
      .then((d) => setJsonOutput(JSON.stringify(d, null, 2)))
      .catch(() => {});
  }, []);

  const handleAgentLogin = async () => {
    setStatusMsg(null);
    const res = await fetch('/api/agent/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent_id: agentId, api_key: apiKey }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg({ ok: false, text: data.message || 'Agent login failed' });
      return;
    }
    setAgentToken(data.token);
    setAgentInfo(data.agent);
    setStatusMsg({ ok: true, text: `Authenticated as ${data.agent.agent_id} (${data.agent.role})` });
    setJsonOutput(JSON.stringify(data, null, 2));
  };

  const queryAgentJson = async (endpoint: string) => {
    if (!agentToken && endpoint !== '/api/agent/manifest') {
      setStatusMsg({ ok: false, text: 'Authenticate an Agent first to obtain an Agent JWT.' });
      return;
    }
    const res = await fetch(endpoint, {
      headers: agentToken ? { Authorization: `Bearer ${agentToken}` } : {},
    });
    const data = await res.json();
    setStatusMsg({ ok: res.ok, text: `GET ${endpoint} -> HTTP ${res.status}` });
    setJsonOutput(JSON.stringify(data, null, 2));
  };

  const runMcpTool = async () => {
    if (!agentToken) {
      setStatusMsg({ ok: false, text: 'Authenticate an Agent first so MCP enforces that agent’s RBAC role.' });
      return;
    }
    let parsedArgs = {};
    try {
      parsedArgs = JSON.parse(mcpArgsText || '{}');
    } catch {
      setStatusMsg({ ok: false, text: 'Invalid JSON in MCP Tool Arguments.' });
      return;
    }

    const data = await callMcpEndpoint<{ tool?: string; isError?: boolean; result?: unknown }>('/mcp/call', {
      method: 'POST',
      headers: { Authorization: `Bearer ${agentToken}` },
      body: JSON.stringify({ tool: mcpTool, arguments: parsedArgs }),
    });

    const isErr = Boolean(data.isError || (data as Record<string, unknown>).error);
    setStatusMsg({
      ok: !isErr,
      text: isErr ? `MCP Tool '${mcpTool}' blocked or returned error` : `MCP Tool '${mcpTool}' executed successfully`,
    });
    setJsonOutput(JSON.stringify(data, null, 2));
    if (!isErr && (mcpTool === 'update_inventory' || mcpTool === 'create_product' || mcpTool === 'delete_product')) {
      onDataMutated();
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Agent Login & RBAC Card */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-orange-400" />
            <h2 className="text-base font-semibold text-white">1. Agent Login &amp; RBAC Token</h2>
          </div>

          <div className="grid grid-cols-1 gap-2">
            {AGENT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setAgentId(p.id);
                  setApiKey(p.key);
                }}
                className={`text-left p-2.5 rounded-lg border transition cursor-pointer ${
                  agentId === p.id
                    ? 'bg-orange-500/10 border-orange-500/40'
                    : 'bg-slate-950 border-slate-800 hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">{p.id}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-orange-300">{p.role}</span>
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">{p.desc}</div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              placeholder="agent_id"
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
            />
            <input
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="api_key"
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
            />
          </div>

          <button
            onClick={handleAgentLogin}
            className="w-full bg-orange-500 hover:bg-orange-600 text-white py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>Authenticate Agent &amp; Issue JWT</span>
          </button>

          {agentInfo && (
            <div className="text-xs p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
              Active Agent: <strong className="text-white">{String(agentInfo.agent_id)}</strong> | Role:{' '}
              <strong className="text-orange-400">{String(agentInfo.role)}</strong>
            </div>
          )}

          <div className="pt-2 border-t border-slate-800">
            <div className="text-xs font-medium text-slate-400 mb-2">Query Agentic JSON Endpoints:</div>
            <div className="flex flex-wrap gap-2">
              {['/api/agent/manifest', '/api/agent/catalog', '/api/agent/inventory', '/api/agent/sales'].map((ep) => (
                <button
                  key={ep}
                  onClick={() => queryAgentJson(ep)}
                  className="text-[11px] px-2.5 py-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 cursor-pointer"
                >
                  GET {ep.replace('/api/agent', '')}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* MCP Tool Runner Card */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-blue-400" />
            <h2 className="text-base font-semibold text-white">2. MCP Server Tool Runner (Port 4100)</h2>
          </div>
          <p className="text-xs text-slate-400">
            Invoke MCP tools using the authenticated Agent JWT above. Try calling <code className="text-slate-200">update_inventory</code> or{' '}
            <code className="text-slate-200">delete_product</code> as <code className="text-orange-300">agent-viewer-01</code> to verify strict RBAC blocking.
          </p>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Select MCP Tool</label>
            <select
              value={mcpTool}
              onChange={(e) => {
                const t = e.target.value;
                setMcpTool(t);
                if (t === 'get_product_by_sku') setMcpArgsText('{"sku": "NKE-AF1-001"}');
                else if (t === 'update_inventory') setMcpArgsText('{"sku": "NKE-AJ1-003", "delta": 10}');
                else if (t === 'create_product')
                  setMcpArgsText('{"sku": "NKE-MCP-99", "name": "Nike MCP Test Shoe", "category": "Footwear", "price": 155, "stock_quantity": 20}');
                else if (t === 'delete_product') setMcpArgsText('{"sku": "NKE-MCP-99"}');
                else if (t === 'execute_prompt_command') setMcpArgsText('{"prompt": "Show low stock products"}');
                else setMcpArgsText('{}');
              }}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
            >
              <option value="list_products">list_products (catalog:read)</option>
              <option value="get_product_by_sku">get_product_by_sku (catalog:read)</option>
              <option value="get_low_stock_alerts">get_low_stock_alerts (inventory:read)</option>
              <option value="get_sales_summary">get_sales_summary (sales:read)</option>
              <option value="update_inventory">update_inventory (inventory:write)</option>
              <option value="create_product">create_product (catalog:write)</option>
              <option value="delete_product">delete_product (catalog:delete - admin only)</option>
              <option value="execute_prompt_command">execute_prompt_command (prompt:execute)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Tool Arguments (JSON)</label>
            <textarea
              rows={4}
              value={mcpArgsText}
              onChange={(e) => setMcpArgsText(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-200"
            />
          </div>

          <button
            onClick={runMcpTool}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>Execute MCP Tool</span>
          </button>
        </div>
      </div>

      {/* Status & JSON Response Viewer */}
      {statusMsg && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-2.5 text-xs ${
            statusMsg.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {statusMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <ShieldAlert className="w-4 h-4 shrink-0" />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
        <div className="text-xs font-semibold text-slate-400 mb-2">Live JSON Response</div>
        <pre className="text-xs font-mono text-emerald-300/90 bg-slate-950 p-4 rounded-lg overflow-x-auto max-h-96">
          {jsonOutput || '// Authenticate an agent or query an endpoint to inspect JSON output'}
        </pre>
      </div>
    </div>
  );
};
