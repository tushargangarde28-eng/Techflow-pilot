import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/layouts/AppShell';
import { AdminLayout } from '@/layouts/AdminLayout';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { PlatformAdminRoute } from '@/routes/PlatformAdminRoute';
import { LoginPage } from '@/pages/auth/LoginPage';

const AdminDashboardPage = lazy(() =>
  import('@/pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);
const AddBusinessPage = lazy(() =>
  import('@/pages/admin/AddBusinessPage').then((m) => ({ default: m.AddBusinessPage }))
);
const BusinessDetailsPage = lazy(() =>
  import('@/pages/admin/BusinessDetailsPage').then((m) => ({ default: m.BusinessDetailsPage }))
);
const PlatformAuditPage = lazy(() =>
  import('@/pages/admin/PlatformAuditPage').then((m) => ({ default: m.PlatformAuditPage }))
);
const InvoiceEditorPage = lazy(() =>
  import('@/pages/admin/InvoiceEditorPage').then((m) => ({ default: m.InvoiceEditorPage }))
);

const DashboardPage = lazy(() =>
  import('@/pages/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const TablesPage = lazy(() =>
  import('@/pages/tables/TablesPage').then((m) => ({ default: m.TablesPage }))
);
const OrdersPage = lazy(() =>
  import('@/pages/orders/OrdersPage').then((m) => ({ default: m.OrdersPage }))
);
const BillingPage = lazy(() =>
  import('@/pages/billing/BillingPage').then((m) => ({ default: m.BillingPage }))
);
const MenuPage = lazy(() =>
  import('@/pages/menu/MenuPage').then((m) => ({ default: m.MenuPage }))
);
const InventoryPage = lazy(() =>
  import('@/pages/inventory/InventoryPage').then((m) => ({ default: m.InventoryPage }))
);
const ExpensesPage = lazy(() =>
  import('@/pages/expenses/ExpensesPage').then((m) => ({ default: m.ExpensesPage }))
);
const ReportsPage = lazy(() =>
  import('@/pages/reports/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const CustomersPage = lazy(() =>
  import('@/pages/customers/CustomersPage').then((m) => ({ default: m.CustomersPage }))
);
const AuditPage = lazy(() =>
  import('@/pages/audit/AuditPage').then((m) => ({ default: m.AuditPage }))
);
const SettingsPage = lazy(() =>
  import('@/pages/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

function RouteFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <div className="h-7 w-7 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          {/* Super Admin Control Plane */}
          <Route element={<PlatformAdminRoute />}>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<AdminDashboardPage />} />
              <Route path="businesses/new" element={<AddBusinessPage />} />
              <Route path="businesses/:businessId" element={<BusinessDetailsPage />} />
              <Route path="businesses/:businessId/invoice" element={<InvoiceEditorPage />} />
              <Route path="invoices" element={<InvoiceEditorPage />} />
              <Route path="audit" element={<PlatformAuditPage />} />
            </Route>
          </Route>

          <Route element={<ProtectedRoute />}>
            <Route element={<AppShell />}>
              <Route path="/" element={<DashboardPage />} />

              <Route element={<ProtectedRoute requiredPermission="tables.view" />}>
                <Route path="/tables" element={<TablesPage />} />
              </Route>

              <Route element={<ProtectedRoute requiredPermission="billing.view" />}>
                <Route path="/billing" element={<BillingPage />} />
                <Route path="/orders" element={<OrdersPage />} />
              </Route>

              <Route element={<ProtectedRoute requiredPermission="menu.view" />}>
                <Route path="/menu" element={<MenuPage />} />
              </Route>

              <Route element={<ProtectedRoute requiredPermission="inventory.view" />}>
                <Route path="/inventory" element={<InventoryPage />} />
              </Route>

              <Route element={<ProtectedRoute requiredPermission="expenses.view" />}>
                <Route path="/expenses" element={<ExpensesPage />} />
              </Route>

              <Route element={<ProtectedRoute requiredPermission="reports.view_operational" />}>
                <Route path="/reports" element={<ReportsPage />} />
              </Route>

              <Route element={<ProtectedRoute requiredPermission="customers.manage" />}>
                <Route path="/customers" element={<CustomersPage />} />
              </Route>

              <Route element={<ProtectedRoute requiredPermission="audit.view" />}>
                <Route path="/audit" element={<AuditPage />} />
              </Route>

              <Route element={<ProtectedRoute requiredPermission="settings.manage" />}>
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
