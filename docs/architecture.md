# System Architecture

The **Nike D2C Agentic E-Commerce Admin & Inventory Management System** separates human administration, prompt-driven operations, machine-readable agent JSON serving, and Model Context Protocol (MCP) tool execution behind a unified RBAC & Audit layer.

```mermaid
flowchart TB
    subgraph Clients["Clients & Consumers"]
        H["Human Admin / Manager / Analyst<br/>(React + Vite Admin UI :5173)"]
        A["External AI Agents<br/>(REST / JSON Consumers)"]
        M["MCP Clients<br/>(Claude, Cursor, Antigravity)"]
    end

    subgraph MCP["MCP Server (:4100 / stdio)"]
        MA["Agent Auth & Token Cache<br/>(mcp-server/src/auth.ts)"]
        MT["MCP Tools<br/>(list_products, update_inventory,<br/>create_product, delete_product,<br/>execute_prompt_command)"]
    end

    subgraph Backend["Backend API Server (:4000)"]
        RBAC["JWT & RBAC Middleware<br/>(Human Roles + Agent Scopes)"]
        CRUD["Inventory & Sales REST API"]
        XLS["Excel Handler (.xlsx / .csv)"]
        PRM["Prompt Engine<br/>(CRUD + Exports + Dashboards)"]
        AGJ["Agentic JSON Portal<br/>(/api/agent/*)"]
        AUD["Audit Logger"]
    end

    subgraph DB["Persistence Layer"]
        SQL["SQLite Database (inventory.db)<br/>users | agents | products | sales | audit_logs"]
    end

    H -->|Bearer Human JWT| RBAC
    A -->|Bearer Agent JWT| RBAC
    M -->|stdio / SSE| MT
    MT --> MA
    MA -->|Bearer Agent JWT| RBAC

    RBAC --> CRUD
    RBAC --> XLS
    RBAC --> PRM
    RBAC --> AGJ

    CRUD --> SQL
    XLS --> SQL
    PRM --> SQL
    AGJ --> SQL
    RBAC --> AUD
    AUD --> SQL
```

## Component Responsibilities
1. **Frontend (`frontend/`)**: Admin-only React + Tailwind + Recharts UI with RBAC-aware controls, Excel upload/download, Prompt Command Center, and Agent/MCP Inspector.
2. **Backend (`backend/`)**: Express + TypeScript API backed by SQLite (`sql.js`), providing Human/Agent JWT authentication, strict scope-based RBAC, `.xlsx`/`.csv` bulk upsert & export, natural-language Prompt Engine, and `/api/agent/*` JSON serving.
3. **MCP Server (`mcp-server/`)**: Official `@modelcontextprotocol/sdk` server supporting both `stdio` and `HTTP+SSE` transports, authenticating via Agent JWT and forwarding every tool call through Backend RBAC.
