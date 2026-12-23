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
