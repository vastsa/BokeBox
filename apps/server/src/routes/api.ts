import type { FastifyInstance } from 'fastify';
import { authRoutes, registerAuthGuard } from './auth.js';
import { settingsRoutes } from './settings.js';
import { jobRoutes } from './jobs.js';
import { motionRoutes } from './jobs/motionRoutes.js';
import { albumRoutes } from './albums.js';
import { scheduleRoutes } from './schedules.js';
import { schedulePluginRoutes } from './schedulePlugins.js';
import { listenRoutes } from './listen.js';
import { sourceRoutes } from './sources.js';
import { aiPluginRoutes } from './aiPlugins.js';
import { mcpManageRoutes } from './mcp.js';

/** All application API routes inherit the same authentication boundary. */
export async function apiRoutes(app: FastifyInstance): Promise<void> {
  registerAuthGuard(app);
  await app.register(authRoutes);
  await app.register(settingsRoutes);
  await app.register(jobRoutes);
  await app.register(motionRoutes);
  await app.register(albumRoutes);
  await app.register(scheduleRoutes);
  await app.register(schedulePluginRoutes);
  await app.register(listenRoutes);
  await app.register(sourceRoutes);
  await app.register(aiPluginRoutes);
  await app.register(mcpManageRoutes);
}
