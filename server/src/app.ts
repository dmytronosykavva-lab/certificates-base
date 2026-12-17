import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler } from './middleware/errorHandler.js';
import { auditRoutes } from './routes/auditRoutes.js';
import { authRoutes } from './routes/authRoutes.js';
import { exportBackupRoutes } from './routes/exportBackupRoutes.js';
import { filesRoutes } from './routes/filesRoutes.js';
import { publicRoutes } from './routes/publicRoutes.js';
import { recordsRoutes } from './routes/recordsRoutes.js';
import { statsRoutes } from './routes/statsRoutes.js';
import { usersRoutes } from './routes/usersRoutes.js';

export function createApp(): express.Express {
  const app = express();

  if (config.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
        },
      },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (config.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Public strictly Read-Only endpoints
  app.use('/api', publicRoutes);

  // Admin endpoints
  app.use('/api/admin/auth', authRoutes);
  app.use('/api/admin/stats', statsRoutes);
  app.use('/api/admin/files', filesRoutes);
  app.use('/api/admin/records', recordsRoutes);
  app.use('/api/admin', exportBackupRoutes);
  app.use('/api/admin/audit-logs', auditRoutes);
  app.use('/api/admin/users', usersRoutes);

  // Unknown API endpoints return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'Not Found',
      message: 'Запитаний API-маршрут не знайдено.',
    });
  });

  // In production mode, serve built frontend from dist/ with SPA fallback
  const indexHtmlPath = path.join(config.distDir, 'index.html');
  if (config.isProduction && fs.existsSync(indexHtmlPath)) {
    app.use(express.static(config.distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.use(errorHandler);
  return app;
}
