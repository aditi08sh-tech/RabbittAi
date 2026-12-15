# Automated Setup Prompt & Workflow

This reusable prompt and workflow template takes any **D2C Brand URL**, **Backend Setup**, and **Database/Spreadsheet Upload** and produces:
1. **The Base E-Commerce Admin & Inventory System** (with RBAC, Excel upload/download, and Prompt CRUD/Dashboards — or synced with Shopify Admin API).
2. **The Agentic JSON Version** (`/api/agent/*` + MCP Server) with Agent Authentication and strict RBAC.

---

## 1. Reusable Master Setup Prompt

Copy and customize the prompt below with any AI coding agent (e.g., Antigravity, Claude Code, Cursor):

```text
You are setting up an Agentic E-Commerce Admin & Inventory Management System for the D2C brand at:
- Brand Name: {{BRAND_NAME}} (e.g., Nike, Blackberrys)
- Brand URL: {{BRAND_URL}} (e.g., https://www.nike.com)
- Initial Catalog File: {{CATALOG_FILE_PATH}} (e.g., ./sample-data/nike_inventory_sample.xlsx)
- Target Stack: Node.js + Express + SQLite (backend/), React + Vite + Tailwind (frontend/), @modelcontextprotocol/sdk (mcp-server/)
- Optional Shopify Store: {{SHOPIFY_STORE_URL}} with {{SHOPIFY_ADMIN_ACCESS_TOKEN}}

Execute these steps in order:
1. **Ingest Brand & Catalog Data**:
   - Parse {{CATALOG_FILE_PATH}} (.xlsx/.csv) or extract product metadata (SKU, name, category, price, cost, stock_quantity, warehouse) from {{BRAND_URL}}.
   - Seed the `products` and `sales` tables in SQLite and optionally push products to {{SHOPIFY_STORE_URL}}/admin/api/2025-01/products.json if Shopify credentials are provided.
2. **Generate Base Admin & Inventory Site**:
   - Stand up the admin-only REST API (`backend/`) with Human JWT Auth + RBAC (`admin`, `inventory_manager`, `analyst`), Excel upload/download (`/api/excel/upload`, `/api/excel/export/*`), and the Prompt-Ready engine (`/api/prompt/execute`) for CRUD and dynamic Recharts dashboards.
   - Connect the React Admin UI (`frontend/`) with no public storefront.
3. **Generate Agentic JSON Site & MCP Server**:
   - Expose `/api/agent/manifest`, `/api/agent/auth/login`, `/api/agent/catalog`, `/api/agent/inventory`, `/api/agent/sales`, and RBAC-guarded mutation endpoints (`/api/agent/inventory/adjust`, `/api/agent/products`).
   - Configure `mcp-server/` with `stdio` and `HTTP+SSE` transports, wiring `list_products`, `get_low_stock_alerts`, `update_inventory`, `create_product`, `delete_product`, and `execute_prompt_command` to the backend with Agent JWT passthrough.
4. **Verify**:
   - Confirm `admin` can CRUD + delete, `analyst` is blocked from mutations (403), `agent_readonly` can read JSON but is blocked from writes (403), and MCP tools execute end-to-end.
```

---

## 2. One-Command Local Bootstrap Workflow

You can also run the automated bootstrap directly from the repository root:

```bash
# 1. Install dependencies across all 3 services
cd backend && npm install && cd ..
cd mcp-server && npm install && cd ..
cd frontend && npm install && cd ..

# 2. Seed database with brand catalog, sales, human RBAC users, and AI agents
cd backend && npm run seed -- --force && cd ..

# 3. Upload additional brand catalog (.xlsx or .csv) via API
curl -X POST http://localhost:4000/api/excel/upload?type=inventory \
  -H "Authorization: Bearer <ADMIN_JWT>" \
  -F "file=@sample-data/nike_inventory_sample.xlsx"

# 4. Verify Agentic JSON Site Manifest
curl http://localhost:4000/api/agent/manifest
```
