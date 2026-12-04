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
import { schedulerRouter } from './modules/scheduler/scheduler.routes.js';
import { createSchedulerService } from './modules/scheduler/scheduler.service.js';
import { remindersRouter } from './modules/reminders/reminders.routes.js';
import { createRemindersService } from './modules/reminders/reminders.service.js';
import { bullBoardRouter } from './modules/admin/bullBoard.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { createNotificationsService } from './modules/notifications/notifications.service.js';
import { createNotificationsAdmin } from './modules/notifications/notifications.admin.js';
import { templatesRouter } from './modules/templates/templates.routes.js';
import { createTemplatesService } from './modules/templates/templates.service.js';
import { formsRouter } from './modules/forms/forms.routes.js';
import { createFormsService } from './modules/forms/forms.service.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { createSettingsService } from './modules/settings/settings.service.js';
import { holidaysRouter } from './modules/holidays/holidays.routes.js';
import { createHolidaysService } from './modules/holidays/holidays.service.js';
import { circularsRouter } from './modules/circulars/circulars.routes.js';
import { createCircularsService } from './modules/circulars/circulars.service.js';
import { publicJobsRouter } from './modules/public-jobs/public-jobs.routes.js';
import { createPublicJobsService } from './modules/public-jobs/public-jobs.service.js';
import { publicApplicationsRouter } from './modules/applications/applications.routes.js';
import { createApplicationsService } from './modules/applications/applications.service.js';
import { applicationsStaffRouter } from './modules/applications/applications.staff.routes.js';
import { createApplicationsStaffService } from './modules/applications/applications.staff.service.js';
import { savedViewsRouter } from './modules/saved-views/saved-views.routes.js';
import { createSavedViewsService } from './modules/saved-views/saved-views.service.js';
import { sortingRouter } from './modules/shortlists/sorting.routes.js';
import { createSortingService } from './modules/shortlists/sorting.service.js';
import { slotsRouter } from './modules/interviews/slots.routes.js';
import { createSlotsService } from './modules/interviews/slots.service.js';
import { shortlistsRouter } from './modules/shortlists/shortlists.routes.js';
import { createShortlistsService } from './modules/shortlists/shortlists.service.js';
import { bookingRouter } from './modules/interviews/booking.routes.js';
import { createBookingService } from './modules/interviews/booking.service.js';
import { interviewsRouter } from './modules/interviews/interviews.routes.js';
import { createInterviewsService } from './modules/interviews/interviews.service.js';
import { feedbackRouter } from './modules/interviews/feedback.routes.js';
import { createFeedbackService } from './modules/interviews/feedback.service.js';
import { selectionsRouter } from './modules/selections/selections.routes.js';
import { createSelectionsService } from './modules/selections/selections.service.js';
import { rejectionsRouter } from './modules/rejections/rejections.routes.js';
import { createRejectionsService } from './modules/rejections/rejections.service.js';
import { channelsRouter } from './modules/channels/channels.routes.js';
import { createChannelsService } from './modules/channels/channels.service.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { createAuditReader } from './modules/audit/audit.read.js';
import { searchRouter } from './modules/search/search.routes.js';
import { createSearchService } from './modules/search/search.service.js';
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
  router.use(schedulerRouter(createSchedulerService(deps)));
  router.use(remindersRouter(createRemindersService(deps)));
  router.use(notificationsRouter(createNotificationsService(deps), createNotificationsAdmin(deps)));
  router.use(templatesRouter(createTemplatesService(deps)));
  router.use(formsRouter(createFormsService(deps)));
  router.use(circularsRouter(createCircularsService(deps), deps));
  router.use(applicationsStaffRouter(createApplicationsStaffService(deps)));
  router.use(sortingRouter(createSortingService(deps)));
  router.use(shortlistsRouter(createShortlistsService(deps), deps));
  router.use(bookingRouter(createBookingService(deps), deps));
  router.use(interviewsRouter(createInterviewsService(deps)));
  router.use(feedbackRouter(createFeedbackService(deps)));
  router.use(selectionsRouter(createSelectionsService(deps), deps));
  router.use(rejectionsRouter(createRejectionsService(deps)));
  router.use(channelsRouter(createChannelsService(deps)));
  router.use(auditRouter(createAuditReader(deps)));
  router.use(searchRouter(createSearchService(deps)));
  router.use(slotsRouter(createSlotsService(deps)));
  router.use(savedViewsRouter(createSavedViewsService(deps)));
  router.use(publicJobsRouter(createPublicJobsService(deps), deps));
  router.use(
    publicApplicationsRouter(
      createApplicationsService(deps),
      createFilesService({ ...deps, secret: deps.env.SESSION_SECRET }),
      deps,
    ),
  );
  router.use(settingsRouter(createSettingsService(deps)));
  router.use(holidaysRouter(createHolidaysService(deps)));
  if (deps.queues) router.use('/admin/queues', ...bullBoardRouter(deps.queues));
  router.use(filesRouter(createFilesService({ ...deps, secret: deps.env.SESSION_SECRET })));
  return router;
}
