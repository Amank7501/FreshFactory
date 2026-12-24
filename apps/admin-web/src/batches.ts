import {
  batchOverviewSchema,
  batchSchema,
  formatFullDate,
  formatTemperature,
  qualitySettingsSchema,
  stockChangeLabels,
  testKindLabels,
  testStageLabels,
  type ProductUnit,
  type StockChangeKind,
  type TestKind,
  type TestStage,
} from '@freshfactory/contracts';
import { apiGet } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { decimalOrNull } from './numbers.js';

export const useBatch = (id: string) =>
  useQuery({
    queryKey: ['batches', 'one', id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/batches/${encodeURIComponent(id)}`, batchSchema, signal),
  });

export const useBatchOverview = () =>
  useQuery({
    queryKey: ['batches', 'overview'],
    queryFn: ({ signal }) => apiGet('/admin/batches/overview', batchOverviewSchema, signal),
    refetchInterval: 60_000,
  });

export const useQualitySettings = () =>
  useQuery({
    queryKey: ['batches', 'settings'],
    queryFn: ({ signal }) => apiGet('/admin/quality-settings', qualitySettingsSchema, signal),
  });

/** Amounts are typed in litres, kilograms or pieces, and kept in millilitres, grams or pieces. */
export const largeUnits: Record<ProductUnit, { name: string; places: number }> = {
  ML: { name: 'litres', places: 3 },
  G: { name: 'kilograms', places: 3 },
  PIECE: { name: 'pieces', places: 0 },
};

/** Whole numbers for a form. Empty text means not known. */
export const wholeOrNull = (value: unknown) => decimalOrNull(value, 0);
export const asDecimal = (value: number | null | undefined, places: number) =>
  value === null || value === undefined ? '' : value / 10 ** places;

export const batchFieldLabels: Record<string, string> = {
  productId: 'Product ID',
  processorId: 'Processor ID',
  reference: "Processor's reference",
  operator: 'Responsible person',
  heatTemperature: 'Heated to',
  holdSeconds: 'Seconds at that heat',
  coolTemperature: 'Cooled to',
  output: 'Produced',
  milk: 'Milk used',
  packs: 'Packs',
  packedOn: 'Packed on',
  useBy: 'Use by',
  code: 'Code on the pack',
  packagingLot: 'Packaging lot',
  orders: 'Orders',
  minHeatTemperature: 'Lowest heating temperature',
  minHoldSeconds: 'Shortest heating time in seconds',
  maxCoolTemperature: 'Highest temperature after cooling',
  shelfLifeDays: 'Shelf life in days',
  licenceNumber: 'Licence number',
  licenceExpiresOn: 'Licence expires on',
  address: 'Address',
  contactName: 'Contact person',
  method: 'Method',
  stage: 'For',
  kind: 'Result',
  min: 'Lowest',
  max: 'Highest',
  required: 'Required',
  test: 'Test',
  passed: 'Passed',
  customers: 'Customers',
  materials: 'Materials',
  byProducts: 'By-products',
  amount: 'Amount',
  stockChange: 'What happened',
  storagePlace: 'Storage place',
  supplier: 'Supplier',
  quantity: 'Amount (ml, g or pieces)',
  warnBelow: 'Warn below (ml, g or pieces)',
  recipe: 'Recipe',
  expiryWarningDays: 'Days to warn before packs expire',
  planDays: 'Days to plan ahead',
};
const dates = ['packedOn', 'useBy', 'licenceExpiresOn'];

/** Writes a stored value the way people read it. Returns null for fields it does not know. */
export function showBatchField(key: string, value: unknown): string | null {
  if (typeof value === 'number') {
    if (/^(heat|cool|minHeat|maxCool)Temperature$/.test(key)) return formatTemperature(value);
    if (key === 'min' || key === 'max') return String(value / 1000);
  }
  if (key === 'stage') return testStageLabels[value as TestStage] ?? String(value);
  if (key === 'kind') return testKindLabels[value as TestKind] ?? String(value);
  if (key === 'stockChange') return stockChangeLabels[value as StockChangeKind] ?? String(value);
  if (typeof value === 'string' && dates.includes(key)) return formatFullDate(value);
  return null;
}
