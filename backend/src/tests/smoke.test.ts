import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const API = 'http://127.0.0.1:4000';
const MCP = 'http://127.0.0.1:4100';

async function req(url: string, options: RequestInit = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, ok: res.ok, json };
}

async function runTests() {
  console.log('Running end-to-end smoke tests...');

  // 1. Health check
  const health = await req(`${API}/health`);
  assert.equal(health.status, 200);
  assert.equal(health.json.status, 'ok');

  // 2. Human Login (Admin & Analyst)
  const adminLogin = await req(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@nike-admin.com', password: 'Admin@123' }),
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.json.token;

  const analystLogin = await req(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'analyst@nike-admin.com', password: 'Analyst@123' }),
  });
  assert.equal(analystLogin.status, 200);
  const analystToken = analystLogin.json.token;

  // 3. Human RBAC: Analyst blocked from creating product (403)
  const analystCreate = await req(`${API}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${analystToken}` },
    body: JSON.stringify({ sku: 'NKE-BLK-99', name: 'Blocked Shoe', category: 'Footwear', price: 100 }),
  });
  assert.equal(analystCreate.status, 403);

  // 4. Prompt CRUD & Dashboard
  const promptCreate = await req(`${API}/api/prompt/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ prompt: 'Add Nike Smoke Test Runner SKU NKE-SMK-99 in Footwear for $150 with 30 stock' }),
  });
  assert.equal(promptCreate.status, 201);
  assert.equal(promptCreate.json.intent, 'create');

  const promptDashboard = await req(`${API}/api/prompt/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${analystToken}` },
    body: JSON.stringify({ prompt: 'Generate sales and revenue overview dashboard' }),
  });
  assert.equal(promptDashboard.status, 200);
  assert.equal(promptDashboard.json.intent, 'dashboard');
  assert.ok(promptDashboard.json.dashboard.charts.length >= 2);

  const promptDelete = await req(`${API}/api/prompt/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ prompt: 'Delete product NKE-SMK-99' }),
  });
  assert.equal(promptDelete.status, 200);
  assert.equal(promptDelete.json.intent, 'delete');

  // 5. Excel Export & Upload
  const exportRes = await fetch(`${API}/api/excel/export/inventory?format=xlsx`, {
    headers: { Authorization: `Bearer ${analystToken}` },
  });
  assert.equal(exportRes.status, 200);

  const samplePath = path.resolve(process.cwd(), '../sample-data/nike_inventory_sample.xlsx');
  const fileBytes = fs.readFileSync(samplePath);
  const fd = new FormData();
  fd.append('file', new Blob([fileBytes]), 'nike_inventory_sample.xlsx');
  const uploadRes = await fetch(`${API}/api/excel/upload?type=inventory`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: fd,
  });
  assert.equal(uploadRes.status, 200);
  const uploadJson = (await uploadRes.json()) as any;
  assert.equal(uploadJson.success, true);

  // 6. Agent Auth & JSON Serving & RBAC
  const viewerLogin = await req(`${API}/api/agent/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ agent_id: 'agent-viewer-01', api_key: 'nke_agent_view_secret_2026' }),
  });
  assert.equal(viewerLogin.status, 200);
  const viewerToken = viewerLogin.json.token;

  const agentCatalog = await req(`${API}/api/agent/catalog`, {
    headers: { Authorization: `Bearer ${viewerToken}` },
  });
  assert.equal(agentCatalog.status, 200);
  assert.ok(agentCatalog.json.items.length >= 20);

  // Read-only agent blocked from inventory write (403)
  const viewerAdjust = await req(`${API}/api/agent/inventory/adjust`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewerToken}` },
    body: JSON.stringify({ sku: 'NKE-AF1-001', delta: 5 }),
  });
  assert.equal(viewerAdjust.status, 403);

  // 7. MCP Server Tool Listing & RBAC-enforced Tool Call
  const mcpTools = await req(`${MCP}/mcp/tools`);
  assert.equal(mcpTools.status, 200);
  assert.ok(mcpTools.json.tools.length >= 8);

  const mcpReadCall = await req(`${MCP}/mcp/call`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewerToken}` },
    body: JSON.stringify({ tool: 'get_low_stock_alerts', arguments: {} }),
  });
  assert.equal(mcpReadCall.status, 200);
  assert.equal(mcpReadCall.json.isError, false);

  const mcpBlockedCall = await req(`${MCP}/mcp/call`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewerToken}` },
    body: JSON.stringify({ tool: 'delete_product', arguments: { sku: 'NKE-AF1-001' } }),
  });
  assert.equal(mcpBlockedCall.status, 403);
  assert.equal(mcpBlockedCall.json.isError, true);

  console.log('ALL SMOKE TESTS PASSED SUCCESSFULLY!');
}

runTests().catch((err) => {
  console.error('Smoke test failed:', err);
  process.exit(1);
});
