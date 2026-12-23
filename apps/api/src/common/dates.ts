/** PostgreSQL date columns arrive as midnight UTC. These keep them as plain YYYY-MM-DD dates. */
export const toDateColumn = (date: string): Date => new Date(date);
export const fromDateColumn = (value: Date): string => value.toISOString().slice(0, 10);
