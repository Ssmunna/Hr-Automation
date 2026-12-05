import {
  Home,
  Inbox,
  Users,
  SlidersHorizontal,
  ScrollText,
  Briefcase,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  to: string;
  /** Visible when the user holds any of these (global or in some department). Empty = everyone. */
  any?: string[];
}
export interface NavGroup {
  label: string;
  icon: LucideIcon;
  items: NavItem[];
}

export const TOP_LINKS = [
  { label: 'Home', to: '/app', icon: Home, end: true },
  { label: 'Inbox', to: '/app/inbox', icon: Inbox, badge: 'inbox' as const },
];

/** Sidebar groups. Each delivery card adds its own items here when its pages exist (design doc §5). */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Hiring',
    icon: Briefcase,
    items: [
      { label: 'Circulars', to: '/app/circulars', any: ['circular.view'] },
      {
        label: 'Applications',
        to: '/app/applications',
        any: ['application.view', 'application.sort'],
      },
      { label: 'Decisions', to: '/app/decisions', any: ['selection.decide'] },
      { label: 'Interviews', to: '/app/interviews', any: ['interview.view'] },
      { label: 'My availability', to: '/app/availability', any: ['slot.manage_own'] },
    ],
  },
  {
    label: 'Organisation',
    icon: Users,
    items: [
      { label: 'Users', to: '/app/admin/users', any: ['user.manage'] },
      { label: 'Roles & permissions', to: '/app/admin/roles', any: ['role.manage'] },
      { label: 'Departments', to: '/app/admin/departments', any: ['department.manage'] },
      { label: 'Office locations', to: '/app/admin/locations', any: ['department.manage'] },
    ],
  },
  {
    label: 'Configuration',
    icon: SlidersHorizontal,
    items: [
      { label: 'Settings', to: '/app/admin/settings', any: ['setting.manage'] },
      { label: 'Holidays & weekend', to: '/app/admin/holidays', any: ['holiday.manage'] },
      { label: 'Forms', to: '/app/admin/forms', any: ['form.manage'] },
      { label: 'Templates', to: '/app/admin/templates', any: ['template.manage'] },
      {
        label: 'Notification rules',
        to: '/app/admin/notifications',
        any: ['notification_rule.manage'],
      },
      { label: 'Integrations', to: '/app/admin/integrations', any: ['integration.manage'] },
      { label: 'Scheduled actions', to: '/app/admin/scheduled', any: ['job.monitor'] },
      { label: 'Delivery log', to: '/app/admin/deliveries', any: ['job.monitor'] },
    ],
  },
  {
    label: 'Monitoring',
    icon: ScrollText,
    items: [
      { label: 'Audit log', to: '/app/audit', any: ['audit.view'] },
      { label: 'Delegations', to: '/app/me/delegations', any: ['payroll.approve'] },
    ],
  },
];
