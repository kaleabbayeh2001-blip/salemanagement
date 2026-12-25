import { useQuery } from '@tanstack/react-query';
import { Navigation, WifiOff, ShoppingCart } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../../api/client';
import { useAuthStore } from '../../store/authStore';
import { OrderBookerKpi, Order } from '../../types';
import { format } from 'date-fns';
import { useLocationTracking } from '../../hooks/useLocationTracking';

function KpiBar({ label, value, target, color }: { label: string; value: number; target: number; color: string }) {
  const pct = Math.min((value / target) * 100, 100);
  return (
    <div>
      <div className="flex justify-between text-sm mb-1">
        <span className="text-gray-600">{label}</span>
        <span className="font-semibold">{value}/{target}</span>
      </div>
      <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
        <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function ObDashboard() {
  const { user } = useAuthStore();
  const today = format(new Date(), 'yyyy-MM-dd');

  // Share GPS location with the manager map while this dashboard is open
  const tracking = useLocationTracking({ intervalMs: 60_000 });

  const { data: kpi, isLoading: kpiLoading } = useQuery<OrderBookerKpi>({
    queryKey: ['kpi-ob', user?.id, today],
    queryFn: async () => {
      const res = await api.get(`/reports/kpi/order-booker?orderBookerId=${user?.id}&date=${today}`);
      return res.data;
    },
    enabled: !!user?.id,
    refetchInterval: 30_000,
  });

  const { data: todayOrders } = useQuery<Order[]>({
    queryKey: ['ob-today-orders', today],
    queryFn: async () => {
      const res = await api.get('/orders/my');
      return res.data;
    },
  });

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div>
        <h1>Good morning, {user?.name?.split(' ')[0]} 👋</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          {new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
        </p>
      </div>

      {/* Location Tracking Status Banner */}
      {tracking.active ? (
        <div className="card flex items-center gap-3 bg-green-50 border border-green-200 text-green-800">
          <Navigation size={18} className="shrink-0 animate-pulse" />
          <div className="flex-1 text-sm">
            <span className="font-semibold">Live tracking active</span> — managers can see your location
          </div>
          <div className="text-xs text-green-600">
            {tracking.lastPingAt ? format(tracking.lastPingAt, 'HH:mm:ss') : '—'}
          </div>
        </div>
      ) : tracking.error ? (
        <div className="card flex items-center gap-3 bg-amber-50 border border-amber-200 text-amber-800">
          <WifiOff size={18} className="shrink-0" />
          <div className="flex-1 text-sm">
            <span className="font-semibold">Location sharing disabled</span>
            <div className="text-xs mt-0.5">{tracking.error}</div>
          </div>
        </div>
      ) : null}



      {/* KPI Progress */}
      {kpiLoading ? (
        <div className="card flex items-center justify-center py-8 gap-2 text-gray-400">
          <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-primary-600" />
          <span className="text-sm">Loading KPI…</span>
        </div>
      ) : kpi && (
        <div className="card">
          <h2 className="text-base font-semibold mb-4">Today's KPI Progress</h2>
          <div className="space-y-4">
            <KpiBar label="Outlets Visited" value={kpi.outletsVisited} target={kpi.visitTarget} color="bg-blue-500" />
            <KpiBar label="Productive Outlets" value={kpi.productiveOutlets} target={kpi.productiveTarget} color="bg-green-500" />
          </div>
          <div className="grid grid-cols-3 gap-4 mt-4 pt-4 border-t border-gray-100">
            <div className="text-center">
              <div className="text-xl font-bold text-gray-900">{kpi.ordersCreated}</div>
              <div className="text-xs text-gray-500">Orders Created</div>
            </div>
            <div className="text-center">
              <div className="text-xl font-bold text-gray-900">{kpi.boxesOrdered}</div>
              <div className="text-xs text-gray-500">Boxes Ordered</div>
            </div>
            <div className="text-center">
              <div className={`text-xl font-bold ${parseFloat(kpi.avgOrderBoxes) >= kpi.avgOrderTarget ? 'text-green-600' : 'text-orange-600'}`}>
                {kpi.avgOrderBoxes}
              </div>
              <div className="text-xs text-gray-500">Avg Order (target: {kpi.avgOrderTarget})</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 mt-4 pt-4 border-t border-gray-100">
            <div className="text-center">
              <div className="text-xl font-bold text-blue-600">{kpi.previousDayFollowUps}</div>
              <div className="text-xs text-gray-500">Follow-ups Done</div>
            </div>
            <div className="text-center">
              <div className="text-xl font-bold text-green-600">{kpi.failedDeliveriesFollowedUp}</div>
              <div className="text-xs text-gray-500">Failures Resolved</div>
            </div>
          </div>
        </div>
      )}

      {/* Today's Orders List */}
      <div className="card">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold">Today's Orders</h2>
          <Link to="/ob/orders" className="text-sm text-primary-600 hover:underline">View all</Link>
        </div>
        {todayOrders?.length === 0 && (
          <div className="text-center py-8 text-gray-400">
            <ShoppingCart size={32} className="mx-auto mb-2 opacity-50" />
            <p className="text-sm">No orders created today yet</p>
            <Link to="/ob/create-order" className="btn-primary btn-sm mt-3 inline-flex">
              Create First Order
            </Link>
          </div>
        )}
        {todayOrders && todayOrders.length > 0 && (
          <div className="space-y-2">
            {todayOrders.map((order) => (
              <div key={order.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <div>
                  <div className="text-sm font-medium text-gray-900">{order.outlet?.name}</div>
                  <div className="text-xs text-gray-500">{order.orderNumber} · {order.totalBoxes} boxes</div>
                </div>
                <StatusBadge status={order.status} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    DRAFT: 'badge-gray', SUBMITTED: 'badge-blue', CONFIRMED: 'badge-blue',
    APPROVED: 'badge-green', READY_FOR_DELIVERY: 'badge-green',
    DISPATCHED: 'badge-yellow', DELIVERED: 'badge-green',
    PARTIALLY_DELIVERED: 'badge-yellow', FAILED: 'badge-red', CANCELLED: 'badge-gray',
  };
  return <span className={map[status] || 'badge-gray'}>{status.replace(/_/g, ' ')}</span>;
}
