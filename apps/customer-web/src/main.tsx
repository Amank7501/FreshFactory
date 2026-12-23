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
import { DeliveryTimesPage } from './pages/delivery-times.js';
import { HomePage } from './pages/home.js';
import { LegalPage } from './pages/legal.js';
import { LoginPage } from './pages/login.js';
import { NotFoundPage } from './pages/not-found.js';
import { ProductPage } from './pages/product.js';
import { WelcomePage } from './pages/welcome.js';
import { RequireCustomer } from './session.js';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/products/:slug', element: <ProductPage /> },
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
