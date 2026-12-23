import { Link, NavLink, Outlet } from 'react-router';
import { cn } from '@freshfactory/ui';
import { useMe } from './session.js';

const navClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex h-11 items-center px-2 text-sm font-medium',
    isActive && 'text-primary underline underline-offset-8',
  );

export function Layout() {
  const me = useMe();
  return (
    <div className="mx-auto max-w-xl px-5">
      <header className="flex h-16 items-center justify-between border-b border-border">
        <Link to="/" className="text-lg font-bold text-primary">
          FreshFactory
        </Link>
        <nav aria-label="Main" className="flex gap-2">
          {me.data && (
            <>
              <NavLink to="/addresses" className={navClass}>
                Addresses
              </NavLink>
              <NavLink to="/account" className={navClass}>
                Account
              </NavLink>
            </>
          )}
          {me.data === null && (
            <NavLink to="/login" className={navClass}>
              Sign in
            </NavLink>
          )}
        </nav>
      </header>
      <main className="py-8">
        <Outlet />
      </main>
    </div>
  );
}
