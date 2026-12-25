import React, { Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import { UserRole } from './types';

// Layout — kept eager so the shell renders immediately
import AppLayout from './components/layout/AppLayout';

// Auth
const LoginPage = React.lazy(() => import('./pages/auth/LoginPage'));

// GM
const GmDashboard = React.lazy(() => import('./pages/gm/GmDashboard'));
const GmKpi = React.lazy(() => import('./pages/gm/GmKpi'));
const AssignOrders = React.lazy(() => import('./pages/gm/AssignOrders'));

// Order Booker
const ObDashboard = React.lazy(() => import('./pages/orderbooker/ObDashboard'));
const ObCreateOrder = React.lazy(() => import('./pages/orderbooker/ObCreateOrder'));
const ObOrders = React.lazy(() => import('./pages/orderbooker/ObOrders'));
const ObPreviousDayOrders = React.lazy(() => import('./pages/orderbooker/ObPreviousDayOrders'));
const ObFailedFollowUp = React.lazy(() => import('./pages/orderbooker/ObFailedFollowUp'));
const ObVisitReport = React.lazy(() => import('./pages/orderbooker/ObVisitReport'));

// Sales Person
const SpDashboard = React.lazy(() => import('./pages/salesperson/SpDashboard'));
const SpDeliveries = React.lazy(() => import('./pages/salesperson/SpDeliveries'));
const SpCash = React.lazy(() => import('./pages/salesperson/SpCash'));
const SpRouteMap = React.lazy(() => import('./pages/salesperson/SpRouteMap'));
const SpCreateOrder = React.lazy(() => import('./pages/salesperson/SpCreateOrder'));
const SpGoodsReturn = React.lazy(() => import('./pages/salesperson/SpGoodsReturn'));

// Accountant
const AccDashboard = React.lazy(() => import('./pages/accountant/AccDashboard'));
const AccStockReview = React.lazy(() => import('./pages/accountant/AccStockReview'));

// Storekeeper
const StoreDashboard = React.lazy(() => import('./pages/storekeeper/StoreDashboard'));
const StoreGoods = React.lazy(() => import('./pages/storekeeper/StoreGoods'));
const StoreGIN = React.lazy(() => import('./pages/storekeeper/StoreGIN'));
const StoreGoodsReturn = React.lazy(() => import('./pages/storekeeper/StoreGoodsReturn'));

// Admin
const AdminUsers = React.lazy(() => import('./pages/admin/AdminUsers'));
const AdminProducts = React.lazy(() => import('./pages/admin/AdminProducts'));
const AdminOutlets = React.lazy(() => import('./pages/admin/AdminOutlets'));
const AdminRoutes = React.lazy(() => import('./pages/admin/AdminRoutes'));
const LiveTracking = React.lazy(() => import('./pages/admin/LiveTracking'));
const AdminCustomerOrders = React.lazy(() => import('./pages/admin/AdminCustomerOrders'));
const AdminDailyReport = React.lazy(() => import('./pages/admin/AdminDailyReport'));
const AdminWarehouses = React.lazy(() => import('./pages/admin/AdminWarehouses'));
const StoreDailyReport = React.lazy(() => import('./pages/storekeeper/StoreDailyReport'));
const AccDailyReport = React.lazy(() => import('./pages/accountant/AccDailyReport'));
const SpDailyReport = React.lazy(() => import('./pages/reports/SpDailyReport'));

// Reports
const ReportsPage = React.lazy(() => import('./pages/reports/ReportsPage'));

// Attendance
const AttendancePage = React.lazy(() => import('./pages/attendance/AttendancePage'));

const ROLE_HOME: Record<UserRole, string> = {
  GENERAL_MANAGER: '/dashboard',
  SALES_PERSON: '/sp/dashboard',
  ORDER_BOOKER: '/ob/dashboard',
  ACCOUNTANT: '/acc/dashboard',
  STOREKEEPER: '/store/dashboard',
  SYSTEM_ADMIN: '/dashboard',
};

function ProtectedRoute({ children, roles }: { children: React.ReactNode; roles?: UserRole[] }) {
  const { isAuthenticated, user } = useAuthStore();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (roles && user && !roles.includes(user.role)) {
    return <Navigate to={ROLE_HOME[user.role]} replace />;
  }
  return <>{children}</>;
}

function RoleRedirect() {
  const { user } = useAuthStore();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={ROLE_HOME[user.role]} replace />;
}

/** Simple full-screen loading indicator shown while lazy chunks download */
function PageLoader() {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100vh',
        width: '100%',
      }}
    >
      <div
        style={{
          width: 40,
          height: 40,
          border: '4px solid #e5e7eb',
          borderTop: '4px solid #3b82f6',
          borderRadius: '50%',
          animation: 'spin 0.8s linear infinite',
        }}
      />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

