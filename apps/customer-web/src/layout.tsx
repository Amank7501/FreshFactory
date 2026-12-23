import { Link, NavLink, Outlet } from 'react-router';
import { cn } from '@freshfactory/ui';
import { useCart } from './cart.js';
import { useMe } from './session.js';

const navClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex h-11 items-center px-2 text-sm font-medium',
    isActive && 'text-primary underline underline-offset-8',
  );

export function Layout() {
  const me = useMe();
  const count = useCart().reduce((sum, item) => sum + item.quantity, 0);
  return (
    <div className="mx-auto max-w-xl px-5">
      <header className="flex h-16 items-center justify-between border-b border-border">
        <Link to="/" className="text-lg font-bold text-primary">
          FreshFactory
        </Link>
        <nav aria-label="Main" className="flex gap-2">
          <NavLink to="/cart" className={navClass}>
            Cart{count > 0 && ` (${count})`}
          </NavLink>
          {me.data && (
            <>
              <NavLink to="/orders" className={navClass}>
                Orders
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
