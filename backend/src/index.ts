import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config.js';
import { seedDatabaseIfEmpty } from './db/seed.js';
import authRoutes from './routes/auth.js';
import inventoryRoutes from './routes/inventory.js';
import excelRoutes from './routes/excel.js';
import promptRoutes from './routes/prompt.js';
import agentPortalRoutes from './routes/agentPortal.js';

const app = express();

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: true,
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
  })
);
app.use(express.json({ limit: '5mb' }));

// Health check
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'nike-d2c-agentic-inventory-backend',
    timestamp: new Date().toISOString(),
  });
});

// Mount API Routes
app.use('/api', authRoutes);
app.use('/api', inventoryRoutes);
app.use('/api', excelRoutes);
app.use('/api', promptRoutes);
app.use('/api', agentPortalRoutes);

// 404 Handler
app.use((_req, res) => {
  res.status(404).json({ error: 'NotFound', message: 'Endpoint not found. See GET /api/agent/manifest for agentic endpoints.' });
});

// Start Server
seedDatabaseIfEmpty()
  .then(() => {
    app.listen(config.port, () => {
      console.log(`Backend API running on http://localhost:${config.port}`);
      console.log(`Agentic Manifest: http://localhost:${config.port}/api/agent/manifest`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
