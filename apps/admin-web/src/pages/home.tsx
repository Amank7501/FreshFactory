import { hasPermission } from '@freshfactory/contracts';
import { SystemStatus } from '@freshfactory/ui';
import { useStaff } from '../session.js';

export function HomePage() {
  const staff = useStaff();
  return (
    <>
      <h1 className="text-2xl font-bold">Hello, {staff.name}</h1>
      <p className="mt-2 mb-10 text-muted-foreground">
        {hasPermission(staff.role, 'staff.manage')
          ? 'Set up products and delivery areas, and invite your team from the Staff page.'
          : 'Your account is ready. Use the menu above for what your role can open.'}
      </p>
      <div className="max-w-lg">
        <SystemStatus />
      </div>
    </>
  );
}
