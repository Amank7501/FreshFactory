import { SystemStatus } from '@freshfactory/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import './index.css';
import { PlainLayout, StaffLayout } from './layout.js';
import { AcceptInvitationPage } from './pages/accept-invitation.js';
import { AuditPage } from './pages/audit.js';
import { CollectionPage, CorrectCollectionPage, NewCollectionPage } from './pages/collection.js';
import { CollectionsPage, MilkSummaryPage } from './pages/collections.js';
import { FarmerPage } from './pages/farmer.js';
import { EditFarmerPage, NewFarmerPage } from './pages/farmer-form.js';
import { FarmersPage } from './pages/farmers.js';
import { SettlementPage } from './pages/settlement.js';
import { SettlementsPage } from './pages/settlements.js';
import { BatchPage } from './pages/batch.js';
import { CorrectBatchPage, NewBatchPage } from './pages/batch-form.js';
import { BatchesPage } from './pages/batches.js';
import { MaterialsPage } from './pages/materials.js';
import { ProductionPlanPage } from './pages/production-plan.js';
import { BulkStockPage, StockChangesPage, StockPage } from './pages/stock.js';
import { QualitySettingsPage } from './pages/quality-settings.js';
import { RecallPage } from './pages/recall.js';
import { RecallsPage } from './pages/recalls.js';
import { BalanceReturnsPage } from './pages/balance-returns.js';
import { DeliveryAreaPage, NewDeliveryAreaPage } from './pages/delivery-area.js';
import { DeliveryPage } from './pages/delivery.js';
import { CustomerPage } from './pages/customer.js';
import { CustomersPage } from './pages/customers.js';
import { DemandPage } from './pages/demand.js';
import { HomePage } from './pages/home.js';
import { LoginPage } from './pages/login.js';
import { NotFoundPage } from './pages/not-found.js';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/password-reset.js';
import { OrderPage } from './pages/order.js';
import { OrdersPage } from './pages/orders.js';
import { PlanPage } from './pages/plan.js';
import { PlansPage } from './pages/plans.js';
import { PreparationPage } from './pages/preparation.js';
import { NewProductPage, ProductPage } from './pages/product.js';
import { ProductsPage } from './pages/products.js';
import { RefundRequestsPage } from './pages/refund-requests.js';
import { SetupTwoFactorPage } from './pages/setup-two-factor.js';
import { StaffPage } from './pages/staff.js';
import { TicketPage } from './pages/ticket.js';
import { TicketsPage } from './pages/tickets.js';
import { RequirePermission, RequireStaff } from './session.js';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
const router = createBrowserRouter([
  {
    element: <PlainLayout />,
    children: [
      { path: '/status', element: <SystemStatus /> },
      { path: '/login', element: <LoginPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
      { path: '/accept-invitation', element: <AcceptInvitationPage /> },
      {
        element: <RequireStaff allowWithoutTwoFactor />,
        children: [{ path: '/setup-2fa', element: <SetupTwoFactorPage /> }],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    element: <RequireStaff />,
    children: [
      {
        element: <StaffLayout />,
        children: [
          { path: '/', element: <HomePage /> },
          {
            element: <RequirePermission permission="staff.manage" />,
            children: [{ path: '/staff', element: <StaffPage /> }],
          },
          {
            element: <RequirePermission permission="orders.view" />,
            children: [
              { path: '/orders', element: <OrdersPage /> },
              { path: '/orders/:id', element: <OrderPage /> },
              { path: '/preparation', element: <PreparationPage /> },
            ],
          },
          {
            element: <RequirePermission permission="customer.view" />,
            children: [
              { path: '/customers', element: <CustomersPage /> },
              { path: '/customers/:id', element: <CustomerPage /> },
              { path: '/plans', element: <PlansPage /> },
              { path: '/plans/:id', element: <PlanPage /> },
            ],
          },
          {
            element: <RequirePermission permission="tickets.handle" />,
            children: [
              { path: '/tickets', element: <TicketsPage /> },
              { path: '/tickets/:id', element: <TicketPage /> },
              { path: '/refund-requests', element: <RefundRequestsPage /> },
              { path: '/balance-returns', element: <BalanceReturnsPage /> },
            ],
          },
          {
            element: <RequirePermission permission="supply.plan" />,
            children: [{ path: '/demand', element: <DemandPage /> }],
          },
          {
            element: <RequirePermission permission="farmers.view" />,
            children: [
              { path: '/farmers', element: <FarmersPage /> },
              { path: '/farmers/:id', element: <FarmerPage /> },
              { path: '/collections', element: <CollectionsPage /> },
              { path: '/collections/summary', element: <MilkSummaryPage /> },
              { path: '/collections/:id', element: <CollectionPage /> },
            ],
          },
          {
            element: <RequirePermission permission="milk.record" />,
            children: [
              { path: '/collections/new', element: <NewCollectionPage /> },
              { path: '/collections/:id/correct', element: <CorrectCollectionPage /> },
            ],
          },
          {
            element: <RequirePermission permission="batches.view" />,
            children: [
              { path: '/batches', element: <BatchesPage /> },
              { path: '/batches/:id', element: <BatchPage /> },
              { path: '/stock', element: <StockPage /> },
              { path: '/stock/bulk', element: <BulkStockPage /> },
              { path: '/stock/materials', element: <MaterialsPage /> },
              { path: '/stock/plan', element: <ProductionPlanPage /> },
              { path: '/stock/changes', element: <StockChangesPage /> },
              { path: '/recalls', element: <RecallsPage /> },
              { path: '/recalls/:id', element: <RecallPage /> },
            ],
          },
          {
            element: <RequirePermission permission="batches.record" />,
            children: [
              { path: '/batches/new', element: <NewBatchPage /> },
              { path: '/batches/:id/correct', element: <CorrectBatchPage /> },
            ],
          },
          {
            element: <RequirePermission permission="quality.manage" />,
            children: [{ path: '/quality', element: <QualitySettingsPage /> }],
          },
          {
            element: <RequirePermission permission="farmers.manage" />,
            children: [
              { path: '/farmers/new', element: <NewFarmerPage /> },
              { path: '/farmers/:id/edit', element: <EditFarmerPage /> },
            ],
          },
          {
            element: <RequirePermission permission="settlements.prepare" />,
            children: [
              { path: '/settlements', element: <SettlementsPage /> },
              { path: '/settlements/:id', element: <SettlementPage /> },
            ],
          },
          {
            element: <RequirePermission permission="catalogue.view" />,
            children: [
              { path: '/products', element: <ProductsPage /> },
              { path: '/products/:id', element: <ProductPage /> },
            ],
          },
          {
            element: <RequirePermission permission="catalogue.manage" />,
            children: [{ path: '/products/new', element: <NewProductPage /> }],
          },
          {
            element: <RequirePermission permission="delivery.view" />,
            children: [
              { path: '/delivery', element: <DeliveryPage /> },
              { path: '/delivery/:id', element: <DeliveryAreaPage /> },
            ],
          },
          {
            element: <RequirePermission permission="delivery.manage" />,
            children: [{ path: '/delivery/new', element: <NewDeliveryAreaPage /> }],
          },
          {
            element: <RequirePermission permission="audit.view" />,
            children: [{ path: '/audit', element: <AuditPage /> }],
          },
        ],
      },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
