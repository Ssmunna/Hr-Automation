import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell as BellIcon, ChevronDown, ChevronRight, PanelLeft, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/dropdown';
import { Banner } from '@/components/saf/Banner';
import { RelativeTime } from '@/components/saf/RelativeTime';
import { cn } from '@/lib/cn';
import { api, get, send } from '@/lib/api';
import { initials } from '@/lib/format';
import { canAnywhere } from '@/lib/permissions';
import { GlobalSearch } from '@/components/saf/GlobalSearch';
import { qk } from '@/lib/queryKeys';
import { useClearSession, useMe } from '@/features/auth/useMe';
import { NAV_GROUPS, TOP_LINKS } from '@/app/nav';

const POLL_MS = 30_000;
const STORAGE_KEY = 'saf.sidebar.collapsed';

const readCollapsed = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

function useCounts() {
  const unread = useQuery({
    queryKey: qk.notifications.unread,
    queryFn: () => get<{ count: number }>('/notifications/unread-count'),
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
  });
  const tasks = useQuery({
    queryKey: qk.tasks.count,
    queryFn: () => get<{ count: number }>('/tasks/mine/count'),
    refetchInterval: POLL_MS,
  });
  return { unread: unread.data?.count ?? 0, tasks: tasks.data?.count ?? 0 };
}

