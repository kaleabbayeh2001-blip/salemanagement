import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigation, WifiOff, Package, AlertTriangle, Clock, ChevronRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../../api/client';
import { useAuthStore } from '../../store/authStore';
import { SalespersonKpi, Delivery, SalespersonStock, StockAlert } from '../../types';
import { format } from 'date-fns';
import { useLocationTracking } from '../../hooks/useLocationTracking';

function KpiBar({ label, value, target, color }: { label: string; value: number; target: number; color: string }) {
  const pct = Math.min((value / target) * 100, 100);
  const achieved = value >= target;
  return (
    <div>
      <div className="flex justify-between text-sm mb-1">
        <span className="text-gray-600">{label}</span>
        <span className={`font-semibold ${achieved ? 'text-green-600' : 'text-orange-600'}`}>
          {value}/{target} {achieved ? '✓' : ''}
        </span>
      </div>
      <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
        <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function SpDashboard() {
  const { user } = useAuthStore();
  const today = format(new Date(), 'yyyy-MM-dd');
  const tracking = useLocationTracking({ intervalMs: 60_000 });
  const navigate = useNavigate();

  const { data: kpi, isLoading: kpiLoading } = useQuery<SalespersonKpi>({
    queryKey: ['kpi-sp', user?.id, today],
    queryFn: async () => (await api.get(`/reports/kpi/salesperson?salespersonId=${user?.id}&date=${today}`)).data,
    enabled: !!user?.id,
    refetchInterval: 30_000,
  });

  const { data: todayDeliveries } = useQuery<Delivery[]>({
    queryKey: ['sp-today-deliveries'],
    queryFn: async () => (await api.get('/deliveries/today')).data,
  });

  // Overdue pending deliveries (scheduled before today, still PENDING)
  // Backend already restricts to this salesperson's own deliveries for SALES_PERSON role.
  const { data: overdueRaw } = useQuery<{ data: Delivery[] }>({
    queryKey: ['sp-overdue-deliveries', user?.id],
    queryFn: async () => (await api.get('/deliveries?status=PENDING&limit=500')).data,
    enabled: !!user?.id,
    refetchInterval: 60_000,
  });

  const overdueDeliveries = useMemo(() => {
    if (!overdueRaw?.data) return [];
    return overdueRaw.data.filter(d => d.scheduledDate.slice(0, 10) < today);
  }, [overdueRaw, today]);

  // Live carried stock for this salesperson
  const { data: myStock } = useQuery<SalespersonStock[]>({
    queryKey: ['sp-stock', user?.id],
    queryFn: async () => (await api.get('/inventory/salesperson-stock')).data,
    enabled: !!user?.id,
    refetchInterval: 60_000,
  });

  // Unresolved stock alerts
  const { data: myAlerts } = useQuery<StockAlert[]>({
    queryKey: ['sp-alerts', user?.id],
    queryFn: async () => (await api.get('/inventory/stock-alerts?resolved=false')).data,
    enabled: !!user?.id,
    refetchInterval: 60_000,
  });

  const pending = todayDeliveries?.filter(d => d.status === 'PENDING' || d.status === 'IN_TRANSIT') || [];
  const done = todayDeliveries?.filter(d => d.status === 'DELIVERED') || [];
  const failed = todayDeliveries?.filter(d => d.status === 'FAILED') || [];

  // Group stock by product — sum qty across batches, flag below-minimum if any batch is low.
  const groupedStock = useMemo(() => {
    if (!myStock) return undefined;
    const map = new Map<string, SalespersonStock>();
    for (const s of myStock) {
      const existing = map.get(s.productId);
      if (existing) {
        existing.qtyBoxes += s.qtyBoxes;
        if (s.isBelowMinimum) existing.isBelowMinimum = true;
      } else {
        map.set(s.productId, { ...s });
      }
    }
    return Array.from(map.values());
  }, [myStock]);

  const belowMin = groupedStock?.filter(s => s.isBelowMinimum) || [];
  const unresolvedAlerts = myAlerts?.length || 0;

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-4xl mx-auto">
      <div>
        <h1>Good morning, {user?.name?.split(' ')[0]} 👋</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          {new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
        </p>
      </div>

      {/* GPS tracking status */}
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

      {/* Overdue pending deliveries */}
      {overdueDeliveries.length > 0 && (
        <div className="card border-red-200 border bg-red-50">
          <div className="flex items-center gap-2 mb-3">
            <Clock size={16} className="text-red-600 shrink-0" />
            <span className="text-sm font-semibold text-red-700">
              {overdueDeliveries.length} Overdue Pending {overdueDeliveries.length === 1 ? 'Delivery' : 'Deliveries'}
            </span>
            <span className="ml-auto text-xs text-red-500">Scheduled before today</span>
          </div>
          <div className="space-y-2">
            {overdueDeliveries.map(d => (
              <div
                key={d.id}
                className="flex items-center justify-between bg-white border border-red-100 rounded-lg px-3 py-2 cursor-pointer hover:bg-red-50 transition-colors"
                onClick={() => navigate(`/sp/deliveries?date=${d.scheduledDate.slice(0, 10)}&status=PENDING`)}
              >
                <div>
                  <div className="text-sm font-medium text-gray-800">
                    {d.order?.outlet?.name ?? 'Unknown Outlet'}
                  </div>
                  <div className="text-xs text-gray-400">
                    Scheduled: {d.scheduledDate.slice(0, 10)}
                  </div>
                </div>
                <ChevronRight size={14} className="text-gray-400 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Replenishment alerts */}
      {unresolvedAlerts > 0 && (
        <div className="card border-red-200 border bg-red-50">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle size={16} className="text-red-500" />
            <span className="text-sm font-semibold text-red-700">
              {unresolvedAlerts} Stock Alert{unresolvedAlerts > 1 ? 's' : ''} — Contact Storekeeper
            </span>
          </div>
          <div className="space-y-1">
            {myAlerts?.map(alert => (
              <div key={alert.id} className="text-xs text-red-700 flex justify-between">
                <span>{alert.product?.name}</span>
                <span>{alert.currentBoxes} / {alert.minimumBoxes} min boxes</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Delivery summary */}
      <div className="grid grid-cols-3 gap-3">
        <div className="card text-center">
          <div className="text-2xl font-bold text-blue-600">{pending.length}</div>
          <div className="text-xs text-gray-500">Pending</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-green-600">{done.length}</div>
          <div className="text-xs text-gray-500">Delivered</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-red-600">{failed.length}</div>
          <div className="text-xs text-gray-500">Failed</div>
        </div>
      </div>

      {/* KPI Progress */}
      {kpiLoading ? (
        <div className="card flex items-center justify-center py-8 gap-2 text-gray-400">
          <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-primary-600" />
          <span className="text-sm">Loading KPI…</span>
        </div>
      ) : kpi && (
        <div className="card">
          <h2 className="text-base font-semibold mb-4">Today's KPI</h2>
          <div className="space-y-3">
            <KpiBar label="Outlets Visited" value={kpi.outletsVisited} target={kpi.visitTarget} color="bg-blue-500" />
            <KpiBar label="Productive Outlets" value={kpi.productiveOutlets} target={kpi.productiveTarget} color="bg-green-500" />
          </div>
          <div className="grid grid-cols-2 gap-4 mt-4 pt-4 border-t border-gray-100">
            <div className="text-center">
              <div className="text-xl font-bold text-gray-900">{kpi.boxesDelivered}</div>
              <div className="text-xs text-gray-500">Boxes Delivered</div>
            </div>
            <div className="text-center">
              <div className={`text-xl font-bold ${parseFloat(kpi.deliveryFulfillmentRate) >= 95 ? 'text-green-600' : 'text-orange-600'}`}>
                {kpi.deliveryFulfillmentRate}%
              </div>
              <div className="text-xs text-gray-500">Fulfillment Rate</div>
            </div>
            <div className="text-center">
              <div className="text-xl font-bold text-green-600">ETB {kpi.cashCollected.toLocaleString()}</div>
              <div className="text-xs text-gray-500">Cash Collected</div>
            </div>
            <div className="text-center">
              <div className={`text-xl font-bold ${kpi.cashVariance === 0 ? 'text-green-600' : 'text-red-600'}`}>
                ETB {kpi.cashVariance.toLocaleString()}
              </div>
              <div className="text-xs text-gray-500">Cash Variance</div>
            </div>
          </div>
        </div>
      )}

      {/* My Carried Stock */}
      <div className="card">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Package size={16} className="text-blue-600" />
            <h2 className="text-base font-semibold">My Stock</h2>
          </div>
          {belowMin.length > 0 && (
            <span className="text-xs bg-red-100 text-red-700 font-semibold px-2 py-0.5 rounded-full flex items-center gap-1">
              <AlertTriangle size={11} /> {belowMin.length} low
            </span>
          )}
        </div>

        {!groupedStock || groupedStock.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-4">No stock assigned yet</p>
        ) : (
          <div className="space-y-2">
            {groupedStock.map(s => (
              <div key={s.productId}
                className={`flex justify-between items-center py-2 border-b border-gray-100 last:border-0 ${
                  s.isBelowMinimum ? 'text-red-700' : 'text-gray-700'
                }`}
              >
                <div>
                  <div className="text-sm font-medium">{s.product?.name}</div>
                </div>
                <div className="text-right">
                  <div className={`font-bold ${s.isBelowMinimum ? 'text-red-600' : 'text-gray-900'}`}>
                    {s.qtyBoxes} boxes
                  </div>
                  {s.isBelowMinimum && (
                    <div className="text-xs text-red-500 flex items-center gap-1 justify-end">
                      <AlertTriangle size={10} />
                      Below min ({s.product?.skuConfig?.minimumBoxes})
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <Link to="/sp/deliveries" className="mt-3 btn btn-sm btn-secondary w-full justify-center">
          Go to Deliveries
        </Link>
      </div>
    </div>
  );
}
