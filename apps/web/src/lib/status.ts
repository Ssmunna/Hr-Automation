export type Tone = 'grey' | 'blue' | 'amber' | 'green' | 'red';
export interface StatusInfo {
  label: string;
  tone: Tone;
}

const s = (label: string, tone: Tone): StatusInfo => ({ label, tone });

/** Enum code → label and tone (design doc §6). The API returns codes; only labels are shown. */
export const STATUS = {
  user: {
    INVITED: s('Invited', 'amber'),
    ACTIVE: s('Active', 'green'),
    DISABLED: s('Disabled', 'grey'),
  },
  delegation: {
    UPCOMING: s('Upcoming', 'blue'),
    ACTIVE: s('Active', 'green'),
    ENDED: s('Ended', 'grey'),
    REVOKED: s('Revoked', 'grey'),
  },
  notification: {
    PENDING: s('Pending', 'blue'),
    SENDING: s('Pending', 'blue'),
    SENT: s('Sent', 'green'),
    DELIVERED: s('Delivered', 'green'),
    READ: s('Read', 'green'),
    FAILED: s('Failed', 'red'),
    SKIPPED: s('Skipped', 'grey'),
    CANCELLED: s('Cancelled', 'grey'),
  },
  scheduledAction: {
    PENDING: s('Scheduled', 'blue'),
    ENQUEUED: s('Scheduled', 'blue'),
    RUNNING: s('Running', 'blue'),
    DONE: s('Done', 'green'),
    ON_HOLD: s('On hold', 'amber'),
    CANCELLED: s('Cancelled', 'grey'),
    FAILED: s('Failed', 'red'),
  },
  application: {
    APPLIED: s('Applied', 'grey'),
    SHORTLIST_PENDING: s('Shortlisted (pending approval)', 'amber'),
    ON_HOLD: s('On hold', 'grey'),
    INTERVIEW_INVITED: s('Invited to interview', 'blue'),
    INTERVIEW_BOOKED: s('Interview booked', 'blue'),
    INTERVIEWED: s('Interviewed', 'blue'),
    CEO_CHOICE_PENDING: s('Awaiting CEO choice', 'amber'),
    FINAL_INVITED: s('Invited to final interview', 'blue'),
    FINAL_BOOKED: s('Final interview booked', 'blue'),
    CEO_DECISION_PENDING: s('Awaiting CEO decision', 'amber'),
    SELECTED: s('Selected', 'green'),
    REJECTED: s('Rejected', 'red'),
    WITHDRAWN: s('Withdrawn', 'grey'),
  },
  circular: {
    DRAFT: s('Draft', 'grey'),
    PENDING_APPROVAL: s('Pending HR approval', 'amber'),
    RETURNED: s('Returned', 'amber'),
    PUBLISHED: s('Published', 'green'),
    CLOSED: s('Closed', 'grey'),
  },
} satisfies Record<string, Record<string, StatusInfo>>;

export type StatusKind = keyof typeof STATUS;

export function statusInfo(kind: StatusKind, code: string): StatusInfo {
  return (STATUS[kind] as Record<string, StatusInfo>)[code] ?? { label: code, tone: 'grey' };
}
