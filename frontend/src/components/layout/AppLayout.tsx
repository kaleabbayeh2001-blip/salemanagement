import { useState } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Package, ShoppingCart, Truck, DollarSign,
  Warehouse, Users, Map, BarChart3, FileText, LogOut, Menu, X,
  ClipboardList, AlertTriangle, Radio, ClipboardCheck, Boxes,
  Clock, UserCheck, ArrowLeftRight, TrendingUp,
} from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { UserRole } from '../../types';
import api from '../../api/client';
import BottomNav from './BottomNav';

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  // GM
  { to: '/dashboard',              label: 'GM Dashboard',      icon: <LayoutDashboard size={18} />, roles: ['GENERAL_MANAGER', 'SYSTEM_ADMIN'] },
  { to: '/gm/kpi',                 label: 'KPI',               icon: <TrendingUp size={18} />,      roles: ['GENERAL_MANAGER', 'SYSTEM_ADMIN'] },
  { to: '/gm/assign-orders',       label: 'Assign Orders',     icon: <UserCheck size={18} />,       roles: ['GENERAL_MANAGER', 'SYSTEM_ADMIN'] },

  { to: '/attendance',             label: 'Attendance',        icon: <Clock size={18} />,           roles: ['GENERAL_MANAGER', 'SYSTEM_ADMIN', 'SALES_PERSON', 'ORDER_BOOKER'] },
  // Order Booker
  { to: '/ob/dashboard',           label: 'My Dashboard',      icon: <LayoutDashboard size={18} />, roles: ['ORDER_BOOKER'] },
  { to: '/ob/create-order',        label: 'New Order (OB)',    icon: <ShoppingCart size={18} />,    roles: ['ORDER_BOOKER'] },
  { to: '/ob/orders',              label: 'My Orders',         icon: <ClipboardList size={18} />,   roles: ['ORDER_BOOKER'] },
  { to: '/ob/previous-day',        label: 'Yesterday Orders',  icon: <FileText size={18} />,        roles: ['ORDER_BOOKER', 'GENERAL_MANAGER'] },
  { to: '/ob/failed-follow-up',    label: 'Failed Follow-up',  icon: <AlertTriangle size={18} />,   roles: ['ORDER_BOOKER', 'GENERAL_MANAGER'] },
  { to: '/ob/visit-report',        label: 'Visit Report',      icon: <FileText size={18} />,        roles: ['ORDER_BOOKER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'] },
  // Sales Person
  { to: '/sp/dashboard',           label: 'My Dashboard',       icon: <LayoutDashboard size={18} />, roles: ['SALES_PERSON'] },
  { to: '/sp/create-order',        label: 'New Order (SP)',      icon: <ShoppingCart size={18} />,    roles: ['SALES_PERSON'] },
  { to: '/sp/deliveries',          label: "Today's Deliveries",  icon: <Truck size={18} />,           roles: ['SALES_PERSON', 'SYSTEM_ADMIN'] },
  { to: '/sp/cash',                label: 'Cash Record',          icon: <DollarSign size={18} />,     roles: ['SALES_PERSON', 'ACCOUNTANT'] },
  { to: '/sp/goods-return',        label: 'Return Goods',         icon: <ArrowLeftRight size={18} />, roles: ['SALES_PERSON'] },
  // Accountant
  { to: '/acc/dashboard',          label: 'Finance Dashboard', icon: <LayoutDashboard size={18} />, roles: ['ACCOUNTANT', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'] },
  { to: '/acc/stock',              label: 'Stock Review',       icon: <Boxes size={18} />,           roles: ['ACCOUNTANT', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'] },
  { to: '/acc/daily-report',       label: 'Daily Report',       icon: <FileText size={18} />,        roles: ['ACCOUNTANT'] },
  // Storekeeper
  { to: '/store/dashboard',        label: 'Stock Dashboard',    icon: <LayoutDashboard size={18} />, roles: ['STOREKEEPER'] },
  { to: '/store/goods-receiving',  label: 'Goods Receiving',    icon: <Package size={18} />,         roles: ['STOREKEEPER'] },
  { to: '/store/goods-issue',      label: 'Goods Issue (GIN)',  icon: <Warehouse size={18} />,       roles: ['STOREKEEPER'] },
  { to: '/store/goods-return',     label: 'Goods Return',       icon: <ArrowLeftRight size={18} />,  roles: ['STOREKEEPER'] },
  { to: '/store/daily-report',     label: 'Daily Report',       icon: <FileText size={18} />,        roles: ['STOREKEEPER'] },
  // Admin / Shared
  { to: '/admin/routes',           label: 'Routes',             icon: <Map size={18} />,             roles: ['SYSTEM_ADMIN', 'GENERAL_MANAGER'] },
  { to: '/admin/warehouses',       label: 'Warehouses',         icon: <Warehouse size={18} />,       roles: ['SYSTEM_ADMIN', 'GENERAL_MANAGER'] },
  { to: '/admin/outlets',          label: 'Outlets',            icon: <Map size={18} />,             roles: ['SYSTEM_ADMIN', 'GENERAL_MANAGER', 'ORDER_BOOKER', 'SALES_PERSON'] },
  { to: '/admin/tracking',         label: 'Live Tracking',      icon: <Radio size={18} />,           roles: ['SYSTEM_ADMIN', 'GENERAL_MANAGER', 'STOREKEEPER', 'ACCOUNTANT'] },
  { to: '/admin/products',         label: 'Products & SKU',     icon: <Package size={18} />,         roles: ['SYSTEM_ADMIN', 'GENERAL_MANAGER'] },
  { to: '/admin/users',            label: 'Users',              icon: <Users size={18} />,           roles: ['SYSTEM_ADMIN', 'GENERAL_MANAGER'] },
  { to: '/admin/customer-orders',  label: 'Customer Orders',    icon: <ClipboardCheck size={18} />,  roles: ['SYSTEM_ADMIN', 'GENERAL_MANAGER'] },
  { to: '/admin/receipts',         label: 'Daily Report',       icon: <FileText size={18} />,        roles: ['SYSTEM_ADMIN', 'GENERAL_MANAGER'] },
  { to: '/reports/sp-daily',       label: 'SP Daily Report',    icon: <FileText size={18} />,        roles: ['SYSTEM_ADMIN', 'GENERAL_MANAGER'] },
  { to: '/reports',                label: 'Reports',            icon: <BarChart3 size={18} />,       roles: ['GENERAL_MANAGER', 'ACCOUNTANT', 'SYSTEM_ADMIN'] },
];

const ROLE_LABELS: Record<UserRole, string> = {
  GENERAL_MANAGER: 'General Manager',
  SALES_PERSON: 'Sales Person',
  ORDER_BOOKER: 'Order Booker',
  ACCOUNTANT: 'Accountant',
  STOREKEEPER: 'Storekeeper',
  SYSTEM_ADMIN: 'System Admin',
};

const ROLE_COLORS: Record<UserRole, string> = {
  GENERAL_MANAGER: 'bg-purple-100 text-purple-800',
  SALES_PERSON: 'bg-blue-100 text-blue-800',
  ORDER_BOOKER: 'bg-green-100 text-green-800',
  ACCOUNTANT: 'bg-orange-100 text-orange-800',
  STOREKEEPER: 'bg-yellow-100 text-yellow-800',
  SYSTEM_ADMIN: 'bg-gray-100 text-gray-800',
};

export default function AppLayout() {
  const { user, logout: storeLogout } = useAuthStore();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const navItems = NAV_ITEMS.filter(item => user && item.roles.includes(user.role));

  const handleLogout = async () => {
    try {
      const refreshToken = useAuthStore.getState().refreshToken;
      await api.post('/auth/logout', { refreshToken });
    } finally {
      storeLogout();
      navigate('/login');
    }
  };

  return (
    <div className="flex flex-1 min-h-0 bg-gray-50 overflow-hidden">
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/40 z-20 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-30 w-64 flex flex-col transition-transform duration-300
          ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
        style={{ backgroundColor: '#0F766E', borderRight: '1px solid #0d6460' }}
      >
        {/* Logo */}
        <div className="h-12 flex items-center gap-3 px-4" style={{ borderBottom: '1px solid #0d6460' }}>
          <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ backgroundColor: '#CCFBF1' }}>
            <span className="font-bold text-sm" style={{ color: '#0F766E' }}>ST</span>
          </div>
          <div>
            <div className="text-sm font-bold text-white">Yihun Dms</div>
            <div className="text-xs" style={{ color: '#CCFBF1cc' }}>Four P Trading PLC</div>
          </div>
          <button className="ml-auto lg:hidden hover:opacity-70 text-white" onClick={() => setSidebarOpen(false)}>
            <X size={20} />
          </button>
        </div>

        {/* User info */}
        <div className="px-4 py-3" style={{ borderBottom: '1px solid #0d6460' }}>
          <div className="text-sm font-semibold text-white">{user?.name}</div>
          <div className="text-xs" style={{ color: '#CCFbf1aa' }}>{user?.employeeCode}</div>
          {user && (
            <span className={`badge mt-1 text-xs ${ROLE_COLORS[user.role]}`}>
              {ROLE_LABELS[user.role]}
            </span>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-2 px-2">
          {navItems.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium mb-0.5 transition-colors
                ${isActive ? 'bg-white/20' : 'hover:bg-white/10'}`
              }
              style={({ isActive }) => ({
                color: isActive ? '#CCFBF1' : '#e0fdf4',
                fontWeight: isActive ? 700 : 500,
              })}
            >
              {item.icon}
              {item.label}
            </NavLink>
          ))}
        </nav>

        {/* Logout */}
        <div className="p-3 pb-20 lg:pb-3" style={{ borderTop: '1px solid #0d6460' }}>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-sm font-medium transition-colors hover:bg-white/10"
            style={{ color: '#fca5a5' }}
          >
            <LogOut size={18} />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-12 bg-white border-b border-gray-200 flex items-center gap-4 px-3 shrink-0">
          <button className="lg:hidden p-2 rounded-lg hover:bg-gray-100 text-gray-600" onClick={() => setSidebarOpen(true)}>
            <Menu size={20} />
          </button>
          <div className="flex-1" />
          <div className="flex items-center gap-2 text-sm text-gray-600">
            <span className="hidden sm:block">{user?.name}</span>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto pb-14 lg:pb-0">
          <Outlet />
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
