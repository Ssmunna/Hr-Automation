import { AppError } from '../../lib/errors.js';
import { emit } from '../../lib/outbox.js';
import { clock, inQuietHours } from '../../lib/time.js';
import { getSetting } from '../../lib/settings.js';
import { registerActionType } from '../scheduler/types.js';
import { REJECTION_EVENT } from './rejections.service.js';

// The email goes out only if the application is still rejected at the same stage (HR may have reopened it meanwhile).
registerActionType('rejection.send', {
  permission: 'application.reject',
  beforeRunNow: async (_action, { prisma }) => {
    const quiet = await getSetting(prisma, 'notifications.quiet_hours');
    if (inQuietHours(clock.now(), quiet))
      throw new AppError('INVALID_STATE', 'Rejection emails are not sent during quiet hours');
  },
  handler: async (action, { prisma }) => {
    const { applicationId, stage } = action.payload;
    await prisma.$transaction(async (tx) => {
      const app = await tx.application.findUnique({
        where: { id: applicationId },
        include: { candidate: true, circular: { include: { department: true } } },
      });
      if (!app || app.status !== 'REJECTED' || app.rejectionStage !== stage) return;
      await emit(
        tx,
        REJECTION_EVENT[stage],
        { entityType: 'Application', entityId: app.id },
        {
          candidate: {
            id: app.candidate.id,
            name: app.candidate.fullName,
            email: app.candidate.email,
            phone: app.candidate.phone,
            whatsappConsent: app.candidate.whatsappConsent,
          },
          circularTitle: app.circular.title,
          departmentName: app.circular.department.name,
        },
      );
    });
  },
});
