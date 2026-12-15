import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { mcpConfig, callBackendApi, getAgentToken, getCachedRole } from './auth.js';

function createMcpServerInstance(overrideToken?: string): McpServer {
  const server = new McpServer({
    name: 'nike-d2c-inventory-mcp',
    version: '1.0.0',
  });

  server.tool(
    'list_products',
    'List Nike D2C products from the inventory catalog with optional category or status filters.',
    {
      category: z.string().optional().describe('Filter by category (Footwear, Apparel, Accessories, Equipment)'),
      status: z.string().optional().describe('Filter by status (active, low_stock, out_of_stock)'),
    },
    async ({ category, status }) => {
      const params = new URLSearchParams();
      if (category) params.set('category', category);
      if (status) params.set('status', status);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const result = await callBackendApi(`/api/agent/catalog${qs}`, { token: overrideToken });
      return {
        content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
        isError: !result.ok,
      };
    }
  );

  server.tool(
    'get_product_by_sku',
    'Retrieve detailed product and inventory information for a specific SKU.',
    {
      sku: z.string().describe('Product SKU, e.g., NKE-AF1-001'),
    },
    async ({ sku }) => {
      const result = await callBackendApi(`/api/products/${encodeURIComponent(sku)}`, { token: overrideToken });
      return {
        content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
        isError: !result.ok,
      };
    }
  );

  server.tool(
    'get_low_stock_alerts',
    'Fetch all products that are currently low on stock or out of stock.',
    {
      warehouse: z.string().optional().describe('Optional warehouse code (US-WEST-01, US-EAST-02, EU-CENTRAL-01)'),
    },
    async ({ warehouse }) => {
      const qs = warehouse ? `?warehouse=${encodeURIComponent(warehouse)}` : '';
      const result = await callBackendApi(`/api/agent/inventory${qs}`, { token: overrideToken });
      return {
        content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
        isError: !result.ok,
      };
    }
  );

  server.tool(
    'update_inventory',
    'Adjust stock quantity for a SKU by delta (+/-) or set exact quantity. Requires inventory:write RBAC scope.',
    {
      sku: z.string().describe('Product SKU, e.g., NKE-AJ1-003'),
      delta: z.number().int().optional().describe('Relative stock change, e.g., +20 or -5'),
      quantity: z.number().int().nonnegative().optional().describe('Absolute new stock quantity'),
    },
    async ({ sku, delta, quantity }) => {
      const result = await callBackendApi('/api/agent/inventory/adjust', {
        method: 'POST',
        body: { sku, delta, quantity },
        token: overrideToken,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
        isError: !result.ok,
      };
    }
  );

  server.tool(
    'create_product',
    'Add a new product to the Nike D2C catalog. Requires catalog:write RBAC scope.',
    {
      sku: z.string().describe('Unique SKU'),
      name: z.string().describe('Product name'),
      category: z.string().default('Footwear').describe('Category: Footwear, Apparel, Accessories, Equipment'),
      price: z.number().nonnegative().describe('Retail price in USD'),
      stock_quantity: z.number().int().nonnegative().default(25).describe('Initial stock quantity'),
      warehouse: z.string().default('US-WEST-01').describe('Warehouse code'),
    },
    async (args) => {
      const result = await callBackendApi('/api/agent/products', {
        method: 'POST',
        body: args,
        token: overrideToken,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
        isError: !result.ok,
      };
    }
  );

  server.tool(
    'delete_product',
    'Delete a product by SKU. Strictly requires catalog:delete RBAC scope (agent_admin only).',
    {
      sku: z.string().describe('SKU to delete'),
    },
    async ({ sku }) => {
      const result = await callBackendApi(`/api/agent/products/${encodeURIComponent(sku)}`, {
        method: 'DELETE',
        token: overrideToken,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
        isError: !result.ok,
      };
    }
  );

  server.tool(
    'get_sales_summary',
    'Get D2C sales revenue summary, channel breakdown, and recent orders.',
    {},
    async () => {
      const result = await callBackendApi('/api/agent/sales', { token: overrideToken });
      return {
        content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
        isError: !result.ok,
      };
    }
  );

  server.tool(
    'execute_prompt_command',
    'Execute a natural-language CRUD, export, or dashboard prompt against the inventory system.',
    {
      prompt: z.string().describe('Natural language prompt, e.g., "Show low stock Footwear" or "Generate sales dashboard"'),
    },
    async ({ prompt }) => {
      const result = await callBackendApi('/api/prompt/execute', {
        method: 'POST',
        body: { prompt },
        token: overrideToken,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
        isError: !result.ok,
      };
    }
  );

  return server;
}

const TOOL_CATALOG = [
  { name: 'list_products', scope: 'catalog:read', description: 'List Nike D2C products with optional category/status filters' },
  { name: 'get_product_by_sku', scope: 'catalog:read', description: 'Get product details by SKU' },
  { name: 'get_low_stock_alerts', scope: 'inventory:read', description: 'Fetch low-stock and out-of-stock alerts' },
  { name: 'update_inventory', scope: 'inventory:write', description: 'Adjust stock quantity by delta or exact value' },
  { name: 'create_product', scope: 'catalog:write', description: 'Create a new product in the catalog' },
  { name: 'delete_product', scope: 'catalog:delete', description: 'Delete a product by SKU (agent_admin only)' },
  { name: 'get_sales_summary', scope: 'sales:read', description: 'Get D2C sales summary and channel breakdown' },
  { name: 'execute_prompt_command', scope: 'prompt:execute', description: 'Execute natural-language CRUD or dashboard prompt' },
];

async function startStdio() {
  await getAgentToken();
  const server = createMcpServerInstance();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`MCP Server running in stdio mode (Agent: ${mcpConfig.agentId}, Role: ${getCachedRole()})`);
}

async function startHttp() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  const transports = new Map<string, SSEServerTransport>();

  app.get('/health', async (_req, res) => {
    let authStatus = 'ready';
    try {
      await getAgentToken();
    } catch {
      authStatus = 'backend_unreachable';
    }
    res.json({
      status: 'ok',
      service: 'nike-d2c-mcp-server',
      transport: 'http+sse',
      default_agent: mcpConfig.agentId,
      agent_role: getCachedRole(),
      auth_status: authStatus,
      tools_count: TOOL_CATALOG.length,
    });
  });

  app.get('/mcp/tools', (_req, res) => {
    res.json({
      server: 'nike-d2c-inventory-mcp',
      version: '1.0.0',
      tools: TOOL_CATALOG,
    });
  });

  // Direct HTTP Tool Invocation endpoint (with Agent Bearer Token RBAC passthrough)
  app.post('/mcp/call', async (req, res) => {
    const authHeader = req.headers.authorization;
    const overrideToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const { tool, arguments: args = {} } = req.body as { tool?: string; arguments?: Record<string, unknown> };

    if (!tool) {
      res.status(400).json({ error: 'ValidationError', message: 'Field `tool` is required.' });
      return;
    }

    try {
      let result: { status: number; ok: boolean; data: unknown };
      switch (tool) {
        case 'list_products': {
          const p = new URLSearchParams();
          if (args.category) p.set('category', String(args.category));
          if (args.status) p.set('status', String(args.status));
          const qs = p.toString() ? `?${p.toString()}` : '';
          result = await callBackendApi(`/api/agent/catalog${qs}`, { token: overrideToken });
          break;
        }
        case 'get_product_by_sku':
          result = await callBackendApi(`/api/products/${encodeURIComponent(String(args.sku || ''))}`, { token: overrideToken });
          break;
        case 'get_low_stock_alerts': {
          const qs = args.warehouse ? `?warehouse=${encodeURIComponent(String(args.warehouse))}` : '';
          result = await callBackendApi(`/api/agent/inventory${qs}`, { token: overrideToken });
          break;
        }
        case 'update_inventory':
          result = await callBackendApi('/api/agent/inventory/adjust', { method: 'POST', body: args, token: overrideToken });
          break;
        case 'create_product':
          result = await callBackendApi('/api/agent/products', { method: 'POST', body: args, token: overrideToken });
          break;
        case 'delete_product':
          result = await callBackendApi(`/api/agent/products/${encodeURIComponent(String(args.sku || ''))}`, {
            method: 'DELETE',
            token: overrideToken,
          });
          break;
        case 'get_sales_summary':
          result = await callBackendApi('/api/agent/sales', { token: overrideToken });
          break;
        case 'execute_prompt_command':
          result = await callBackendApi('/api/prompt/execute', { method: 'POST', body: args, token: overrideToken });
          break;
        default:
          res.status(404).json({ error: 'ToolNotFound', message: `Unknown MCP tool '${tool}'.` });
          return;
      }

      res.status(result.status).json({
        tool,
        isError: !result.ok,
        result: result.data,
      });
    } catch (err) {
      res.status(500).json({ error: 'McpExecutionError', message: (err as Error).message });
    }
  });

  // Standard MCP SSE Endpoint
  app.get('/sse', async (req, res) => {
    const authHeader = req.headers.authorization;
    const overrideToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const transport = new SSEServerTransport('/messages', res);
    const server = createMcpServerInstance(overrideToken);
    transports.set(transport.sessionId, transport);
    res.on('close', () => {
      transports.delete(transport.sessionId);
    });
    await server.connect(transport);
  });

  app.post('/messages', async (req, res) => {
    const sessionId = String(req.query.sessionId || '');
    const transport = transports.get(sessionId);
    if (!transport) {
      res.status(404).json({ error: 'SessionNotFound', message: 'Invalid or expired SSE sessionId.' });
      return;
    }
    await transport.handlePostMessage(req, res);
  });

  app.listen(mcpConfig.port, () => {
    console.log(`MCP Server (HTTP + SSE) running on http://localhost:${mcpConfig.port}`);
    console.log(`SSE Endpoint: http://localhost:${mcpConfig.port}/sse`);
    console.log(`Tool Inspector: http://localhost:${mcpConfig.port}/mcp/tools`);
  });
}

if (mcpConfig.transport === 'stdio') {
  startStdio().catch((err) => {
    console.error('Failed to start MCP stdio server:', err);
    process.exit(1);
  });
} else {
  startHttp().catch((err) => {
    console.error('Failed to start MCP HTTP server:', err);
    process.exit(1);
  });
}
