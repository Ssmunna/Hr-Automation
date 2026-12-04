import { z } from 'zod';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM, e.g. 10:00');
const int = (min, max) => z.number().int().min(min).max(max);

/**
 * Every setting key with its Zod schema and how the screen draws it. Defaults live in prisma/seed/settings.js;
 * an unknown key is refused, so a typo can never create a silent setting.
 * type: text | number | numbers | time | range | quiet | weekdays | readonly
 */
const def = (group, label, type, schema, extra = {}) => ({ group, label, type, schema, ...extra });

export const SETTINGS_REGISTRY = {
  'company.name': def('General', 'Company name', 'text', z.string().trim().min(2).max(120), {
    hint: 'Shown in emails and letters',
  }),
  'company.area': def('General', 'Office area', 'text', z.string().trim().min(2).max(120), {
    hint: 'Shown under the job title, e.g. Dhanmondi, Dhaka',
  }),
  'company.address': def('General', 'Address', 'text', z.string().trim().min(5).max(300), {
    hint: 'Footer of the public job pages',
  }),
  'company.contact_email': def('General', 'Contact email', 'text', z.email().max(254), {
    hint: 'Footer of the public job pages',
  }),
  'calendar.timezone': def('General', 'Time zone', 'readonly', z.literal('Asia/Dhaka'), {
    hint: 'All dates and times in SAF are Dhaka time',
  }),
  'calendar.weekend_days': def(
    'General',
    'Weekend days',
    'weekdays',
    z
      .array(int(0, 6))
      .min(1)
      .max(3)
      .refine((a) => new Set(a).size === a.length, 'Pick each day once'),
    { hint: 'Used for reminders and the bank send date', screen: 'holidays' },
  ),
  'notifications.quiet_hours': def(
    'Notifications',
    'Quiet hours',
    'quiet',
    z.object({ from: time, to: time }).refine((v) => v.from !== v.to, 'Start and end must differ'),
    { hint: 'Candidate emails are held back until the quiet hours end' },
  ),
  'reminders.digest_time': def('Notifications', 'Daily reminder email at', 'time', time, {
    hint: 'Sent on working days only',
    reschedules: true,
  }),
  'reminders.escalate_after': def(
    'Notifications',
    'Tell HR after (working days)',
    'number',
    int(1, 10),
    { hint: 'When someone ignores a task this long' },
  ),
  'hiring.rejection_delay': def(
    'Hiring',
    'Rejection email delay (minutes)',
    'range',
    z
      .object({ minMinutes: int(0, 20160), maxMinutes: int(0, 20160) })
      .refine((v) => v.maxMinutes >= v.minMinutes, 'Maximum cannot be below minimum'),
    { hint: 'A random time inside this window, outside quiet hours (default 20–48 hours)' },
  ),
  'hiring.status_link_days': def(
    'Hiring',
    'Candidate status link valid for (days)',
    'number',
    int(7, 730),
    { hint: 'The link in the application email' },
  ),
  'hiring.interview_booking_reminder_minutes': def(
    'Hiring',
    'Booking reminder after (minutes)',
    'number',
    int(60, 20160),
    { hint: 'If a candidate has not booked' },
  ),
  'hiring.slot_durations': def(
    'Hiring',
    'Interview lengths (minutes)',
    'numbers',
    z
      .array(int(10, 240))
      .min(1)
      .max(6)
      .refine((a) => new Set(a).size === a.length, 'List each length once'),
    { hint: 'Choices when an interviewer adds a slot (default 30, 45, 60)' },
  ),
  'hiring.max_repeat_weeks': def('Hiring', 'Longest weekly repeat (weeks)', 'number', int(1, 26), {
    hint: 'How far ahead one slot can be repeated',
  }),
  'hiring.booking_window_days': def(
    'Hiring',
    'Booking link valid for (days)',
    'number',
    int(1, 60),
    {
      hint: 'Candidates must book within this time',
    },
  ),
  'hiring.min_booking_lead_hours': def(
    'Hiring',
    'Earliest bookable slot (hours ahead)',
    'number',
    int(0, 72),
  ),
  'hiring.reschedule_cutoff_hours': def(
    'Hiring',
    'Candidate can change a booking until (hours before)',
    'number',
    int(0, 72),
    { hint: 'After this, the candidate is asked to contact HR' },
  ),
  'offer.send_delay_minutes': def(
    'Offers',
    'Send the offer after (minutes)',
    'number',
    int(0, 4320),
    { hint: 'After the CEO submits the offer form (default 10 hours)' },
  ),
  'offer.response_deadline_days': def(
    'Offers',
    'Offer response deadline (days)',
    'number',
    int(1, 30),
  ),
  'payroll.attendance_day': def('Payroll', 'Start the monthly run on day', 'number', int(1, 28), {
    reschedules: true,
  }),
  'payroll.attendance_time': def('Payroll', 'Start time', 'time', time, { reschedules: true }),
  'bank.send_day': def('Bank & pay slips', 'Bank email day of month', 'number', int(1, 28), {
    hint: 'Moves to the previous working day when it falls on a weekend or holiday',
  }),
  'bank.send_time': def('Bank & pay slips', 'Bank email time', 'time', time),
  'bank.preview_days_before': def(
    'Bank & pay slips',
    'Preview to HR and CEO (days before)',
    'number',
    int(0, 7),
  ),
  'payslip.send_delay_minutes': def(
    'Bank & pay slips',
    'Pay slips after the bank email (minutes)',
    'number',
    int(0, 2880),
  ),
  'retention.candidate_months': def(
    'Privacy',
    'Keep candidate details for (months)',
    'number',
    int(1, 120),
    { hint: 'Then names and contact details are anonymised' },
  ),
  'separation.portal_days': def(
    'Privacy',
    'Employee portal access after leaving (days)',
    'number',
    int(0, 365),
  ),
};
