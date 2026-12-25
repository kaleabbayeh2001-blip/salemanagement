import { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus, Edit2, Trash2, AlertCircle, User, Users,
  ChevronDown, ChevronRight, TrendingUp, Target, Calendar,
} from 'lucide-react';
import api from '../../api/client';
import { format } from 'date-fns';

// ─── Types ───────────────────────────────────────────────────────────────────

interface KpiTarget {
  id: string;
  userRole: 'ORDER_BOOKER' | 'SALES_PERSON';
  userId: string | null;
  visitTarget: number;
  productiveTarget: number;
  avgOrderTarget: number;
  effectiveFrom: string;
  createdByUser: { id: string; name: string; email: string };
  targetUser: { id: string; name: string; email: string; employeeCode: string } | null;
}

interface PersonOption {
  id: string;
  name: string;
  employeeCode: string;
  role: string;
}

interface FormData {
  userRole: 'ORDER_BOOKER' | 'SALES_PERSON';
  userId: string;
  visitTarget: number;
  productiveTarget: number;
  avgOrderTarget: number;
  effectiveFrom: string;
}

interface PerformanceRow {
  person: { id: string; name: string; employeeCode: string; role: string };
  target: {
    id: string;
    visitTarget: number;
    productiveTarget: number;
    avgOrderTarget: number;
    source: 'personal' | 'role_default';
  } | null;
  actual: { visits: number; productive: number; orders: number; deliveries: number; avgOrder: number };
  pct: { visits: number | null; productive: number | null; avgOrder: number | null } | null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const DEFAULT_FORM: FormData = {
  userRole: 'ORDER_BOOKER',
  userId: '',
  visitTarget: 30,
  productiveTarget: 15,
  avgOrderTarget: 2,
  effectiveFrom: new Date().toISOString().split('T')[0],
};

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
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${color}`}>{pct}%</span>;
}

function PctBar({ pct }: { pct: number | null }) {
  if (pct === null) return <div className="h-1.5 bg-gray-100 rounded-full" />;
  const capped = Math.min(pct, 100);
  const color  = pct >= 100 ? 'bg-green-500' : pct >= 75 ? 'bg-yellow-400' : 'bg-red-400';
  return (
    <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
      <div className={`h-full ${color} rounded-full`} style={{ width: `${capped}%` }} />
    </div>
  );
}

// Collapsible section wrapper
function Section({
  title, icon, defaultOpen, count, children,
}: {
  title: string;
  icon: React.ReactNode;
  defaultOpen: boolean;
  count?: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="card overflow-hidden">
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 transition-colors"
      >
        <span className="text-primary-600">{icon}</span>
        <span className="font-semibold text-gray-900 text-base">{title}</span>
        {count !== undefined && (
          <span className="ml-1 text-xs font-medium text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
            {count}
          </span>
        )}
        <span className="ml-auto text-gray-400">
          {open ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
        </span>
      </button>
      {open && <div className="border-t border-gray-100">{children}</div>}
    </div>
  );
}

// "Active" = effective today, "Upcoming" = a future date, "Past" = an earlier date.
// Uses the browser's local calendar day, which matches the system's EAT notion of
// "today" when the client runs in East Africa (UTC+3).
function getStatus(effectiveFrom: string): 'active' | 'upcoming' | 'past' {
  const d = new Date(effectiveFrom);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return 'active';
  return d.getTime() > now.getTime() ? 'upcoming' : 'past';
}

const STATUS_ORDER: Record<'active' | 'upcoming' | 'past', number> = {
  active: 0,
  upcoming: 1,
  past: 2,
};

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function GmKpi() {
  const queryClient = useQueryClient();
  const todayIso    = toLocalIso(new Date());

  // ── Targets state ──
  const [showForm, setShowForm]   = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError]         = useState('');
  const [success, setSuccess]     = useState('');
  const [formData, setFormData]   = useState<FormData>(DEFAULT_FORM);

  // ── Performance state ──
  type Preset = 'today' | 'this_week' | 'this_month' | 'custom';
  type RoleFilter = 'all' | 'SALES_PERSON' | 'ORDER_BOOKER';

  const [preset, setPreset]         = useState<Preset>('today');
  const [custom, setCustom]         = useState({ startDate: todayIso, endDate: todayIso });
  const [showCustom, setShowCustom] = useState(false);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');

  const range = useMemo(() => {
    if (preset === 'today')      return { startDate: todayIso, endDate: todayIso };
    if (preset === 'this_week')  return getThisWeek();
    if (preset === 'this_month') {
      const now = new Date();
      return { startDate: toLocalIso(new Date(now.getFullYear(), now.getMonth(), 1)), endDate: todayIso };
    }
    return custom;
  }, [preset, custom, todayIso]);

  // ── Queries ──
  const { data: targetsData, isLoading: targetsLoading } = useQuery({
    queryKey: ['kpi-targets'],
    queryFn: async () => (await api.get('/kpi-targets?take=200')).data.targets as KpiTarget[],
  });

  const { data: people } = useQuery({
    queryKey: ['kpi-people'],
    queryFn: async () => {
      const [spRes, obRes] = await Promise.all([
        api.get('/users?role=SALES_PERSON&isActive=true&take=200'),
        api.get('/users?role=ORDER_BOOKER&isActive=true&take=200'),
      ]);
      return [
        ...(spRes.data.users ?? spRes.data) as PersonOption[],
        ...(obRes.data.users ?? obRes.data) as PersonOption[],
      ];
    },
  });

  const { data: perfData, isLoading: perfLoading, error: perfError } = useQuery({
    queryKey: ['kpi-performance', range.startDate, range.endDate],
    queryFn: async () =>
      (await api.get('/kpi-targets/performance', {
        params: { startDate: range.startDate, endDate: range.endDate },
      })).data as { rows: PerformanceRow[] },
  });

  // ── Computed ──
  const targets       = targetsData ?? [];
  // One combined list: Active (today) first, then Upcoming (soonest future first),
  // then Past (most recent first), so a newly created future target is visible
  // immediately instead of hidden until its effective date arrives.
  const sortedTargets = [...targets].sort((a, b) => {
    const sa = getStatus(a.effectiveFrom);
    const sb = getStatus(b.effectiveFrom);
    if (sa !== sb) return STATUS_ORDER[sa] - STATUS_ORDER[sb];
    const da = new Date(a.effectiveFrom).getTime();
    const db = new Date(b.effectiveFrom).getTime();
    return sa === 'upcoming' ? da - db : db - da; // upcoming: soonest first; else newest first
  });
  const filteredPeople  = (people ?? []).filter(p => p.role === formData.userRole);

  const perfRows = useMemo(() => {
    if (!perfData?.rows) return [];
    if (roleFilter === 'all') return perfData.rows;
    return perfData.rows.filter(r => r.person.role === roleFilter);
  }, [perfData, roleFilter]);

  const spRows = perfRows.filter(r => r.person.role === 'SALES_PERSON');
  const obRows = perfRows.filter(r => r.person.role === 'ORDER_BOOKER');

  // ── Target handlers ──
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSuccess('');
    try {
      const payload = {
        userRole:         formData.userRole,
        userId:           formData.userId || null,
        visitTarget:      formData.visitTarget,
        productiveTarget: formData.productiveTarget,
        avgOrderTarget:   formData.avgOrderTarget,
        effectiveFrom:    new Date(formData.effectiveFrom).toISOString(),
      };
      if (editingId) {
        await api.put(`/kpi-targets/${editingId}`, payload);
        setSuccess('Target updated');
      } else {
        await api.post('/kpi-targets', payload);
        setSuccess('Target created');
      }
      queryClient.invalidateQueries({ queryKey: ['kpi-targets'] });
      setShowForm(false); setEditingId(null); setFormData(DEFAULT_FORM);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to save target');
    }
  };

  const handleEdit = (t: KpiTarget) => {
    setFormData({
      userRole: t.userRole, userId: t.userId ?? '',
      visitTarget: t.visitTarget, productiveTarget: t.productiveTarget, avgOrderTarget: t.avgOrderTarget,
      effectiveFrom: t.effectiveFrom.split('T')[0],
    });
    setEditingId(t.id); setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this target? This cannot be undone.')) return;
    try {
      await api.delete(`/kpi-targets/${id}`);
      setSuccess('Target deleted');
      queryClient.invalidateQueries({ queryKey: ['kpi-targets'] });
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to delete');
    }
  };

  const handleCancel = () => {
    setShowForm(false); setEditingId(null); setFormData(DEFAULT_FORM); setError('');
  };

  // ── Sub-components ──
  function TargetBadge({ target }: { target: KpiTarget }) {
    if (target.userId) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
          <User size={11} /> {target.targetUser?.name ?? '—'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-800">
        <Users size={11} /> {target.userRole.replace(/_/g, ' ')} Default
      </span>
    );
  }

  function StatusBadge({ status }: { status: 'active' | 'upcoming' | 'past' }) {
    const map: Record<'active' | 'upcoming' | 'past', { label: string; cls: string }> = {
      active:   { label: 'Active',   cls: 'bg-green-100 text-green-800' },
      upcoming: { label: 'Upcoming', cls: 'bg-blue-100 text-blue-800' },
      past:     { label: 'Past',     cls: 'bg-gray-100 text-gray-500' },
    };
    const s = map[status];
    return (
      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${s.cls}`}>
        {s.label}
      </span>
    );
  }

  function PerfTable({ title, rows, isSP }: { title: string; rows: PerformanceRow[]; isSP: boolean }) {
    return (
      <div className="mb-4 last:mb-0">
        <div className="flex items-center gap-2 px-4 py-2 bg-gray-50 border-b border-gray-100">
          <Users size={14} className="text-gray-500" />
          <span className="text-sm font-semibold text-gray-700">{title}</span>
          <span className="ml-auto text-xs text-gray-400">{rows.length} people</span>
        </div>
        {rows.length === 0 ? (
          <div className="text-center py-6 text-gray-400 text-sm px-4">No data</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-100 bg-white">
                <tr>
                  <th className="text-left py-2.5 px-4">Person</th>
                  <th className="text-left py-2.5 px-3">Target</th>
                  <th className="text-right py-2.5 px-3">Visits</th>
                  <th className="text-right py-2.5 px-3">Productive</th>
                  <th className="text-right py-2.5 px-3">{isSP ? 'Deliveries' : 'Orders'}</th>
                  <th className="text-right py-2.5 px-3">Avg Order</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.person.id} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-xs font-bold shrink-0">
                          {row.person.name.charAt(0)}
                        </div>
                        <div>
                          <div className="font-medium text-gray-900 text-xs">{row.person.name}</div>
                          <div className="text-xs text-gray-400">{row.person.employeeCode}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      {row.target ? (
                        <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full ${
                          row.target.source === 'personal' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'
                        }`}>
                          {row.target.source === 'personal' ? <User size={10} /> : <Users size={10} />}
                          {row.target.source === 'personal' ? 'Personal' : 'Default'}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-300">No target</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="font-medium text-xs">
                        {row.actual.visits}
                        {row.target && <span className="text-gray-400 font-normal"> / {row.target.visitTarget}</span>}
                      </div>
                      <PctBar pct={row.pct?.visits ?? null} />
                      <div className="text-right mt-0.5"><PctBadge pct={row.pct?.visits ?? null} /></div>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="font-medium text-xs">
                        {row.actual.productive}
                        {row.target && <span className="text-gray-400 font-normal"> / {row.target.productiveTarget}</span>}
                      </div>
                      <PctBar pct={row.pct?.productive ?? null} />
                      <div className="text-right mt-0.5"><PctBadge pct={row.pct?.productive ?? null} /></div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-medium text-xs">
                      {isSP ? row.actual.deliveries : row.actual.orders}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="font-medium text-xs">
                        {row.actual.avgOrder}
                        {row.target && <span className="text-gray-400 font-normal"> / {row.target.avgOrderTarget}</span>}
                      </div>
                      <PctBar pct={row.pct?.avgOrder ?? null} />
                      <div className="text-right mt-0.5"><PctBadge pct={row.pct?.avgOrder ?? null} /></div>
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

  // ── Render ──
  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-7xl mx-auto">

      {/* Page header */}
      <div>
        <h1>KPI</h1>
        <p className="text-sm text-gray-500 mt-0.5">Manage targets and track performance</p>
      </div>

      {/* Global alerts */}
      {error && (
        <div className="flex items-start gap-3 p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg">
          <AlertCircle size={18} className="shrink-0 mt-0.5" />
          <div className="text-sm">{error}</div>
        </div>
      )}
      {success && (
        <div className="flex items-start gap-3 p-3 bg-green-50 border border-green-200 text-green-800 rounded-lg text-sm">
          ✓ {success}
        </div>
      )}

      {/* ── SECTION 1: Targets (collapsed by default) ── */}
      <Section
        title="KPI Targets"
        icon={<Target size={18} />}
        defaultOpen={false}
        count={sortedTargets.length}
      >
        <div className="p-4 space-y-4">

          {/* Add button */}
          <div className="flex justify-end">
            <button onClick={() => setShowForm(true)} className="btn-primary flex items-center gap-2">
              <Plus size={16} /> New Target
            </button>
          </div>

          {/* Table */}
          {targetsLoading ? (
            <div className="text-center py-8 text-gray-400 text-sm">Loading…</div>
          ) : sortedTargets.length === 0 ? (
            <div className="text-center py-8 text-gray-400 text-sm">
              No KPI targets yet. Create one.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-gray-200 bg-gray-50">
                  <tr>
                    <th className="text-left py-2.5 px-3">Target For</th>
                    <th className="text-left py-2.5 px-3">Role</th>
                    <th className="text-right py-2.5 px-3">Visit</th>
                    <th className="text-right py-2.5 px-3">Productive</th>
                    <th className="text-right py-2.5 px-3">Avg Order</th>
                    <th className="text-left py-2.5 px-3">Effective Date</th>
                    <th className="text-left py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3" />
                  </tr>
                </thead>
                <tbody>
                  {sortedTargets.map(target => {
                    const status = getStatus(target.effectiveFrom);
                    return (
                      <tr key={target.id} className="border-b border-gray-100 hover:bg-gray-50">
                        <td className="py-2.5 px-3"><TargetBadge target={target} /></td>
                        <td className="py-2.5 px-3 text-xs text-gray-500">{target.userRole.replace(/_/g, ' ')}</td>
                        <td className="py-2.5 px-3 text-right font-medium">{target.visitTarget}</td>
                        <td className="py-2.5 px-3 text-right font-medium">{target.productiveTarget}</td>
                        <td className="py-2.5 px-3 text-right">{target.avgOrderTarget}</td>
                        <td className="py-2.5 px-3 text-xs text-gray-500">{format(new Date(target.effectiveFrom), 'MMM dd, yyyy')}</td>
                        <td className="py-2.5 px-3"><StatusBadge status={status} /></td>
                        <td className="py-2.5 px-3 flex gap-1 justify-end">
                          <button onClick={() => handleEdit(target)} className="p-1.5 hover:bg-blue-100 text-blue-600 rounded" title="Edit">
                            <Edit2 size={14} />
                          </button>
                          <button onClick={() => handleDelete(target.id)} className="p-1.5 hover:bg-red-100 text-red-600 rounded" title="Delete">
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Section>

      {/* ── SECTION 2: Performance (open by default) ── */}
      <Section title="KPI Performance" icon={<TrendingUp size={18} />} defaultOpen={true}>
        <div className="p-4 space-y-4">

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2">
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
                  {r === 'all' ? 'All' : r === 'SALES_PERSON' ? 'Sales' : 'OB'}
                </button>
              ))}
            </div>
          </div>

          {/* Custom date picker */}
          {showCustom && (
            <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-gray-100">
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

          {/* Performance tables */}
          {perfLoading ? (
            <div className="flex items-center justify-center py-12">
              <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-primary-600" />
            </div>
          ) : perfError ? (
            <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
              Failed to load performance data.
            </div>
          ) : (
            <div>
              {(roleFilter === 'all' || roleFilter === 'SALES_PERSON') &&
                <PerfTable title="Sales Persons" rows={spRows} isSP={true} />}
              {(roleFilter === 'all' || roleFilter === 'ORDER_BOOKER') &&
                <PerfTable title="Order Bookers" rows={obRows} isSP={false} />}
            </div>
          )}
        </div>
      </Section>

      {/* ── Target form modal ── */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-lg p-6 max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-semibold mb-4">{editingId ? 'Edit KPI Target' : 'New KPI Target'}</h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Role</label>
                <select
                  value={formData.userRole}
                  onChange={e => setFormData({ ...formData, userRole: e.target.value as any, userId: '' })}
                  disabled={!!editingId}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:bg-gray-100"
                >
                  <option value="ORDER_BOOKER">Order Booker</option>
                  <option value="SALES_PERSON">Sales Person</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  Person <span className="text-xs text-gray-400 font-normal">— leave blank for role default</span>
                </label>
                <select
                  value={formData.userId}
                  onChange={e => setFormData({ ...formData, userId: e.target.value })}
                  disabled={!!editingId}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:bg-gray-100"
                >
                  <option value="">— Role Default —</option>
                  {filteredPeople.map(p => (
                    <option key={p.id} value={p.id}>{p.name} ({p.employeeCode})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: 'Visit Target', key: 'visitTarget', step: '1' },
                  { label: 'Productive Target', key: 'productiveTarget', step: '1' },
                  { label: 'Avg Order (boxes)', key: 'avgOrderTarget', step: '0.1' },
                ].map(({ label, key, step }) => (
                  <div key={key}>
                    <label className="block text-sm font-medium mb-1">{label}</label>
                    <input
                      type="number" min="0" step={step}
                      value={(formData as any)[key]}
                      onChange={e => setFormData({ ...formData, [key]: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    />
                  </div>
                ))}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Effective Date</label>
                <input type="date" value={formData.effectiveFrom} disabled={!!editingId}
                  onChange={e => setFormData({ ...formData, effectiveFrom: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:bg-gray-100"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="submit" className="btn-primary flex-1">{editingId ? 'Update' : 'Create'}</button>
                <button type="button" onClick={handleCancel} className="btn-secondary flex-1">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
