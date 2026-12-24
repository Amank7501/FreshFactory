import {
  collectionSettingsSchema,
  farmerSummarySchema,
  formatFullDate,
  formatMinutes,
  formatPercent,
  formatQuantity,
  formatTemperature,
  listOf,
  milkOverviewSchema,
  milkSessionLabels,
  type FarmerSummary,
  type MilkSession,
} from '@freshfactory/contracts';
import { apiGet } from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';

export const litres = (ml: number) => formatQuantity(ml, 'ML');
export const reading = (value: number | null, format: (value: number) => string) =>
  value === null ? 'Not measured' : format(value);

/** The time in India, in minutes after midnight. */
export const minuteNow = () => {
  const [hour = 0, minute = 0] = new Date()
    .toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' })
    .split(':')
    .map(Number);
  return hour * 60 + minute;
};

/** Farmers, milk, settlements and batches all show parts of the same records. */
export function useRefreshMilk() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [['farmers'], ['milk'], ['settlements'], ['batches']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

export const useMilkOverview = () =>
  useQuery({
    queryKey: ['milk', 'overview'],
    queryFn: ({ signal }) => apiGet('/admin/collections/overview', milkOverviewSchema, signal),
    refetchInterval: 60_000,
  });

export const useMilkSettings = () =>
  useQuery({
    queryKey: ['milk', 'settings'],
    queryFn: ({ signal }) => apiGet('/admin/collection-settings', collectionSettingsSchema, signal),
  });

/** Every farmer for a choice list. The API sends them in pages. */
export const useFarmerChoices = (active?: boolean) =>
  useQuery({
    queryKey: ['farmers', 'choices', active],
    queryFn: async ({ signal }) => {
      const farmers: FarmerSummary[] = [];
      let cursor: string | null = null;
      do {
        const query = new URLSearchParams({
          ...(active !== undefined && { active: String(active) }),
          ...(cursor && { cursor }),
        });
        const page: { items: FarmerSummary[]; nextCursor: string | null } = await apiGet(
          `/admin/farmers?${query}`,
          listOf(farmerSummarySchema),
          signal,
        );
        farmers.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      return farmers;
    },
  });

export const milkFieldLabels: Record<string, string> = {
  session: 'Collected',
  date: 'Date',
  minute: 'Time',
  quantityMl: 'Milk',
  place: 'Place',
  container: 'Can or tanker',
  temperature: 'Temperature',
  fat: 'Fat',
  snf: 'SNF',
  notes: 'Notes',
  forDate: 'For delivery on',
};
const percentFields = [
  'fat',
  'snf',
  'standardFat',
  'standardSnf',
  'minFat',
  'maxFat',
  'minSnf',
  'maxSnf',
];
const dateFields = [
  'date',
  'forDate',
  'startsOn',
  'agreementFrom',
  'agreementUntil',
  'from',
  'to',
  'paidOn',
];

/** Writes a stored value the way people read it. Returns null for fields it does not know. */
export function showMilkField(key: string, value: unknown): string | null {
  if (typeof value === 'number') {
    if (percentFields.includes(key)) return formatPercent(value);
    if (key === 'temperature' || key === 'maxTemperature') return formatTemperature(value);
    if (key === 'quantityMl' || key === 'dailySupplyMl') return litres(value);
    if (key === 'minute') return formatMinutes(value);
  }
  if (typeof value === 'string') {
    if (dateFields.includes(key) && /^\d{4}-\d\d-\d\d$/.test(value)) return formatFullDate(value);
    if (key === 'session') return milkSessionLabels[value as MilkSession] ?? value;
  }
  return null;
}
