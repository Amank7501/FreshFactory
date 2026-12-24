import type { ReactNode } from 'react';

/** Columns whose title starts with ">" hold numbers and line up on the right. */
export function DataTable({
  columns,
  children,
  foot,
}: {
  columns: string[];
  children: ReactNode;
  foot?: ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-2xl text-left text-sm print:min-w-0">
        <thead className="border-b border-border text-muted-foreground">
          <tr>
            {columns.map((title) => (
              <th
                key={title}
                className={`py-2 pr-4 font-medium ${title.startsWith('>') ? 'text-right' : ''}`}
              >
                {title.replace('>', '')}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
        {foot && <tfoot className="border-t border-foreground font-semibold">{foot}</tfoot>}
      </table>
    </div>
  );
}

export function Cell({ isNumber, children }: { isNumber?: boolean; children: ReactNode }) {
  return (
    <td className={`py-3 pr-4 align-top ${isNumber ? 'text-right tabular-nums' : ''}`}>
      {children}
    </td>
  );
}

export function Facts({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className="divide-y divide-border border-y border-border">
      {items.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-6 py-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right font-medium break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