export default function App() {
  const { isAuthenticated } = useAuthStore();

  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route
            path="/login"
            element={isAuthenticated ? <RoleRedirect /> : <LoginPage />}
          />
          <Route path="/" element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
            <Route index element={<RoleRedirect />} />

            {/* GM */}
            <Route path="dashboard" element={
              <ProtectedRoute roles={['GENERAL_MANAGER', 'SYSTEM_ADMIN']}>
                <GmDashboard />
              </ProtectedRoute>
            } />
            <Route path="gm/kpi" element={
              <ProtectedRoute roles={['GENERAL_MANAGER', 'SYSTEM_ADMIN']}>
                <GmKpi />
              </ProtectedRoute>
            } />
            <Route path="gm/assign-orders" element={
              <ProtectedRoute roles={['GENERAL_MANAGER', 'SYSTEM_ADMIN']}>
                <AssignOrders />
              </ProtectedRoute>
            } />
            <Route path="gm/route-assignments" element={<Navigate to="/admin/routes" replace />} />
            {/* Order Booker */}
            <Route path="ob/dashboard" element={
              <ProtectedRoute roles={['ORDER_BOOKER', 'SYSTEM_ADMIN']}>
                <ObDashboard />
              </ProtectedRoute>
            } />
            <Route path="ob/create-order" element={
              <ProtectedRoute roles={['ORDER_BOOKER']}>
                <ObCreateOrder />
              </ProtectedRoute>
            } />
            <Route path="ob/orders" element={
              <ProtectedRoute roles={['ORDER_BOOKER', 'SYSTEM_ADMIN']}>
                <ObOrders />
              </ProtectedRoute>
            } />
            <Route path="ob/previous-day" element={
              <ProtectedRoute roles={['ORDER_BOOKER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN']}>
                <ObPreviousDayOrders />
              </ProtectedRoute>
            } />
            <Route path="ob/failed-follow-up" element={
              <ProtectedRoute roles={['ORDER_BOOKER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN']}>
                <ObFailedFollowUp />
              </ProtectedRoute>
            } />
            <Route path="ob/visit-report" element={
              <ProtectedRoute roles={['ORDER_BOOKER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN']}>
                <ObVisitReport />
              </ProtectedRoute>
            } />

            {/* Sales Person */}
            <Route path="sp/dashboard" element={
              <ProtectedRoute roles={['SALES_PERSON', 'SYSTEM_ADMIN']}>
                <SpDashboard />
              </ProtectedRoute>
            } />
            <Route path="sp/create-order" element={
              <ProtectedRoute roles={['SALES_PERSON']}>
                <SpCreateOrder />
              </ProtectedRoute>
            } />
            <Route path="sp/deliveries" element={
              <ProtectedRoute roles={['SALES_PERSON', 'SYSTEM_ADMIN', 'GENERAL_MANAGER']}>
                <SpDeliveries />
              </ProtectedRoute>
            } />
            <Route path="sp/cash" element={
              <ProtectedRoute roles={['SALES_PERSON', 'ACCOUNTANT', 'SYSTEM_ADMIN']}>
                <SpCash />
              </ProtectedRoute>
            } />
            <Route path="sp/route-map" element={
              <ProtectedRoute roles={['SALES_PERSON', 'SYSTEM_ADMIN', 'GENERAL_MANAGER']}>
                <SpRouteMap />
              </ProtectedRoute>
            } />
            <Route path="sp/goods-return" element={
              <ProtectedRoute roles={['SALES_PERSON']}>
                <SpGoodsReturn />
              </ProtectedRoute>
            } />

            {/* Accountant */}
            <Route path="acc/dashboard" element={
              <ProtectedRoute roles={['ACCOUNTANT', 'SYSTEM_ADMIN', 'GENERAL_MANAGER']}>
                <AccDashboard />
              </ProtectedRoute>
            } />
            <Route path="acc/stock" element={
              <ProtectedRoute roles={['ACCOUNTANT', 'SYSTEM_ADMIN', 'GENERAL_MANAGER']}>
                <AccStockReview />
              </ProtectedRoute>
            } />

            {/* Storekeeper */}
            <Route path="store/dashboard" element={
              <ProtectedRoute roles={['STOREKEEPER', 'SYSTEM_ADMIN']}>
                <StoreDashboard />
              </ProtectedRoute>
            } />
            <Route path="store/goods-receiving" element={
              <ProtectedRoute roles={['STOREKEEPER', 'SYSTEM_ADMIN']}>
                <StoreGoods />
              </ProtectedRoute>
            } />
            <Route path="store/goods-issue" element={
              <ProtectedRoute roles={['STOREKEEPER', 'SALES_PERSON', 'SYSTEM_ADMIN']}>
                <StoreGIN />
              </ProtectedRoute>
            } />
            <Route path="store/goods-return" element={
              <ProtectedRoute roles={['STOREKEEPER', 'SYSTEM_ADMIN']}>
                <StoreGoodsReturn />
              </ProtectedRoute>
            } />

            {/* Admin */}
            <Route path="admin/users" element={
              <ProtectedRoute roles={['SYSTEM_ADMIN', 'GENERAL_MANAGER']}>
                <AdminUsers />
              </ProtectedRoute>
            } />
            <Route path="admin/routes" element={
              <ProtectedRoute roles={['SYSTEM_ADMIN', 'GENERAL_MANAGER']}>
                <AdminRoutes />
              </ProtectedRoute>
            } />
            <Route path="admin/warehouses" element={
              <ProtectedRoute roles={['SYSTEM_ADMIN', 'GENERAL_MANAGER']}>
                <AdminWarehouses />
              </ProtectedRoute>
            } />
            <Route path="admin/products" element={
              <ProtectedRoute roles={['SYSTEM_ADMIN', 'GENERAL_MANAGER']}>
                <AdminProducts />
              </ProtectedRoute>
            } />
            <Route path="admin/outlets" element={
              <ProtectedRoute roles={['SYSTEM_ADMIN', 'GENERAL_MANAGER', 'ORDER_BOOKER', 'SALES_PERSON']}>
                <AdminOutlets />
              </ProtectedRoute>
            } />
            {/* Live Tracking */}
            <Route path="admin/tracking" element={
              <ProtectedRoute roles={['SYSTEM_ADMIN', 'GENERAL_MANAGER', 'STOREKEEPER', 'ACCOUNTANT']}>
                <LiveTracking />
              </ProtectedRoute>
            } />

            {/* Customer Orders & Deliveries */}
            <Route path="admin/customer-orders" element={
              <ProtectedRoute roles={['SYSTEM_ADMIN', 'GENERAL_MANAGER']}>
                <AdminCustomerOrders />
              </ProtectedRoute>
            } />

            {/* Receipts & Records */}
            <Route path="admin/receipts" element={
              <ProtectedRoute roles={['GENERAL_MANAGER', 'SYSTEM_ADMIN']}>
                <AdminDailyReport />
              </ProtectedRoute>
            } />

            {/* Storekeeper Daily Report */}
            <Route path="store/daily-report" element={
              <ProtectedRoute roles={['STOREKEEPER', 'SYSTEM_ADMIN']}>
                <SpDailyReport />
              </ProtectedRoute>
            } />

            {/* Accountant Daily Report */}
            <Route path="acc/daily-report" element={
              <ProtectedRoute roles={['ACCOUNTANT', 'SYSTEM_ADMIN']}>
                <SpDailyReport />
              </ProtectedRoute>
            } />

            {/* SP Daily Report — GM/Admin standalone */}
            <Route path="reports/sp-daily" element={
              <ProtectedRoute roles={['GENERAL_MANAGER', 'SYSTEM_ADMIN']}>
                <SpDailyReport />
              </ProtectedRoute>
            } />

            {/* Attendance */}
            <Route path="attendance" element={
              <ProtectedRoute roles={['GENERAL_MANAGER', 'SYSTEM_ADMIN', 'SALES_PERSON', 'ORDER_BOOKER']}>
                <AttendancePage />
              </ProtectedRoute>
            } />

            {/* Reports */}
            <Route path="reports" element={
              <ProtectedRoute roles={['GENERAL_MANAGER', 'ACCOUNTANT', 'SYSTEM_ADMIN']}>
                <ReportsPage />
              </ProtectedRoute>
            } />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
