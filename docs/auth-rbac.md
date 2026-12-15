# Authentication & Role-Based Access Control (RBAC)

All human admins and AI agents authenticate via JWT Bearer tokens. Every endpoint and MCP tool enforces granular scope checks via `requireScope(scope)` in `backend/src/middleware/auth.ts`. Denied requests return HTTP `403 Forbidden` and are recorded in `audit_logs`.

## 1. Human Roles & Permissions

| Role | Demo Email | Password | Granted Scopes | Restrictions |
| :--- | :--- | :--- | :--- | :--- |
| `admin` | `admin@nike-admin.com` | `Admin@123` | `*` (All scopes) | None |
| `inventory_manager` | `manager@nike-admin.com` | `Manager@123` | `catalog:read/write`, `inventory:read/write`, `sales:read/write`, `excel:upload/download`, `prompt:execute`, `audit:read` | Cannot delete products (`catalog:delete`) or manage users |
| `analyst` | `analyst@nike-admin.com` | `Analyst@123` | `catalog:read`, `inventory:read`, `sales:read`, `excel:download`, `prompt:read`, `audit:read` | Read-only; cannot mutate data, upload Excel, or run mutating prompts |

## 2. AI Agent Login & Token Flow

1. An AI agent (or the MCP Server on its behalf) sends `POST /api/agent/auth/login` with `agent_id` and `api_key`.
2. The backend verifies the `api_key` against the bcrypt hash in the `agents` table and ensures `is_active = 1`.
3. The backend issues a signed **Agent JWT** (`AGENT_JWT_SECRET`, 12h TTL) embedding `type: 'agent'`, `role`, and `scopes`.
4. Subsequent requests to `/api/agent/*` or `/api/prompt/execute` must include `Authorization: Bearer <agent_jwt>`.

### Seeded Agent Accounts

| Agent ID | API Key | Role | Granted Scopes |
| :--- | :--- | :--- | :--- |
| `agent-viewer-01` | `nke_agent_view_secret_2026` | `agent_readonly` | `catalog:read`, `inventory:read`, `sales:read`, `excel:download` |
| `agent-manager-01` | `nke_agent_mgr_secret_2026` | `agent_manager` | `catalog:read/write`, `inventory:read/write`, `sales:read`, `prompt:execute` |
| `agent-admin-01` | `nke_agent_adm_secret_2026` | `agent_admin` | `*` (Full access including `catalog:delete`) |

## 3. MCP Server Authentication

- In **stdio mode** (`mcp.json`), the MCP server reads `MCP_AGENT_ID` and `MCP_AGENT_API_KEY` from environment variables, authenticates with `/api/agent/auth/login`, and caches the Agent JWT.
- In **HTTP+SSE mode** (`POST /mcp/call` or `GET /sse`), callers may pass their own `Authorization: Bearer <agent_jwt>` header, which the MCP server forwards to the backend so per-agent RBAC is strictly enforced.
