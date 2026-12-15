import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { logAudit } from '../db/database.js';

export type HumanRole = 'admin' | 'inventory_manager' | 'analyst';
export type AgentRole = 'agent_readonly' | 'agent_manager' | 'agent_admin';

export interface AuthActor {
  type: 'human' | 'agent';
  id: string;
  name: string;
  role: HumanRole | AgentRole;
  scopes: string[];
}

declare global {
  namespace Express {
    interface Request {
      actor?: AuthActor;
    }
  }
}

export const ROLE_SCOPES: Record<HumanRole | AgentRole, string[]> = {
  admin: ['*'],
  inventory_manager: [
    'catalog:read',
    'catalog:write',
    'inventory:read',
    'inventory:write',
    'sales:read',
    'sales:write',
    'excel:upload',
    'excel:download',
    'prompt:execute',
    'audit:read',
  ],
  analyst: [
    'catalog:read',
    'inventory:read',
    'sales:read',
    'excel:download',
    'prompt:read',
    'audit:read',
  ],
  agent_readonly: ['catalog:read', 'inventory:read', 'sales:read', 'excel:download'],
  agent_manager: [
    'catalog:read',
    'catalog:write',
    'inventory:read',
    'inventory:write',
    'sales:read',
    'excel:download',
    'prompt:execute',
  ],
  agent_admin: ['*'],
};

export function hasScope(actor: AuthActor, requiredScope: string): boolean {
  if (actor.scopes.includes('*')) return true;
  if (actor.scopes.includes(requiredScope)) return true;
  const [domain] = requiredScope.split(':');
  if (actor.scopes.includes(`${domain}:*`)) return true;
  return false;
}

export function authenticateHumanOrAgent(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing or invalid Authorization Bearer token.',
    });
    return;
  }

  const token = authHeader.slice(7).trim();

  // Try human JWT first, then agent JWT
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as {
      type: 'human';
      id: string;
      name: string;
      role: HumanRole;
    };
    if (decoded.type === 'human') {
      req.actor = {
        type: 'human',
        id: decoded.id,
        name: decoded.name,
        role: decoded.role,
        scopes: ROLE_SCOPES[decoded.role] || [],
      };
      next();
      return;
    }
  } catch {
    // Fall through to check agent JWT
  }

  try {
    const decoded = jwt.verify(token, config.agentJwtSecret) as {
      type: 'agent';
      id: string;
      name: string;
      role: AgentRole;
      scopes?: string[];
    };
    if (decoded.type === 'agent') {
      req.actor = {
        type: 'agent',
        id: decoded.id,
        name: decoded.name,
        role: decoded.role,
        scopes: decoded.scopes || ROLE_SCOPES[decoded.role] || [],
      };
      next();
      return;
    }
  } catch {
    // Invalid token
  }

  res.status(401).json({
    error: 'Unauthorized',
    message: 'Invalid or expired authentication token.',
  });
}

export function authenticateAgentOnly(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'AgentUnauthorized',
      message: 'Agent Bearer token required. Obtain one via POST /api/agent/auth/login.',
    });
    return;
  }

  const token = authHeader.slice(7).trim();
  try {
    const decoded = jwt.verify(token, config.agentJwtSecret) as {
      type: 'agent';
      id: string;
      name: string;
      role: AgentRole;
      scopes?: string[];
    };
    if (decoded.type !== 'agent') {
      throw new Error('Not an agent token');
    }
    req.actor = {
      type: 'agent',
      id: decoded.id,
      name: decoded.name,
      role: decoded.role,
      scopes: decoded.scopes || ROLE_SCOPES[decoded.role] || [],
    };
    next();
  } catch {
    res.status(401).json({
      error: 'AgentUnauthorized',
      message: 'Invalid or expired Agent JWT token.',
    });
  }
}

export function requireScope(requiredScope: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.actor) {
      res.status(401).json({ error: 'Unauthorized', message: 'Authentication required.' });
      return;
    }

    if (!hasScope(req.actor, requiredScope)) {
      logAudit({
        actorType: req.actor.type,
        actorId: req.actor.id,
        actorRole: req.actor.role,
        action: `DENIED_${requiredScope.toUpperCase()}`,
        resource: req.originalUrl,
        details: `Role '${req.actor.role}' lacks required permission '${requiredScope}'.`,
        status: 'denied',
      });

      res.status(403).json({
        error: 'Forbidden',
        message: `RBAC Policy Denied: '${req.actor.role}' does not have '${requiredScope}' permission.`,
        actor: {
          type: req.actor.type,
          id: req.actor.id,
          role: req.actor.role,
          granted_scopes: req.actor.scopes,
        },
        required_scope: requiredScope,
      });
      return;
    }

    next();
  };
}
