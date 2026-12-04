import { Link } from 'react-router';

export function NotFoundPage({ standalone }: { standalone?: boolean }) {
  return (
    <div
      className={
        standalone
          ? 'flex min-h-screen flex-col items-center justify-center gap-2 bg-muted'
          : 'flex flex-col items-center gap-2 py-20'
      }
    >
      <p className="text-title font-semibold">Page not found</p>
      <p className="text-body text-muted-foreground">
        The page you are looking for does not exist or moved.
      </p>
      <Link to="/app" className="text-primary underline underline-offset-2">
        Go to SAF home
      </Link>
    </div>
  );
}
