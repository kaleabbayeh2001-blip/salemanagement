import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell,
} from 'recharts';
import {
  TrendingUp, Package, Truck, Users, DollarSign,
  ShoppingCart, CheckCircle, XCircle, MapPin, Calendar,
  AlertTriangle, Clock, ChevronRight,
} from 'lucide-react';
import api from '../../api/client';

interface DashboardData {
  today: {
    ordersCount: number;
    boxesOrdered: number;
    salesValue: number;
    deliveries: number;
    failedDeliveries: number;
    visits: number;
    cashCollected: number;
    cashDeposited: number;
  };
  mtd: {
    ordersCount: number;
    boxesOrdered: number;
    salesValue: number;
  };
  activeOutlets: number;
  stockBoxes: number;
  ordersByStatus: { status: string; _count: number; _sum: { totalBoxes: number } }[];
  topRoutes: { routeId: string; route: { name: string }; _sum: { totalBoxes: number; totalValue: number }; _count: number }[];
}

interface OverdueDelivery {
  id: string;
  scheduledDate: string;
  salesperson: { id: string; name: string; employeeCode: string } | null;
  order: { outlet: { name: string } | null } | null;
}

type Preset = 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom';

interface DateRange {
  startDate: string;
  endDate: string;
}

function toLocalIso(d: Date) {
  // Returns YYYY-MM-DD in local time
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getPresetRange(preset: Exclude<Preset, 'custom'>): DateRange {
  const now = new Date();
  switch (preset) {
    case 'today': {
      const s = toLocalIso(now);
      return { startDate: s, endDate: s };
    }
    case 'yesterday': {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const s = toLocalIso(y);
      return { startDate: s, endDate: s };
    }
    case 'this_week': {
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay()); // Sunday
      return { startDate: toLocalIso(start), endDate: toLocalIso(now) };
    }
    case 'this_month': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { startDate: toLocalIso(start), endDate: toLocalIso(now) };
    }
  }
}

function formatRangeLabel(range: DateRange, preset: Preset): string {
  if (preset === 'today')      return 'Today';
  if (preset === 'yesterday')  return 'Yesterday';
  if (preset === 'this_week')  return 'This Week';
  if (preset === 'this_month') return 'This Month';
  if (range.startDate === range.endDate) return range.startDate;
  return `${range.startDate} → ${range.endDate}`;
}

// Compact stat card — icon top-left, number prominent
function StatCard({ icon, label, value, sub, color }: {
  icon: React.ReactNode; label: string; value: string | number; sub?: string; color: string;
}) {
  return (
    <div className="card p-3 flex items-start gap-3">
      <div className={`p-2 rounded-lg shrink-0 ${color}`}>{icon}</div>
      <div className="min-w-0">
        <div className="text-lg font-bold text-gray-900 leading-tight truncate">{value}</div>
        <div className="text-xs text-gray-500 leading-tight">{label}</div>
        {sub && <div className="text-xs text-gray-400 mt-0.5">{sub}</div>}
      </div>
    </div>
  );
}

// Inline metric row for the summary section
function MetricRow({ label, value, highlight }: { label: string; value: string | number; highlight?: string }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-gray-100 last:border-0">
      <span className="text-sm text-gray-600">{label}</span>
      <span className={`text-sm font-semibold ${highlight || 'text-gray-900'}`}>{value}</span>
    </div>
  );
}

const STATUS_COLORS: Record<string, string> = {
  SUBMITTED: '#3b82f6', APPROVED: '#22c55e', DELIVERED: '#16a34a',
  FAILED: '#ef4444', CANCELLED: '#6b7280',
};

const PRESETS: { key: Exclude<Preset, 'custom'>; label: string }[] = [
  { key: 'today',      label: 'Today' },
  { key: 'yesterday',  label: 'Yesterday' },
  { key: 'this_week',  label: 'This Week' },
  { key: 'this_month', label: 'This Month' },
];

