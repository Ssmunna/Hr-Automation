import { Fragment } from 'react';
import { Link } from 'react-router';

/** Breadcrumb (13 px muted) → title (24/600) → subtitle → up to 3 actions on the right. */
export function PageHeader({
  crumbs = [],
  title,
  subtitle,
  actions,
  showTimezone,
}: {
  crumbs?: { label: string; to?: string }[];
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  showTimezone?: boolean;
}) {
  return (
    <div className="mb-5">
      {crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-2 text-small text-muted-foreground">
          {crumbs.map((c, i) => (
            <Fragment key={c.label}>
              {i > 0 && ' / '}
              {c.to ? (
                <Link to={c.to} className="hover:text-foreground">
                  {c.label}
                </Link>
              ) : (
                c.label
              )}
            </Fragment>
          ))}
        </nav>
      )}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-title font-semibold">{title}</h1>
          {subtitle && <p className="mt-1 text-body text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-3">
          {showTimezone && <span className="text-small text-muted-foreground">Dhaka time</span>}
          {actions}
        </div>
      </div>
    </div>
  );
}
