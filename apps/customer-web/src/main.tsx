import { SystemStatus } from '@freshfactory/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import './index.css';
import { Layout } from './layout.js';
import { AccountPage } from './pages/account.js';
import { AddressesPage } from './pages/addresses.js';
import { BalancePage } from './pages/balance.js';
import { CartPage } from './pages/cart.js';
import { CheckoutPage } from './pages/checkout.js';
import { DeliveryTimesPage } from './pages/delivery-times.js';
import { HomePage } from './pages/home.js';
import { LegalPage } from './pages/legal.js';
import { LoginPage } from './pages/login.js';
import { MessagesPage } from './pages/messages.js';
import { NotFoundPage } from './pages/not-found.js';
import { OrderPage } from './pages/order.js';
import { OrdersPage } from './pages/orders.js';
import { NewPlanPage } from './pages/new-plan.js';
import { PlanPage } from './pages/plan.js';
import { PlansPage } from './pages/plans.js';
import { ProductPage } from './pages/product.js';
import { ReportPage } from './pages/report.js';
import { SupportPage } from './pages/support.js';
import { TicketPage } from './pages/ticket.js';
import { WelcomePage } from './pages/welcome.js';
import { RequireCustomer } from './session.js';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/products/:slug', element: <ProductPage /> },
      { path: '/cart', element: <CartPage /> },
      { path: '/delivery-times', element: <DeliveryTimesPage /> },
      { path: '/login', element: <LoginPage /> },
      { path: '/terms', element: <LegalPage title="Terms" /> },
      { path: '/privacy', element: <LegalPage title="Privacy notice" /> },
      { path: '/status', element: <SystemStatus /> },
      {
        element: <RequireCustomer allowIncomplete />,
        children: [{ path: '/welcome', element: <WelcomePage /> }],
      },
      {
        element: <RequireCustomer />,
        children: [
          { path: '/account', element: <AccountPage /> },
          { path: '/addresses', element: <AddressesPage /> },
          { path: '/checkout', element: <CheckoutPage /> },
          { path: '/orders', element: <OrdersPage /> },
          { path: '/orders/:id', element: <OrderPage /> },
          { path: '/orders/:id/report', element: <ReportPage /> },
          { path: '/products/:slug/subscribe', element: <NewPlanPage /> },
          { path: '/plans', element: <PlansPage /> },
          { path: '/plans/:id', element: <PlanPage /> },
          { path: '/balance', element: <BalancePage /> },
          { path: '/support', element: <SupportPage /> },
          { path: '/support/:id', element: <TicketPage /> },
          { path: '/messages', element: <MessagesPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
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
