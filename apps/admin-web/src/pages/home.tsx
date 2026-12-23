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
          ? 'Invite your team from the Staff page. Orders and deliveries will appear here later.'
          : 'Your account is ready. Your work will appear here once ordering opens.'}
      </p>
      <div className="max-w-lg">
        <SystemStatus />
      </div>
    </>
  );
}
