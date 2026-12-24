import { hasPermission, staffRoleLabels, type Permission } from '@freshfactory/contracts';
import { Button, cn, messageOf, Notice } from '@freshfactory/ui';
import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { useSignOut, useStaff } from './session.js';

const navClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex h-11 items-center px-2 text-sm font-medium',
    isActive && 'text-primary underline underline-offset-8',
  );

const links: { to: string; label: string; permission: Permission }[] = [
  { to: '/orders', label: 'Orders', permission: 'orders.view' },
  { to: '/plans', label: 'Plans', permission: 'customer.view' },
  { to: '/demand', label: 'Demand', permission: 'supply.plan' },
  { to: '/tickets', label: 'Tickets', permission: 'tickets.handle' },
  { to: '/collections', label: 'Collection', permission: 'farmers.view' },
  { to: '/batches', label: 'Batches', permission: 'batches.view' },
  { to: '/stock', label: 'Stock', permission: 'batches.view' },
  { to: '/recalls', label: 'Trace & recall', permission: 'batches.view' },
  { to: '/farmers', label: 'Farmers', permission: 'farmers.view' },
  { to: '/settlements', label: 'Settlements', permission: 'settlements.prepare' },
  { to: '/customers', label: 'Customers', permission: 'customer.view' },
  { to: '/products', label: 'Products', permission: 'catalogue.view' },
  { to: '/delivery', label: 'Delivery', permission: 'delivery.view' },
  { to: '/quality', label: 'Quality settings', permission: 'quality.manage' },
  { to: '/staff', label: 'Staff', permission: 'staff.manage' },
  { to: '/audit', label: 'Audit log', permission: 'audit.view' },
];

export function StaffLayout() {
  const staff = useStaff();
  const signOut = useSignOut();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-6xl px-5">
      <header className="flex min-h-16 flex-wrap items-center gap-x-6 border-b border-border py-2 print:hidden">
        <Link to="/" className="font-bold text-primary">
          FreshFactory Operations
        </Link>
        <nav aria-label="Main" className="flex flex-wrap gap-x-1">
          {links
            .filter(({ permission }) => hasPermission(staff.role, permission))
            .map(({ to, label }) => (
              <NavLink key={to} to={to} className={navClass}>
                {label}
              </NavLink>
            ))}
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
