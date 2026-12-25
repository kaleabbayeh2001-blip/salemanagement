import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, ShoppingCart, Truck, DollarSign, ArrowLeftRight,
  ClipboardList, AlertTriangle, Map, Package, Warehouse,
  FileText, UserCheck, Radio, Users, Boxes, BarChart3,
  ClipboardCheck, Clock,
} from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { UserRole } from '../../types';

interface BottomNavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
}

const BOTTOM_NAV_ITEMS: Record<UserRole, BottomNavItem[]> = {
  SALES_PERSON: [
    { to: '/sp/dashboard',    label: 'Home',       icon: <LayoutDashboard size={20} /> },
    { to: '/sp/deliveries',   label: 'Deliveries', icon: <Truck size={20} /> },
    { to: '/sp/create-order', label: 'New Order',  icon: <ShoppingCart size={20} /> },
    { to: '/sp/cash',         label: 'Cash',       icon: <DollarSign size={20} /> },
    { to: '/sp/goods-return', label: 'Return',     icon: <ArrowLeftRight size={20} /> },
  ],
  ORDER_BOOKER: [
    { to: '/ob/dashboard',        label: 'Home',      icon: <LayoutDashboard size={20} /> },
    { to: '/ob/create-order',     label: 'New Order', icon: <ShoppingCart size={20} /> },
    { to: '/ob/orders',           label: 'Orders',    icon: <ClipboardList size={20} /> },
    { to: '/ob/failed-follow-up', label: 'Follow-up', icon: <AlertTriangle size={20} /> },
    { to: '/admin/outlets',       label: 'Outlets',   icon: <Map size={20} /> },
  ],
  STOREKEEPER: [
    { to: '/store/dashboard',       label: 'Home',     icon: <LayoutDashboard size={20} /> },
    { to: '/store/goods-receiving', label: 'Goods In', icon: <Package size={20} /> },
    { to: '/store/goods-issue',     label: 'GIN',      icon: <Warehouse size={20} /> },
    { to: '/store/goods-return',    label: 'Return',   icon: <ArrowLeftRight size={20} /> },
    { to: '/store/daily-report',    label: 'Report',   icon: <FileText size={20} /> },
  ],
  GENERAL_MANAGER: [
    { to: '/dashboard',        label: 'Home',     icon: <LayoutDashboard size={20} /> },
    { to: '/admin/routes',     label: 'Routes',   icon: <Map size={20} /> },
    { to: '/gm/assign-orders', label: 'Assign',   icon: <UserCheck size={20} /> },
    { to: '/admin/tracking',   label: 'Tracking', icon: <Radio size={20} /> },
    { to: '/reports',          label: 'Reports',  icon: <BarChart3 size={20} /> },
  ],
  SYSTEM_ADMIN: [
    { to: '/dashboard',      label: 'Dashboard',  icon: <LayoutDashboard size={20} /> },
    { to: '/attendance',     label: 'Attendance', icon: <Clock size={20} /> },
    { to: '/admin/receipts', label: 'Daily',      icon: <FileText size={20} /> },
    { to: '/acc/stock',      label: 'Stock',      icon: <Boxes size={20} /> },
    { to: '/admin/tracking', label: 'Tracking',   icon: <Radio size={20} /> },
  ],
  ACCOUNTANT: [
    { to: '/acc/dashboard',    label: 'Home',    icon: <LayoutDashboard size={20} /> },
    { to: '/sp/cash',          label: 'Cash',    icon: <DollarSign size={20} /> },
    { to: '/acc/stock',        label: 'Stock',   icon: <Boxes size={20} /> },
    { to: '/acc/daily-report', label: 'Report',  icon: <FileText size={20} /> },
    { to: '/reports',          label: 'Reports', icon: <BarChart3 size={20} /> },
  ],
};

export default function BottomNav() {
  const { user } = useAuthStore();
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('visualViewport' in window)) return;
    const vv = window.visualViewport!;
    const handleResize = () => {
      setKeyboardOpen(vv.height < window.innerHeight * 0.75);
    };
    vv.addEventListener('resize', handleResize);
    return () => vv.removeEventListener('resize', handleResize);
  }, []);

  if (!user || keyboardOpen) return null;

  const items = BOTTOM_NAV_ITEMS[user.role];
  if (!items) return null;

  return (
    <nav
      className="lg:hidden print:hidden fixed bottom-0 left-0 right-0 z-40"
      style={{
        backgroundColor: '#ffffff',
        borderTop: '1px solid #e5e7eb',
        boxShadow: '0 -4px 20px rgba(0,0,0,0.08)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div className="flex items-end h-14 px-1">
        {items.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            className="flex flex-col items-center justify-end flex-1 pb-2"
            style={{ gap: 0 }}
          >
            {({ isActive }) => (
              <>
                {/* Floating chip — lifts up when active */}
                <span
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 44,
                    height: 28,
                    borderRadius: 14,
                    backgroundColor: isActive ? '#0F766E' : 'transparent',
                    color: isActive ? '#ffffff' : '#9ca3af',
                    transform: isActive ? 'translateY(-5px)' : 'translateY(0)',
                    transition: 'transform 0.2s ease, background-color 0.2s, color 0.2s',
                    marginBottom: isActive ? 2 : 5,
                  }}
                >
                  {item.icon}
                </span>

                {/* Label — only visible on active tab */}
                <span
                  style={{
                    fontSize: 9,
                    fontWeight: 600,
                    color: '#0F766E',
                    lineHeight: 1,
                    opacity: isActive ? 1 : 0,
                    transform: isActive ? 'translateY(0)' : 'translateY(4px)',
                    transition: 'opacity 0.2s ease, transform 0.2s ease',
                    pointerEvents: 'none',
                    height: 11,
                  }}
                >
                  {item.label}
                </span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
