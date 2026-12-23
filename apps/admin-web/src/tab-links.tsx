import { cn } from '@freshfactory/ui';
import { Link } from 'react-router';

/** Switches between views of a list. The choice is in the address, so it survives a reload. */
export function TabLinks({
  label,
  current,
  tabs,
}: {
  label: string;
  current: string;
  tabs: { to: string; label: string }[];
}) {
  return (
    <nav aria-label={label} className="mt-4 flex flex-wrap gap-x-6 border-b border-border">
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          aria-current={tab.to === current ? 'page' : undefined}
          className={cn(
            '-mb-px flex h-11 items-center border-b-2 border-transparent text-sm font-medium',
            tab.to === current && 'border-primary text-primary',
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