export default function GmDashboard() {
  const navigate  = useNavigate();
  const todayIso  = toLocalIso(new Date());

  // ── Filter state ──────────────────────────────────────────────
  const [preset, setPreset]   = useState<Preset>('today');
  const [custom, setCustom]   = useState<DateRange>({ startDate: todayIso, endDate: todayIso });
  const [showCustom, setShowCustom] = useState(false);

  const activeRange = useMemo<DateRange>(() => {
    if (preset === 'custom') return custom;
    return getPresetRange(preset);
  }, [preset, custom]);

  // ── Data fetching ─────────────────────────────────────────────
  const { data, isLoading, error } = useQuery<DashboardData>({
    queryKey: ['gm-dashboard', activeRange.startDate, activeRange.endDate],
    queryFn: async () =>
      (await api.get('/reports/gm-dashboard', {
        params: { startDate: activeRange.startDate, endDate: activeRange.endDate },
      })).data,
    refetchInterval: 60_000,
  });

  // ── Overdue pending deliveries (scheduledDate < today, status PENDING) ──
  const { data: overdueRaw } = useQuery<{ data: OverdueDelivery[] }>({
    queryKey: ['overdue-deliveries'],
    queryFn: async () => (await api.get('/deliveries?status=PENDING&limit=500')).data,
    refetchInterval: 60_000,
  });

  // Filter to only those scheduled strictly before today
  const overdueList: OverdueDelivery[] = useMemo(() => {
    if (!overdueRaw?.data) return [];
    return overdueRaw.data.filter(d => d.scheduledDate.slice(0, 10) < todayIso);
  }, [overdueRaw, todayIso]);

  // Group by salesperson
  const overdueByRep = useMemo(() => {
    const map = new Map<string, { id: string; name: string; employeeCode: string; count: number; dates: Set<string> }>();
    for (const d of overdueList) {
      const sp = d.salesperson;
      const key = sp?.id ?? 'unassigned';
      if (!map.has(key)) {
        map.set(key, {
          id: sp?.id ?? '',
          name: sp?.name ?? 'Unassigned',
          employeeCode: sp?.employeeCode ?? '—',
          count: 0,
          dates: new Set(),
        });
      }
      const entry = map.get(key)!;
      entry.count++;
      entry.dates.add(d.scheduledDate.slice(0, 10));
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [overdueList]);

  // ── Preset button handler ─────────────────────────────────────
  const handlePreset = (key: Exclude<Preset, 'custom'>) => {
    setPreset(key);
    setShowCustom(false);
  };

  const handleCustomApply = () => {
    setPreset('custom');
    setShowCustom(false);
  };

  // ── Loading / error states ────────────────────────────────────
  if (isLoading) return (
    <div className="flex items-center justify-center h-64">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
    </div>
  );

  if (error) return (
    <div className="p-6 text-red-600">Failed to load dashboard data.</div>
  );

  const d = data!;

  const fulfillmentRate = d.today.ordersCount > 0
    ? Math.round((d.today.deliveries / d.today.ordersCount) * 100)
    : 0;

  const pieData = d.ordersByStatus.map(s => ({
    name: s.status,
    value: s._count,
    fill: STATUS_COLORS[s.status] || '#8b5cf6',
  }));

  const routeChartData = d.topRoutes.map(r => ({
    name: r.route?.name || r.routeId,
    boxes: r._sum.totalBoxes || 0,
  }));

  const cashVariance = d.today.cashCollected - d.today.cashDeposited;
  const rangeLabel   = formatRangeLabel(activeRange, preset);
  const isToday      = preset === 'today';

  return (
    <div className="p-3 sm:p-6 space-y-4 sm:space-y-5 max-w-7xl mx-auto">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-gray-900">Dashboard</h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
            {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
        </div>
        <span className="badge badge-blue">Live</span>
      </div>

      {/* ── Overdue Deliveries Alert ── */}
      {overdueList.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle size={16} className="text-red-600 shrink-0" />
            <h2 className="text-sm font-semibold text-red-700">
              {overdueList.length} Overdue Pending {overdueList.length === 1 ? 'Delivery' : 'Deliveries'}
            </h2>
            <span className="ml-auto text-xs text-red-500">Scheduled before today — not yet delivered</span>
          </div>
          <div className="space-y-2">
            {overdueByRep.map(rep => {
              // Oldest date this rep has overdue
              const oldestDate = Array.from(rep.dates).sort()[0];
              return (
                <div
                  key={rep.id || 'unassigned'}
                  className="flex items-center justify-between bg-white border border-red-100 rounded-lg px-3 py-2 cursor-pointer hover:bg-red-50 transition-colors"
                  onClick={() => {
                    const params = new URLSearchParams();
                    if (rep.id) params.set('salespersonId', rep.id);
                    params.set('date', oldestDate);
                    params.set('status', 'PENDING');
                    navigate(`/sp/deliveries?${params.toString()}`);
                  }}
                >
                  <div className="flex items-center gap-2">
                    <Clock size={13} className="text-red-400 shrink-0" />
                    <div>
                      <span className="text-sm font-medium text-gray-800">{rep.name}</span>
                      <span className="text-xs text-gray-400 ml-1.5">({rep.employeeCode})</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-red-600 bg-red-100 px-2 py-0.5 rounded-full">
                      {rep.count} pending
                    </span>
                    <span className="text-xs text-gray-400">
                      since {oldestDate}
                    </span>
                    <ChevronRight size={13} className="text-gray-400" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Date Range Filter ── */}
      <div className="card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Calendar size={14} className="text-gray-400 shrink-0" />
          <span className="text-xs font-medium text-gray-500 mr-1">Period:</span>

          {PRESETS.map(p => (
            <button
              key={p.key}
              onClick={() => handlePreset(p.key)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                preset === p.key
                  ? 'bg-primary-600 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {p.label}
            </button>
          ))}

          <button
            onClick={() => setShowCustom(v => !v)}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              preset === 'custom'
                ? 'bg-primary-600 text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            Custom
          </button>

          {/* Active range label */}
          {preset !== 'today' && (
            <span className="ml-auto text-xs text-gray-400 italic">
              {rangeLabel}
            </span>
          )}
        </div>

        {/* Custom date picker — shown inline when toggled */}
        {showCustom && (
          <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs text-gray-500">From</label>
              <input
                type="date"
                value={custom.startDate}
                max={custom.endDate}
                onChange={e => setCustom(v => ({ ...v, startDate: e.target.value }))}
                className="input input-sm text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-gray-500">To</label>
              <input
                type="date"
                value={custom.endDate}
                min={custom.startDate}
                max={todayIso}
                onChange={e => setCustom(v => ({ ...v, endDate: e.target.value }))}
                className="input input-sm text-sm"
              />
            </div>
            <button
              onClick={handleCustomApply}
              className="btn btn-sm btn-primary"
            >
              Apply
            </button>
          </div>
        )}
      </div>

      {/* ── Period stat cards (label adapts to selected range) ── */}
      <div>
        <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">
          {isToday ? 'Today' : rangeLabel}
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          <StatCard icon={<ShoppingCart size={16} className="text-blue-600" />}
            label="Orders" value={d.today.ordersCount}
            sub={`${d.today.boxesOrdered} boxes`} color="bg-blue-50" />
          <StatCard icon={<CheckCircle size={16} className="text-green-600" />}
            label="Delivered" value={d.today.deliveries}
            sub={`${fulfillmentRate}% rate`} color="bg-green-50" />
          <StatCard icon={<XCircle size={16} className="text-red-600" />}
            label="Failed" value={d.today.failedDeliveries} color="bg-red-50" />
          <StatCard icon={<MapPin size={16} className="text-purple-600" />}
            label="Visits" value={d.today.visits} color="bg-purple-50" />
        </div>
      </div>

      {/* ── MTD + Stock — always month-to-date, regardless of filter ── */}
      <div>
        <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Month to Date</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          <StatCard icon={<TrendingUp size={16} className="text-blue-600" />}
            label="MTD Orders" value={d.mtd.ordersCount} color="bg-blue-50" />
          <StatCard icon={<Package size={16} className="text-orange-600" />}
            label="MTD Boxes" value={d.mtd.boxesOrdered} color="bg-orange-50" />
          <StatCard icon={<DollarSign size={16} className="text-green-600" />}
            label="MTD Sales" value={`ETB ${(d.mtd.salesValue / 1000).toFixed(0)}K`} color="bg-green-50" />
          <StatCard icon={<Users size={16} className="text-gray-600" />}
            label="Active Outlets" value={d.activeOutlets} color="bg-gray-50" />
        </div>
      </div>

      {/* ── Cash & Stock ── */}
      <div>
        <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Cash & Stock</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          <StatCard icon={<DollarSign size={16} className="text-green-600" />}
            label="Collected" value={`ETB ${(d.today.cashCollected / 1000).toFixed(1)}K`} color="bg-green-50" />
          <StatCard icon={<DollarSign size={16} className="text-blue-600" />}
            label="Deposited" value={`ETB ${(d.today.cashDeposited / 1000).toFixed(1)}K`} color="bg-blue-50"
            sub="Pending accountant confirmation" />
          <StatCard icon={<Package size={16} className="text-yellow-600" />}
            label="Stock (Boxes)" value={d.stockBoxes}
            sub="Live snapshot" color="bg-yellow-50" />
          <StatCard icon={<Truck size={16} className="text-purple-600" />}
            label="Fulfillment" value={`${fulfillmentRate}%`} color="bg-purple-50" />
        </div>
      </div>

      {/* ── Charts ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Orders by Status */}
        <div className="card">
          <h3 className="text-sm font-semibold text-gray-900 mb-3">
            Orders by Status ({isToday ? 'Today' : rangeLabel})
          </h3>
          {pieData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie
                  data={pieData}
                  cx="50%" cy="50%"
                  outerRadius={70}
                  dataKey="value"
                  label={({ name, value }) => `${name.charAt(0)}${name.slice(1).toLowerCase()}: ${value}`}
                  labelLine={false}
                >
                  {pieData.map((entry, i) => (
                    <Cell key={i} fill={entry.fill} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[200px] flex items-center justify-center text-gray-400 text-sm">
              No orders for this period
            </div>
          )}
        </div>

        {/* Top Routes */}
        <div className="card">
          <h3 className="text-sm font-semibold text-gray-900 mb-3">
            Top Routes — Boxes ({isToday ? 'Today' : rangeLabel})
          </h3>
          {routeChartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={routeChartData} layout="vertical" margin={{ left: 0, right: 12, top: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10 }} />
                <YAxis
                  type="category"
                  dataKey="name"
                  tick={{ fontSize: 10 }}
                  width={80}
                  tickFormatter={(v: string) => v?.length > 10 ? `${v.slice(0, 10)}…` : v}
                />
                <Tooltip />
                <Bar dataKey="boxes" fill="#3b82f6" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[200px] flex items-center justify-center text-gray-400 text-sm">
              No data for this period
            </div>
          )}
        </div>
      </div>

      {/* ── Summary ── */}
      <div className="card">
        <h3 className="text-sm font-semibold text-gray-900 mb-1">
          Summary — {isToday ? 'Today' : rangeLabel}
        </h3>
        <MetricRow label="Outlet Visits"          value={d.today.visits} />
        <MetricRow label="Orders Booked"           value={d.today.ordersCount} />
        <MetricRow label="Boxes Ordered"           value={d.today.boxesOrdered} />
        <MetricRow label="Deliveries Completed"    value={d.today.deliveries} />
        <MetricRow
          label="Failed Deliveries"
          value={d.today.failedDeliveries}
          highlight={d.today.failedDeliveries === 0 ? 'text-green-600' : 'text-red-600'}
        />
        <MetricRow
          label="Cash Collected"
          value={`ETB ${d.today.cashCollected.toLocaleString()}`}
        />
        <MetricRow
          label="Cash Deposited (Submitted)"
          value={`ETB ${d.today.cashDeposited.toLocaleString()}`}
          highlight={cashVariance === 0 ? 'text-green-600' : 'text-yellow-600'}
        />
        {cashVariance !== 0 && (
          <MetricRow
            label="Variance"
            value={`ETB ${Math.abs(cashVariance).toLocaleString()}`}
            highlight="text-yellow-600"
          />
        )}
      </div>

    </div>
  );
}
