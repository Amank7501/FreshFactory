import { hasPermission, staffRoleLabels } from '@freshfactory/contracts';
import { Button, cn, messageOf, Notice } from '@freshfactory/ui';
import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { useSignOut, useStaff } from './session.js';

const navClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex h-11 items-center px-2 text-sm font-medium',
    isActive && 'text-primary underline underline-offset-8',
  );

export function StaffLayout() {
  const staff = useStaff();
  const signOut = useSignOut();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-5xl px-5">
      <header className="flex min-h-16 flex-wrap items-center gap-x-6 border-b border-border py-2">
        <Link to="/" className="font-bold text-primary">
          FreshFactory Operations
        </Link>
        <nav aria-label="Main" className="flex gap-2">
          {hasPermission(staff.role, 'orders.view') && (
            <NavLink to="/orders" className={navClass}>
              Orders
            </NavLink>
          )}
          {hasPermission(staff.role, 'catalogue.view') && (
            <NavLink to="/products" className={navClass}>
              Products
            </NavLink>
          )}
          {hasPermission(staff.role, 'delivery.view') && (
            <NavLink to="/delivery" className={navClass}>
              Delivery
            </NavLink>
          )}
          {hasPermission(staff.role, 'staff.manage') && (
            <NavLink to="/staff" className={navClass}>
              Staff
            </NavLink>
          )}
          {hasPermission(staff.role, 'audit.view') && (
            <NavLink to="/audit" className={navClass}>
              Audit log
            </NavLink>
          )}
        </nav>
        <div className="flex items-center gap-4 sm:ml-auto">
          <span className="text-sm text-muted-foreground">
            {staff.name}, {staffRoleLabels[staff.role]}
          </span>
          <Button
            variant="ghost"
            className="px-0"
            onClick={() => void signOut().catch((e: unknown) => setError(messageOf(e)))}
          >
            Sign out
          </Button>
        </div>
      </header>
      <main className="py-8">
        {error && <Notice kind="error">{error}</Notice>}
        <Outlet context={staff} />
      </main>
    </div>
  );
}

export function PlainLayout() {
  return (
    <main className="mx-auto max-w-sm px-5 py-12">
      <p className="mb-8 font-bold text-primary">FreshFactory Operations</p>
      <Outlet />
    </main>
  );
}
