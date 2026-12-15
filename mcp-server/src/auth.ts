import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

export const mcpConfig = {
  port: parseInt(process.env.MCP_PORT || '4100', 10),
  transport: process.env.MCP_TRANSPORT || 'http',
  backendUrl: (process.env.BACKEND_API_URL || 'http://localhost:4000').replace(/\/$/, ''),
  agentId: process.env.MCP_AGENT_ID || 'agent-manager-01',
  agentApiKey: process.env.MCP_AGENT_API_KEY || 'nke_agent_mgr_secret_2026',
};

let cachedAgentToken: string | null = null;
let cachedAgentRole: string | null = null;

export async function getAgentToken(overrideToken?: string): Promise<string> {
  if (overrideToken) return overrideToken;
  if (cachedAgentToken) return cachedAgentToken;

  const res = await fetch(`${mcpConfig.backendUrl}/api/agent/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      agent_id: mcpConfig.agentId,
      api_key: mcpConfig.agentApiKey,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`MCP Agent authentication failed (${res.status}): ${text}`);
  }

  const data = (await res.json()) as { token: string; agent: { role: string } };
  cachedAgentToken = data.token;
  cachedAgentRole = data.agent.role;
  return cachedAgentToken;
}

export function clearCachedToken(): void {
  cachedAgentToken = null;
}

export async function callBackendApi(
  endpoint: string,
  options: { method?: string; body?: unknown; token?: string } = {}
): Promise<{ status: number; ok: boolean; data: unknown }> {
  const token = await getAgentToken(options.token);
  const res = await fetch(`${mcpConfig.backendUrl}${endpoint}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  // If token expired, refresh once when using default credentials
  if (res.status === 401 && !options.token) {
    clearCachedToken();
    const freshToken = await getAgentToken();
    const retry = await fetch(`${mcpConfig.backendUrl}${endpoint}`, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshToken}`,
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const retryData = await retry.json();
    return { status: retry.status, ok: retry.ok, data: retryData };
  }

  const data = await res.json();
  return { status: res.status, ok: res.ok, data };
}

export function getCachedRole(): string {
  return cachedAgentRole || 'unauthenticated';
}
