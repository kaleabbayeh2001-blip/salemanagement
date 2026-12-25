import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TrendingUp, User, Users, Calendar } from 'lucide-react';
import api from '../../api/client';

interface PerformanceRow {
  person: { id: string; name: string; employeeCode: string; role: string };
  target: {
    id: string;
    visitTarget: number;
    productiveTarget: number;
    avgOrderTarget: number;
    source: 'personal' | 'role_default';
  } | null;
  actual: {
    visits: number;
    productive: number;
    orders: number;
    deliveries: number;
    avgOrder: number;
  };
  pct: {
    visits: number | null;
    productive: number | null;
    avgOrder: number | null;
  } | null;
}

function toLocalIso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getThisWeek() {
  const now = new Date();
  const start = new Date(now);
  start.setDate(now.getDate() - now.getDay());
  return { startDate: toLocalIso(start), endDate: toLocalIso(now) };
}

function PctBadge({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-gray-300 text-xs">—</span>;
  const color = pct >= 100 ? 'text-green-700 bg-green-100' : pct >= 75 ? 'text-yellow-700 bg-yellow-100' : 'text-red-700 bg-red-100';
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${color}`}>
      {pct}%
    </span>
  );
}

function PctBar({ pct }: { pct: number | null }) {
  if (pct === null) return <div className="h-1.5 bg-gray-100 rounded-full" />;
  const capped = Math.min(pct, 100);
  const color = pct >= 100 ? 'bg-green-500' : pct >= 75 ? 'bg-yellow-400' : 'bg-red-400';
  return (
    <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
      <div className={`h-full ${color} rounded-full`} style={{ width: `${capped}%` }} />
    </div>
  );
}

type RoleFilter = 'all' | 'SALES_PERSON' | 'ORDER_BOOKER';
type Preset = 'today' | 'this_week' | 'this_month' | 'custom';

export default function GmKpiPerformance() {
  const todayIso = toLocalIso(new Date());
  const [preset, setPreset]       = useState<Preset>('today');
  const [custom, setCustom]       = useState({ startDate: todayIso, endDate: todayIso });
  const [showCustom, setShowCustom] = useState(false);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');

  const range = useMemo(() => {
    if (preset === 'today') return { startDate: todayIso, endDate: todayIso };
    if (preset === 'this_week')  return getThisWeek();
    if (preset === 'this_month') {
      const now = new Date();
      return { startDate: toLocalIso(new Date(now.getFullYear(), now.getMonth(), 1)), endDate: todayIso };
    }
    return custom;
  }, [preset, custom, todayIso]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['kpi-performance', range.startDate, range.endDate],
    queryFn: async () => {
      const res = await api.get('/kpi-targets/performance', {
        params: { startDate: range.startDate, endDate: range.endDate },
      });
      return res.data as { rows: PerformanceRow[]; period: { start: string; end: string } };
    },
  });

  const rows = useMemo(() => {
    if (!data?.rows) return [];
    if (roleFilter === 'all') return data.rows;
    return data.rows.filter(r => r.person.role === roleFilter);
  }, [data, roleFilter]);

  const spRows = rows.filter(r => r.person.role === 'SALES_PERSON');
  const obRows = rows.filter(r => r.person.role === 'ORDER_BOOKER');

  function renderTable(title: string, tableRows: PerformanceRow[], isSP: boolean) {
    return (
      <div className="card">
        <div className="flex items-center gap-2 mb-4">
          <Users size={16} className="text-gray-500" />
          <h2 className="text-base font-semibold">{title}</h2>
          <span className="ml-auto text-xs text-gray-400">{tableRows.length} people</span>
        </div>
        {tableRows.length === 0 ? (
          <div className="text-center py-6 text-gray-400 text-sm">No data</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="text-left py-2.5 px-3">Person</th>
                  <th className="text-left py-2.5 px-3">Target</th>
                  <th className="text-right py-2.5 px-3">Visits</th>
                  <th className="text-right py-2.5 px-3">Productive</th>
                  {isSP ? (
                    <th className="text-right py-2.5 px-3">Deliveries</th>
                  ) : (
                    <th className="text-right py-2.5 px-3">Orders</th>
                  )}
                  <th className="text-right py-2.5 px-3">Avg Order</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map(row => (
                  <tr key={row.person.id} className="border-b border-gray-100 hover:bg-gray-50">
                    {/* Person */}
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-xs font-bold shrink-0">
                          {row.person.name.charAt(0)}
                        </div>
                        <div>
                          <div className="font-medium text-gray-900">{row.person.name}</div>
                          <div className="text-xs text-gray-400">{row.person.employeeCode}</div>
                        </div>
                      </div>
                    </td>

                    {/* Target source */}
                    <td className="py-2.5 px-3">
                      {row.target ? (
                        <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full ${
                          row.target.source === 'personal'
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-gray-100 text-gray-600'
                        }`}>
                          {row.target.source === 'personal' ? <User size={10} /> : <Users size={10} />}
                          {row.target.source === 'personal' ? 'Personal' : 'Default'}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-300">No target</span>
                      )}
                    </td>

                    {/* Visits */}
                    <td className="py-2.5 px-3">
                      <div className="text-right">
                        <div className="font-medium">
                          {row.actual.visits}
                          {row.target && (
                            <span className="text-gray-400 font-normal"> / {row.target.visitTarget}</span>
                          )}
                        </div>
                        <PctBar pct={row.pct?.visits ?? null} />
                        <div className="text-right mt-0.5">
                          <PctBadge pct={row.pct?.visits ?? null} />
                        </div>
                      </div>
                    </td>

                    {/* Productive */}
                    <td className="py-2.5 px-3">
                      <div className="text-right">
                        <div className="font-medium">
                          {row.actual.productive}
                          {row.target && (
                            <span className="text-gray-400 font-normal"> / {row.target.productiveTarget}</span>
                          )}
                        </div>
                        <PctBar pct={row.pct?.productive ?? null} />
                        <div className="text-right mt-0.5">
                          <PctBadge pct={row.pct?.productive ?? null} />
                        </div>
                      </div>
                    </td>

                    {/* Orders / Deliveries */}
                    <td className="py-2.5 px-3 text-right font-medium">
                      {isSP ? row.actual.deliveries : row.actual.orders}
                    </td>

                    {/* Avg Order */}
                    <td className="py-2.5 px-3">
                      <div className="text-right">
                        <div className="font-medium">
                          {row.actual.avgOrder}
                          {row.target && (
                            <span className="text-gray-400 font-normal"> / {row.target.avgOrderTarget}</span>
                          )}
                        </div>
                        <PctBar pct={row.pct?.avgOrder ?? null} />
                        <div className="text-right mt-0.5">
                          <PctBadge pct={row.pct?.avgOrder ?? null} />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="flex items-center gap-2">
            <TrendingUp size={22} className="text-primary-600" />
            KPI Performance
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">Actual vs target for all Sales Persons and Order Bookers</p>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-3 flex flex-wrap items-center gap-3">
        <Calendar size={14} className="text-gray-400 shrink-0" />
        <span className="text-xs font-medium text-gray-500">Period:</span>
        {(['today', 'this_week', 'this_month'] as const).map(p => (
          <button
            key={p}
            onClick={() => { setPreset(p); setShowCustom(false); }}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              preset === p ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            {p === 'today' ? 'Today' : p === 'this_week' ? 'This Week' : 'This Month'}
          </button>
        ))}
        <button
          onClick={() => setShowCustom(v => !v)}
          className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
            preset === 'custom' ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
          }`}
        >
          Custom
        </button>

        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-gray-500">Role:</span>
          {(['all', 'SALES_PERSON', 'ORDER_BOOKER'] as const).map(r => (
            <button
              key={r}
              onClick={() => setRoleFilter(r)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                roleFilter === r ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {r === 'all' ? 'All' : r === 'SALES_PERSON' ? 'Sales' : 'Order Bookers'}
            </button>
          ))}
        </div>

        {showCustom && (
          <div className="w-full pt-2 border-t border-gray-100 flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs text-gray-500">From</label>
              <input type="date" value={custom.startDate}
                onChange={e => setCustom(v => ({ ...v, startDate: e.target.value }))}
                className="input input-sm text-sm" />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-gray-500">To</label>
              <input type="date" value={custom.endDate} max={todayIso}
                onChange={e => setCustom(v => ({ ...v, endDate: e.target.value }))}
                className="input input-sm text-sm" />
            </div>
            <button onClick={() => { setPreset('custom'); setShowCustom(false); }} className="btn btn-sm btn-primary">
              Apply
            </button>
          </div>
        )}
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      ) : error ? (
        <div className="card bg-red-50 border border-red-200 text-red-700 p-4 text-sm">
          Failed to load performance data.
        </div>
      ) : (
        <div className="space-y-5">
          {(roleFilter === 'all' || roleFilter === 'SALES_PERSON') &&
            renderTable('Sales Persons', spRows, true)}
          {(roleFilter === 'all' || roleFilter === 'ORDER_BOOKER') &&
            renderTable('Order Bookers', obRows, false)}
        </div>
      )}
    </div>
  );
}
