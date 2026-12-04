import { Router } from 'express';
import { healthRouter } from './modules/health/health.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { departmentsRouter } from './modules/departments/departments.routes.js';
import { createDepartmentsService } from './modules/departments/departments.service.js';
import { locationsRouter } from './modules/locations/locations.routes.js';
import { createLocationsService } from './modules/locations/locations.service.js';
import { rolesRouter } from './modules/roles/roles.routes.js';
import { createRolesService } from './modules/roles/roles.service.js';
import { usersRouter } from './modules/users/users.routes.js';
import { createUsersService } from './modules/users/users.service.js';
import { delegationsRouter } from './modules/delegations/delegations.routes.js';
import { createDelegationsService } from './modules/delegations/delegations.service.js';
import { filesRouter } from './modules/files/files.routes.js';
import { createFilesService } from './modules/files/files.service.js';

/** Mounts every module router under /api/v1. */
export function buildRoutes(deps) {
  const router = Router();
  router.use(healthRouter(deps));
  router.use(authRouter(deps.auth, deps.env));
  router.use(departmentsRouter(createDepartmentsService(deps)));
  router.use(locationsRouter(createLocationsService(deps)));
  router.use(rolesRouter(createRolesService(deps)));
  router.use(usersRouter(createUsersService(deps)));
  router.use(delegationsRouter(createDelegationsService(deps)));
  router.use(filesRouter(createFilesService({ ...deps, secret: deps.env.SESSION_SECRET })));
  return router;
}
