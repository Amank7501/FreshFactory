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
import { HomePage } from './pages/home.js';
import { LoginPage } from './pages/login.js';
import { NotFoundPage } from './pages/not-found.js';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/password-reset.js';
import { SetupTwoFactorPage } from './pages/setup-two-factor.js';
import { StaffPage } from './pages/staff.js';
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
