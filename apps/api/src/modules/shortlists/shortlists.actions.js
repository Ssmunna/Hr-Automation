import { registerActionType } from '../scheduler/types.js';
import { createShortlistsService } from './shortlists.service.js';

// A submitted shortlist that nobody decided within the circular's time limit approves itself.
// HR or the CEO approving or returning it first cancels this action; if one still gets here, the handler sees the
// shortlist is no longer waiting and does nothing.
registerActionType('shortlist.auto_approve', {
  permission: 'shortlist.approve',
  handler: async (action, deps) => {
    await createShortlistsService(deps).autoApprove(action.payload.shortlistId);
  },
});
