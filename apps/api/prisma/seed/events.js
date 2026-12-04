// Event catalogue and default channel matrix (08-notifications-templates.md §8).
// Audience spec: "AUDIENCE:letters" with E = email, A = in-app, T = telegram, W = whatsapp.
// WhatsApp and Telegram rules are seeded disabled; email and in-app are enabled.
const CHANNELS = { E: 'EMAIL', A: 'IN_APP', T: 'TELEGRAM', W: 'WHATSAPP' };

const rows = [
  ['auth.invited', 'Staff invited', 'SYSTEM', 'USER:E'],
  ['auth.password_reset_requested', 'Password reset requested', 'SYSTEM', 'USER:E'],
  ['reminder.digest', 'Daily reminder digest', 'SYSTEM', 'USER:EAT'],
  ['reminder.escalated', 'Reminder escalated', 'SYSTEM', 'HR:EA'],
  ['integration.failed', 'Integration failed', 'SYSTEM', 'ADMIN:EA'],
  ['scheduled_action.failed', 'Scheduled action failed', 'SYSTEM', 'ADMIN:EA'],
  ['delegation.created', 'Approval delegated to you', 'SYSTEM', 'USER:EA'],
  ['circular.submitted', 'Circular submitted for approval', 'RECRUITMENT', 'HR:EAT'],
  ['circular.published', 'Circular published', 'RECRUITMENT', 'USER:EA', 'SUPERVISOR:EA'],
  ['circular.closed', 'Circular closed', 'RECRUITMENT', 'USER:A', 'HR:A'],
  ['circular.returned', 'Circular returned', 'RECRUITMENT', 'USER:EA'],
  ['lead.received', 'Lead received', 'RECRUITMENT', 'CANDIDATE:E'],
  ['application.received', 'Application received', 'RECRUITMENT', 'CANDIDATE:EW'],
  [
    'application.status_link_resent',
    'Application status link resent',
    'RECRUITMENT',
    'CANDIDATE:E',
  ],
  ['sorting.requested', 'CV sorting requested', 'RECRUITMENT', 'ASSIGNED_SORTERS:EAT'],
  ['shortlist.submitted', 'Shortlist submitted', 'RECRUITMENT', 'HR:EAT', 'CEO:EAT'],
  ['shortlist.approved', 'Shortlist approved', 'RECRUITMENT', 'ASSIGNED_SORTERS:EA'],
  ['shortlist.returned', 'Shortlist returned', 'RECRUITMENT', 'ASSIGNED_SORTERS:EAT'],
  ['slots.needed', 'More interview slots needed', 'INTERVIEW', 'PANEL:EAT', 'HR:A'],
  ['interview.invited', 'Interview invitation', 'INTERVIEW', 'CANDIDATE:EW'],
  ['interview.booking_reminder', 'Interview booking reminder', 'INTERVIEW', 'CANDIDATE:EW'],
  ['interview.booked', 'Interview booked', 'INTERVIEW', 'CANDIDATE:EW', 'PANEL:EAT'],
  ['interview.upcoming', 'Interview tomorrow', 'INTERVIEW', 'CANDIDATE:EW', 'PANEL:AT'],
  ['interview.feedback_requested', 'Interview feedback requested', 'INTERVIEW', 'PANEL:EAT'],
  [
    'ceo.interview_choice_requested',
    'CEO to choose candidates for final interview',
    'SELECTION',
    'CEO:EAT',
  ],
  ['final_interview.invited', 'Final interview invitation', 'INTERVIEW', 'CANDIDATE:EW'],
  ['ceo.decision_requested', 'CEO decision requested', 'SELECTION', 'CEO:EAT'],
  ['rejection.not_shortlisted', 'Rejection: not shortlisted', 'REJECTION', 'CANDIDATE:E'],
  ['rejection.after_interview', 'Rejection: after interview', 'REJECTION', 'CANDIDATE:E'],
  [
    'rejection.ceo_declined_interview',
    'Rejection: CEO declined interview',
    'REJECTION',
    'CANDIDATE:E',
  ],
  ['rejection.after_ceo', 'Rejection: after CEO interview', 'REJECTION', 'CANDIDATE:E'],
  ['offer.form_requested', 'Offer form requested', 'OFFER', 'CEO:AT'],
  ['offer.sent', 'Offer letter', 'OFFER', 'CANDIDATE:EW'],
  ['offer.response_reminder', 'Offer response reminder', 'OFFER', 'CANDIDATE:EW'],
  ['offer.accepted', 'Offer accepted', 'OFFER', 'HR:EA', 'CEO:EA'],
  ['offer.declined', 'Offer declined', 'OFFER', 'HR:EA', 'CEO:EA'],
  ['offer.expired', 'Offer expired', 'OFFER', 'HR:EA', 'CEO:EA'],
  ['enrollment.submitted', 'Enrollment submitted', 'ONBOARDING', 'HR:EA'],
  ['letter.sent', 'Appointment letter', 'ONBOARDING', 'CANDIDATE:E'],
  ['idcard.requested', 'ID card requested', 'ID_CARD', 'MARKETING:EAT'],
  ['idcard.ready', 'ID card ready', 'ID_CARD', 'EMPLOYEE:E'],
  ['employee.account_created', 'Employee account created', 'ONBOARDING', 'EMPLOYEE:E'],
  ['payroll.attendance_due', 'Attendance upload due', 'PAYROLL', 'HR:EA'],
  ['payroll.import_failed', 'Payroll import failed', 'PAYROLL', 'HR:EA'],
  ['payroll.kpi_missing', 'KPI missing', 'PAYROLL', 'HR:EA'],
  ['payroll.ready_for_review', 'Payroll ready for review', 'PAYROLL', 'HR:EA'],
  ['payroll.approval_requested', 'Payroll approval requested', 'PAYROLL', 'CEO:EAT'],
  ['payroll.approved', 'Payroll approved', 'PAYROLL', 'HR:EA'],
  ['bank_sheet.preview', 'Bank sheet preview', 'DISBURSEMENT', 'HR:EA', 'CEO:EA'],
  ['bank_sheet.send_now_required', 'Bank sheet needs Send now', 'DISBURSEMENT', 'CEO:EAT'],
  ['bank_sheet.sent', 'Bank sheet sent', 'DISBURSEMENT', 'BANK:E', 'HR:A', 'CEO:A'],
  ['payslip.sent', 'Pay slip', 'DISBURSEMENT', 'EMPLOYEE:E'],
];

export const EVENTS = rows.map(([key, name, category, ...audiences]) => ({
  key,
  name,
  category,
  rules: audiences.flatMap((spec) => {
    const [audience, letters] = spec.split(':');
    return [...letters].map((l) => ({
      audience,
      channel: CHANNELS[l],
      isEnabled: l === 'E' || l === 'A',
    }));
  }),
}));