function Sidebar({
  collapsed,
  onToggle,
  unread,
}: {
  collapsed: boolean;
  onToggle: () => void;
  unread: number;
}) {
  const { data: me } = useMe();
  const location = useLocation();
  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.any || i.any.some((k) => canAnywhere(me ?? undefined, k))),
  })).filter((g) => g.items.length > 0);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const isOpen = (g: (typeof groups)[number]) =>
    open[g.label] ?? g.items.some((i) => location.pathname.startsWith(i.to));

  return (
    <aside
      className={cn(
        'flex shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width]',
        collapsed ? 'w-16' : 'w-60',
      )}
    >
      <div className="flex h-14 items-center justify-between px-3">
        <Link to="/app" className="flex items-center gap-2.5" aria-label="SAF home">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-lead font-semibold text-primary-foreground">
            S
          </span>
          {!collapsed && (
            <span className="leading-tight">
              <span className="block text-body font-semibold text-foreground">SAF</span>
              <span className="block text-caption text-muted-foreground">Second Source</span>
            </span>
          )}
        </Link>
        {!collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Collapse sidebar"
            className="rounded-md p-1.5 text-foreground-3 hover:bg-secondary"
          >
            <PanelLeft className="size-4" />
          </button>
        )}
      </div>
      {collapsed && (
        <button
          type="button"
          onClick={onToggle}
          aria-label="Expand sidebar"
          className="mx-auto mb-1 rounded-md p-1.5 text-foreground-3 hover:bg-secondary"
        >
          <PanelLeft className="size-4" />
        </button>
      )}
      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-2" aria-label="Main">
        {TOP_LINKS.map(({ label, to, icon: Icon, end, badge }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            title={collapsed ? label : undefined}
            className={({ isActive }) =>
              cn(
                'flex h-10 items-center gap-3 rounded-md px-3 text-body',
                isActive
                  ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                  : 'hover:bg-secondary',
              )
            }
          >
            <Icon className="size-[18px] shrink-0" aria-hidden />
            {!collapsed && <span className="flex-1">{label}</span>}
            {!collapsed && badge === 'inbox' && unread > 0 && (
              <span className="rounded-full bg-primary px-2 text-caption font-medium text-primary-foreground">
                {unread}
              </span>
            )}
          </NavLink>
        ))}
        {groups.map((g) => (
          <div key={g.label}>
            <button
              type="button"
              onClick={() => setOpen((s) => ({ ...s, [g.label]: !isOpen(g) }))}
              aria-expanded={isOpen(g)}
              title={collapsed ? g.label : undefined}
              className="flex h-10 w-full items-center gap-3 rounded-md px-3 text-body hover:bg-secondary"
            >
              <g.icon className="size-[18px] shrink-0" aria-hidden />
              {!collapsed && (
                <>
                  <span className="flex-1 text-left">{g.label}</span>
                  {isOpen(g) ? (
                    <ChevronDown className="size-4" />
                  ) : (
                    <ChevronRight className="size-4" />
                  )}
                </>
              )}
            </button>
            {!collapsed && isOpen(g) && (
              <div className="ml-6 mt-0.5 flex flex-col gap-0.5 border-l border-border pl-2">
                {g.items.map((i) => (
                  <NavLink
                    key={i.to}
                    to={i.to}
                    className={({ isActive }) =>
                      cn(
                        'rounded-md px-3 py-2 text-body',
                        isActive
                          ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                          : 'text-foreground-3 hover:bg-secondary',
                      )
                    }
                  >
                    {i.label}
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        ))}
      </nav>
    </aside>
  );
}

interface Item {
  id: string;
  eventKey: string;
  subject: string | null;
  body: string | null;
  readAt: string | null;
  createdAt: string;
}

function NotificationBell({ count }: { count: number }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: qk.notifications.mine({ bell: true }),
    queryFn: () => api<{ data: Item[] }>('/notifications/mine?pageSize=6').then((r) => r.data),
    refetchInterval: POLL_MS,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.notifications.unread });
    qc.invalidateQueries({ queryKey: ['notifications', 'mine'] });
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label={`Notifications${count ? `, ${count} unread` : ''}`}
          className="relative"
        >
          <BellIcon className="size-4" />
          {count > 0 && (
            <span className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-caption font-medium text-primary-foreground">
              {count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-body font-semibold">Notifications</p>
          {count > 0 && (
            <button
              type="button"
              className="text-small text-primary"
              onClick={async () => {
                await send('POST', '/notifications/read-all');
                refresh();
              }}
            >
              Mark all read
            </button>
          )}
        </div>
        <ul className="max-h-80 overflow-y-auto">
          {(data ?? []).length === 0 && (
            <li className="px-4 py-8 text-center text-body text-muted-foreground">
              You’re all caught up.
            </li>
          )}
          {(data ?? []).map((n) => (
            <li
              key={n.id}
              className={cn(
                'border-b border-border px-4 py-3 last:border-0',
                !n.readAt && 'bg-primary-tint',
              )}
            >
              <button
                type="button"
                className="w-full text-left"
                onClick={async () => {
                  if (!n.readAt) {
                    await send('POST', `/notifications/${n.id}/read`);
                    refresh();
                  }
                }}
              >
                <p className="text-body font-medium">{n.subject ?? n.eventKey}</p>
                {n.body && (
                  <p className="line-clamp-2 text-small text-muted-foreground">{n.body}</p>
                )}
                <p className="mt-0.5 text-caption text-muted-foreground">
                  <RelativeTime value={n.createdAt} />
                </p>
              </button>
            </li>
          ))}
        </ul>
        <Link
          to="/app/inbox"
          className="block border-t border-border px-4 py-3 text-center text-small text-primary"
        >
          Open inbox
        </Link>
      </PopoverContent>
    </Popover>
  );
}

function Header({
  tasks,
  unread,
  onSearch,
}: {
  tasks: number;
  unread: number;
  onSearch: () => void;
}) {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const clear = useClearSession();
  const roleTitle = me?.roles[0]?.key
    ? me.roles[0].key
        .replace(/_/g, ' ')
        .toLowerCase()
        .replace(/^\w/, (c) => c.toUpperCase())
    : '';
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background px-6">
      <div className="relative max-w-md flex-1">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint"
          aria-hidden
        />
        <button
          type="button"
          aria-label="Search"
          onClick={onSearch}
          className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-16 text-left text-body text-faint"
        >
          Search people, circulars, records
        </button>
        <kbd className="absolute right-2 top-1/2 -translate-y-1/2 rounded border border-border bg-muted px-1.5 text-caption text-muted-foreground">
          Ctrl K
        </kbd>
      </div>
      <div className="ml-auto flex items-center gap-3">
        <Button variant="outline" asChild>
          <Link to="/app">
            My tasks{' '}
            <span
              className={cn(
                'ml-1 rounded-full px-2 text-caption',
                tasks > 0
                  ? 'bg-tone-amber-bg text-tone-amber-fg'
                  : 'bg-secondary text-muted-foreground',
              )}
            >
              {tasks}
            </span>
          </Link>
        </Button>
        <NotificationBell count={unread} />
        <DropdownMenu>
          <DropdownMenuTrigger
            className="flex items-center gap-2.5 rounded-md px-1 py-1 hover:bg-muted"
            aria-label="Account menu"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-accent text-caption font-semibold text-accent-foreground">
              {initials(me?.user.name ?? '')}
            </span>
            <span className="text-left leading-tight">
              <span className="block text-body font-medium">{me?.user.name}</span>
              <span className="block text-caption text-muted-foreground">{roleTitle}</span>
            </span>
            <ChevronDown className="size-4 text-faint" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>{me?.user.email}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => navigate('/app/me/delegations')}>
              Delegations
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate('/app/me/channels')}>
              Connect Telegram
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={async () => {
                await send('POST', '/auth/logout').catch(() => undefined);
                clear();
                navigate('/login', { replace: true });
              }}
            >
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

export function AppShell() {
  const { data: me } = useMe();
  const counts = useCounts();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearching((s) => !s);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      /* storage can be blocked; the menu simply forgets its state */
    }
  }, [collapsed]);
  const acting = me?.delegations.find(
    (d) => new Date(d.startsAt) <= new Date() && new Date() < new Date(d.endsAt),
  );

  return (
    <div className="flex h-screen bg-background">
      <Sidebar
        collapsed={collapsed}
        onToggle={() => setCollapsed((c) => !c)}
        unread={counts.unread}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header tasks={counts.tasks} unread={counts.unread} onSearch={() => setSearching(true)} />
        {acting && (
          <Banner kind="amber" title="Acting on behalf of the CEO" className="mx-6 mt-4">
            Your actions are recorded as done on the CEO’s behalf until{' '}
            {new Date(acting.endsAt).toLocaleDateString('en-GB')}.
          </Banner>
        )}
        <GlobalSearch open={searching} onOpenChange={setSearching} />
        <main className="flex-1 overflow-y-auto px-6 py-5">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
