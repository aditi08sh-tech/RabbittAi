import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { queryOne, queryAll, execute, logAudit } from '../db/database.js';
import {
  authenticateHumanOrAgent,
  authenticateAgentOnly,
  requireScope,
  ROLE_SCOPES,
  HumanRole,
  AgentRole,
} from '../middleware/auth.js';

const router = Router();

const humanLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const agentLoginSchema = z.object({
  agent_id: z.string().min(1),
  api_key: z.string().min(1),
});

// Human Login
router.post('/auth/login', (req: Request, res: Response) => {
  const parsed = humanLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'ValidationError', details: parsed.error.flatten() });
    return;
  }

  const { email, password } = parsed.data;
  const user = queryOne<{
    id: number;
    email: string;
    name: string;
    password_hash: string;
    role: HumanRole;
  }>('SELECT * FROM users WHERE email = ?', [email]);

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    logAudit({
      actorType: 'human',
      actorId: email,
      actorRole: 'unknown',
      action: 'LOGIN_FAILED',
      resource: '/api/auth/login',
      details: 'Invalid email or password',
      status: 'denied',
    });
    res.status(401).json({ error: 'Unauthorized', message: 'Invalid email or password.' });
    return;
  }

  const scopes = ROLE_SCOPES[user.role] || [];
  const token = jwt.sign(
    {
      type: 'human',
      id: user.email,
      name: user.name,
      role: user.role,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] }
  );

  logAudit({
    actorType: 'human',
    actorId: user.email,
    actorRole: user.role,
    action: 'HUMAN_LOGIN',
    resource: '/api/auth/login',
    details: `Logged in as ${user.role}`,
  });

  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      scopes,
    },
  });
});

// Current Authenticated Actor Profile
router.get('/auth/me', authenticateHumanOrAgent, (req: Request, res: Response) => {
  res.json({ actor: req.actor });
});

// List Human Users (Admin only)
router.get('/auth/users', authenticateHumanOrAgent, requireScope('users:manage'), (_req: Request, res: Response) => {
  const users = queryAll('SELECT id, email, name, role, created_at FROM users ORDER BY id ASC');
  res.json({ users });
});

// AI Agent Login
router.post('/agent/auth/login', (req: Request, res: Response) => {
  const parsed = agentLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'ValidationError', details: parsed.error.flatten() });
    return;
  }

  const { agent_id, api_key } = parsed.data;
  const agent = queryOne<{
    id: number;
    agent_id: string;
    name: string;
    api_key_hash: string;
    role: AgentRole;
    allowed_scopes: string;
    is_active: number;
  }>('SELECT * FROM agents WHERE agent_id = ?', [agent_id]);

  if (!agent || !agent.is_active || !bcrypt.compareSync(api_key, agent.api_key_hash)) {
    logAudit({
      actorType: 'agent',
      actorId: agent_id,
      actorRole: 'unknown',
      action: 'AGENT_LOGIN_FAILED',
      resource: '/api/agent/auth/login',
      details: 'Invalid agent_id or api_key',
      status: 'denied',
    });
    res.status(401).json({ error: 'AgentUnauthorized', message: 'Invalid agent credentials or inactive agent.' });
    return;
  }

  const scopes: string[] = JSON.parse(agent.allowed_scopes);
  const token = jwt.sign(
    {
      type: 'agent',
      id: agent.agent_id,
      name: agent.name,
      role: agent.role,
      scopes,
    },
    config.agentJwtSecret,
    { expiresIn: '12h' }
  );

  execute("UPDATE agents SET last_login_at = datetime('now') WHERE agent_id = ?", [agent.agent_id]);

  logAudit({
    actorType: 'agent',
    actorId: agent.agent_id,
    actorRole: agent.role,
    action: 'AGENT_LOGIN',
    resource: '/api/agent/auth/login',
    details: `Agent authenticated with role ${agent.role}`,
  });

  res.json({
    token,
    token_type: 'Bearer',
    expires_in: '12h',
    agent: {
      agent_id: agent.agent_id,
      name: agent.name,
      role: agent.role,
      allowed_scopes: scopes,
    },
  });
});

// Verify Agent Token
router.get('/agent/auth/verify', authenticateAgentOnly, (req: Request, res: Response) => {
  res.json({
    valid: true,
    agent: req.actor,
  });
});

// List Registered Agents (Admin or Audit readers)
router.get('/agents', authenticateHumanOrAgent, requireScope('audit:read'), (_req: Request, res: Response) => {
  const agents = queryAll<{
    id: number;
    agent_id: string;
    name: string;
    role: string;
    allowed_scopes: string;
    is_active: number;
    last_login_at: string | null;
    created_at: string;
  }>('SELECT id, agent_id, name, role, allowed_scopes, is_active, last_login_at, created_at FROM agents ORDER BY id ASC');

  res.json({
    agents: agents.map((a) => ({
      ...a,
      allowed_scopes: JSON.parse(a.allowed_scopes),
      is_active: Boolean(a.is_active),
    })),
  });
});

export default router;
