import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { getEnv } from './config/env.js';
import { csrfProtection } from './middleware/csrf.js';
import { createSessionMiddleware } from './middleware/session.js';
import healthRouter from './modules/health/routes.js';
import { buildAuthRouter } from './modules/auth/routes.js';
import { buildMeRouter } from './modules/me/routes.js';
import { buildFormsRouter } from './modules/forms/routes.js';
import { buildLookupsRouter } from './modules/lookups/routes.js';
import { buildStudentRouter } from './modules/student/routes.js';
import { buildRequestsRouter } from './modules/requests/routes.js';
import { buildFilesRouter } from './modules/files/routes.js';
import { buildOfficeRouter } from './modules/office/routes.js';
import { buildPublicRouter } from './modules/public/routes.js';
import { buildNotificationsRouter } from './modules/notifications/routes.js';
import { buildAnnouncementsRouter } from './modules/announcements/routes.js';
import { buildManageAnnouncementsRouter } from './modules/manage-announcements/routes.js';
import { buildCollegeRouter } from './modules/college/routes.js';
import { buildAdminRouter } from './modules/admin/routes.js';
import { buildAiAdminRouter } from './modules/ai/adminRoutes.js';
import { buildAiStudentRouter } from './modules/ai/studentRoutes.js';
import { buildDevRouter } from './modules/dev/routes.js';
import { buildResendWebhookRouter } from './modules/webhooks/routes.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultFrontendDistDir = path.resolve(__dirname, '..', '..', 'frontend', 'dist');

export function createApp(
  envOverrides = null,
  { sessionMiddleware = null, frontendDistDir = defaultFrontendDistDir } = {}
) {
  const env = envOverrides ?? getEnv();
  const app = express();
  const sessionMw = sessionMiddleware ?? createSessionMiddleware({ env });

  // Railway Option A1 sits behind a single HTTPS reverse proxy
  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  // Helmet with Google Identity Services (GIS) compatible COOP & CSP
  app.use(
    helmet({
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'script-src': ["'self'", "'unsafe-inline'", 'https://accounts.google.com/gsi/client'],
          'frame-src': ["'self'", 'https://accounts.google.com/gsi/'],
          'connect-src': ["'self'", 'https://accounts.google.com/gsi/'],
          'style-src': [
            "'self'",
            "'unsafe-inline'",
            'https://accounts.google.com/gsi/style',
            'https://fonts.googleapis.com',
          ],
          'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
          'img-src': ["'self'", 'data:', 'blob:', 'https://*.googleusercontent.com'],
        },
      },
    })
  );

  app.use(
    cors({
      origin: env.APP_BASE_URL,
      credentials: true,
    })
  );
  // Webhooks must receive the exact raw body BEFORE express.json() and CSRF middleware
  app.use('/api/v1/webhooks', buildResendWebhookRouter({ env }));

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(csrfProtection);

  app.use('/api/v1/health', healthRouter);
  app.use(
    '/api/v1/auth',
    buildAuthRouter({ devLoginEnabled: env.devLoginEnabled, sessionMiddleware: sessionMw })
  );
  app.use('/api/v1/me', buildMeRouter({ sessionMiddleware: sessionMw }));
  app.use('/api/v1/forms', buildFormsRouter({ sessionMiddleware: sessionMw, env }));
  app.use('/api/v1/lookups', buildLookupsRouter({ sessionMiddleware: sessionMw, env }));
  app.use('/api/v1/student', buildStudentRouter({ sessionMiddleware: sessionMw, env }));
  app.use('/api/v1/requests', buildRequestsRouter({ sessionMiddleware: sessionMw, env }));
  app.use('/api/v1/files', buildFilesRouter({ sessionMiddleware: sessionMw }));
  app.use('/api/v1/office', buildOfficeRouter({ sessionMiddleware: sessionMw, env }));
  app.use('/api/v1/public', buildPublicRouter());
  app.use('/api/v1/notifications', buildNotificationsRouter({ sessionMiddleware: sessionMw }));
  app.use('/api/v1/announcements', buildAnnouncementsRouter({ sessionMiddleware: sessionMw }));
  app.use('/api/v1/manage/announcements', buildManageAnnouncementsRouter({ sessionMiddleware: sessionMw, env }));
  app.use('/api/v1/college', buildCollegeRouter({ sessionMiddleware: sessionMw, env }));
  app.use('/api/v1/admin', buildAdminRouter({ sessionMiddleware: sessionMw, env }));
  app.use('/api/v1/admin', buildAiAdminRouter({ sessionMiddleware: sessionMw, env }));
  app.use('/api/v1/ai', buildAiStudentRouter({ sessionMiddleware: sessionMw, env }));
  if (env.devLoginEnabled) {
    app.use('/api/v1/dev', buildDevRouter());
  }

  // API 404 handler (always JSON for /api/* paths)
  app.use('/api', notFoundHandler);

  // Railway Option A1: serve built React SPA from the same origin when present
  const indexHtmlPath = path.join(frontendDistDir, 'index.html');
  if (env.serveFrontend && fs.existsSync(indexHtmlPath)) {
    app.use(
      '/assets',
      express.static(path.join(frontendDistDir, 'assets'), {
        immutable: true,
        maxAge: '1y',
      })
    );
    app.use(
      express.static(frontendDistDir, {
        index: false,
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtmlPath);
    });
  } else {
    app.use(notFoundHandler);
  }

  app.use(errorHandler);

  return app;
}
