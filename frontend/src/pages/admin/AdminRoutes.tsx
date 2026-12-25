import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Edit2, Trash2, AlertCircle, X, Store, ChevronDown, ChevronUp, PauseCircle, PlayCircle } from 'lucide-react';
import api from '../../api/client';
import { Route, RouteAssignment, DayOfWeek, Outlet, User } from '../../types';

const DAYS: { key: DayOfWeek; label: string }[] = [
  { key: 'SUN', label: 'Sun' },
  { key: 'MON', label: 'Mon' },
  { key: 'TUE', label: 'Tue' },
  { key: 'WED', label: 'Wed' },
  { key: 'THU', label: 'Thu' },
  { key: 'FRI', label: 'Fri' },
  { key: 'SAT', label: 'Sat' },
];

function generateRouteCode(name: string, existing: Route[] = []): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = words.map(w => w[0].toUpperCase()).join('');
  if (!initials) return '';
  const prefix = initials + '-';
  const usedNumbers = existing.map(r => {
    if (r.routeCode.startsWith(prefix)) {
      const n = parseInt(r.routeCode.slice(prefix.length), 10);
      return isNaN(n) ? 0 : n;
    }
    return 0;
  });
  const next = Math.max(0, ...usedNumbers) + 1;
  return `${prefix}${String(next).padStart(3, '0')}`;
}

export default function AdminRoutes() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'active' | 'inactive' | 'all'>('active');
  const [showForm, setShowForm] = useState(false);
  const [editingRoute, setEditingRoute] = useState<Route | null>(null);
  const [formError, setFormError] = useState('');
  const [form, setForm] = useState({ routeCode: '', name: '' });
  const [assignRoute, setAssignRoute] = useState<Route | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: routes, isLoading } = useQuery<Route[]>({
    queryKey: ['routes'],
    queryFn: async () => (await api.get('/routes')).data,
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => editingRoute
      ? api.put(`/routes/${editingRoute.id}`, data)
      : api.post('/routes', data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['routes'] });
      setShowForm(false); setEditingRoute(null);
      setForm({ routeCode: '', name: '' }); setFormError('');
    },
    onError: (err: any) => setFormError(err.response?.data?.message || 'Failed to save route'),
  });

  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.put(`/routes/${id}`, { isActive }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['routes'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/routes/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['routes'] }),
    onError: (err: any) => alert(err.response?.data?.message || 'Failed to delete route'),
  });

  const filtered = (routes || []).filter(r => {
    const matchSearch = r.name.toLowerCase().includes(search.toLowerCase()) ||
      r.routeCode.toLowerCase().includes(search.toLowerCase());
    const matchTab = tab === 'all' ? true : tab === 'active' ? r.isActive : !r.isActive;
    return matchSearch && matchTab;
  });

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
        <div>
          <h1>Routes</h1>
          <p className="text-sm text-gray-500 mt-0.5">{routes?.length || 0} total routes</p>
        </div>
        <button className="btn-primary shrink-0" onClick={() => {
          setEditingRoute(null); setForm({ routeCode: '', name: '' });
          setShowForm(!showForm); setFormError('');
        }}>
          <Plus size={16} /> New Route
        </button>
      </div>

      {/* Create/Edit form */}
      {showForm && (
        <div className="card">
          <h2 className="text-base font-semibold mb-4">{editingRoute ? 'Edit Route' : 'Create Route'}</h2>
          {formError && (
            <div className="p-3 mb-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 flex items-start gap-2">
              <AlertCircle size={14} className="mt-0.5 shrink-0" />{formError}
            </div>
          )}
          <form onSubmit={e => {
            e.preventDefault(); setFormError('');
            if (!form.name) { setFormError('Route name is required'); return; }
            createMutation.mutate({ routeCode: form.routeCode, name: form.name });
          }} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Route Name *</label>
              <input className="input" required value={form.name}
                onChange={e => setForm({ name: e.target.value, routeCode: editingRoute ? form.routeCode : generateRouteCode(e.target.value, routes) })}
                placeholder="e.g., Akaki Route" />
            </div>
            <div>
              <label className="label">Route Code</label>
              <input className="input bg-gray-50" readOnly value={form.routeCode} placeholder="Auto-generated" />
            </div>
            <div className="sm:col-span-2 flex gap-3">
              <button type="submit" className="btn-primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Saving...' : editingRoute ? 'Update' : 'Create'}
              </button>
              <button type="button" className="btn-secondary" onClick={() => { setShowForm(false); setEditingRoute(null); }}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {/* Tabs + Search */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className="input pl-9 text-sm" placeholder="Search routes..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      {/* Route cards */}
      {isLoading ? (
        <div className="flex justify-center py-12"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600" /></div>
      ) : (
        <div className="space-y-3">
          {filtered.map(route => (
            <RouteCard
              key={route.id}
              route={route}
              isExpanded={expandedId === route.id}
              onToggle={() => setExpandedId(expandedId === route.id ? null : route.id)}
              onAssign={() => setAssignRoute(route)}
              onEdit={() => { setEditingRoute(route); setForm({ routeCode: route.routeCode, name: route.name }); setShowForm(true); setExpandedId(null); }}
              onToggleActive={() => toggleActive.mutate({ id: route.id, isActive: !route.isActive })}
              onDelete={() => { if (window.confirm(`Delete "${route.name}"?`)) deleteMutation.mutate(route.id); }}
            />
          ))}
          {filtered.length === 0 && (
            <div className="text-center py-10 text-gray-400">
              <AlertCircle size={32} className="mx-auto mb-2 opacity-40" />
              <p>No routes found</p>
            </div>
          )}
        </div>
      )}

      {assignRoute && <AssignModal route={assignRoute} onClose={() => setAssignRoute(null)} />}
    </div>
  );
}

// ─────────────────────────────────────────────
// Route Card
// ─────────────────────────────────────────────

function RouteCard({
  route, isExpanded, onToggle, onAssign, onEdit, onToggleActive, onDelete,
}: {
  route: Route; isExpanded: boolean;
  onToggle: () => void; onAssign: () => void;
  onEdit: () => void; onToggleActive: () => void; onDelete: () => void;
}) {
  const qc = useQueryClient();

  const { data: outlets } = useQuery<{ data: Outlet[] }>({
    queryKey: ['route-outlets', route.id],
    queryFn: async () => (await api.get(`/outlets?routeId=${route.id}&limit=200`)).data,
    enabled: isExpanded,
  });

  const { data: assignments } = useQuery<RouteAssignment[]>({
    queryKey: ['route-assignments', route.id],
    queryFn: async () => (await api.get(`/routes/${route.id}/assignments`)).data,
    enabled: isExpanded,
  });

  const deleteAssignment = useMutation({
    mutationFn: (id: string) => api.delete(`/routes/assignments/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['route-assignments', route.id] });
      qc.invalidateQueries({ queryKey: ['routes'] });
    },
  });

  const toggleAssignment = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.patch(`/routes/assignments/${id}`, { isActive }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['route-assignments', route.id] }),
  });

  // Collect all days that have recurring assignments
  const activeDays = new Set(
    (assignments || [])
      .filter(a => a.isActive && a.scheduleType === 'WEEKLY_RECURRING')
      .flatMap(a => a.daysOfWeek)
  );

  const sortedOutlets = [...(outlets?.data || [])].sort((a, b) => (a.sequence || 0) - (b.sequence || 0));

  return (
    <div className={`card overflow-hidden transition-all ${!route.isActive ? 'opacity-60' : ''}`}>
      {/* Card header */}
      <div className="flex items-center gap-3 p-4">
        <button onClick={onToggle} className="flex items-center gap-3 flex-1 text-left min-w-0">
          <div className="w-8 h-8 rounded-lg bg-teal-100 flex items-center justify-center text-teal-700 shrink-0">
            {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm">{route.name}</div>
            <div className="flex items-center gap-2 mt-0.5 text-xs text-gray-400">
              <span><Store size={11} className="inline mr-0.5" />{(route as any)._count?.outlets ?? 0} outlets</span>
              <span>·</span>
              <span>{(route as any)._count?.routeAssignments ?? 0} assignments</span>
              {route.territory && <><span>·</span><span>{route.territory.name}</span></>}
            </div>
          </div>
        </button>

        {/* Day indicators */}
        <div className="hidden sm:flex items-center gap-1">
          {DAYS.map(d => (
            <div key={d.key}
              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium ${
                activeDays.has(d.key) ? 'bg-teal-600 text-white' : 'bg-gray-100 text-gray-400'
              }`}>
              {d.label.charAt(0)}
            </div>
          ))}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={onAssign}
            className="px-3 py-1.5 text-xs font-medium border border-gray-200 rounded-lg hover:bg-gray-50 flex items-center gap-1.5">
            Assign
          </button>
          <button onClick={onEdit} className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg">
            <Edit2 size={15} />
          </button>
          {/* Active toggle */}
          <button onClick={onToggleActive}
            className={`w-9 h-5 rounded-full transition-colors relative ${route.isActive ? 'bg-teal-500' : 'bg-gray-300'}`}>
            <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${route.isActive ? 'translate-x-4' : 'translate-x-0.5'}`} />
          </button>
        </div>
      </div>

      {/* Expanded content */}
      {isExpanded && (
        <div className="border-t border-gray-100 px-4 pb-4 pt-3 space-y-4">
          {/* Shop Sequence */}
          <div>
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Shop Sequence</p>
            {sortedOutlets.length > 0 ? (
              <div className="space-y-1">
                {sortedOutlets.map((o, i) => (
                  <div key={o.id} className="flex items-center gap-3">
                    <div className="w-6 h-6 rounded-full bg-teal-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {i + 1}
                    </div>
                    <span className="text-sm font-medium flex-1">{o.name}</span>
                    <span className="text-xs text-gray-400 font-mono">{o.outletCode}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      o.outletType === 'WHOLESALE' ? 'text-purple-600 bg-purple-50' :
                      o.outletType === 'SUPERMARKET' ? 'text-blue-600 bg-blue-50' :
                      'text-gray-500 bg-gray-100'
                    }`}>{o.outletType.toLowerCase()}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-400">No outlets on this route yet</p>
            )}
          </div>

          {/* Assignments */}
          <div>
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Assignments</p>
            {assignments && assignments.length > 0 ? (
              <div className="space-y-1.5">
                {assignments.map(a => (
                  <div key={a.id} className={`flex items-center gap-3 py-1 ${!a.isActive ? 'opacity-50' : ''}`}>
                    <div className="w-7 h-7 rounded-full bg-gray-200 flex items-center justify-center text-xs font-semibold text-gray-600 shrink-0">
                      {a.user?.name?.charAt(0)}
                    </div>
                    <span className="text-sm font-medium flex-1">{a.user?.name}</span>
                    <span className="text-xs text-teal-600 font-medium">
                      {a.scheduleType === 'WEEKLY_RECURRING'
                        ? a.daysOfWeek.length > 0
                          ? a.daysOfWeek.map(d => d.charAt(0) + d.slice(1).toLowerCase()).join(', ')
                          : '—'
                        : a.date ? new Date(a.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—'
                      }
                    </span>
                    {!a.isActive && <span className="text-xs text-gray-400 italic">inactive</span>}
                    <button
                      title={a.isActive ? 'Deactivate' : 'Activate'}
                      onClick={() => toggleAssignment.mutate({ id: a.id, isActive: !a.isActive })}
                      className={`p-1 ${a.isActive ? 'text-gray-300 hover:text-yellow-500' : 'text-gray-300 hover:text-teal-500'}`}>
                      {a.isActive ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                    </button>
                    <button onClick={() => deleteAssignment.mutate(a.id)}
                      className="text-gray-300 hover:text-red-500 p-1">
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-400">No assignments yet</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// Assign Modal
// ─────────────────────────────────────────────

function AssignModal({ route, onClose }: { route: Route; onClose: () => void }) {
  const qc = useQueryClient();
  const [userId, setUserId] = useState('');
  const [scheduleType, setScheduleType] = useState<'WEEKLY_RECURRING' | 'ONE_TIME'>('WEEKLY_RECURRING');
  const [daysOfWeek, setDaysOfWeek] = useState<DayOfWeek[]>([]);
  const [date, setDate] = useState('');
  const [error, setError] = useState('');

  const { data: users } = useQuery<User[]>({
    queryKey: ['users-assignable'],
    queryFn: async () => {
      const [sp, ob] = await Promise.all([
        api.get('/users?role=SALES_PERSON&isActive=true'),
        api.get('/users?role=ORDER_BOOKER&isActive=true'),
      ]);
      return [...(sp.data?.data ?? sp.data), ...(ob.data?.data ?? ob.data)];
    },
  });

  const createAssignment = useMutation({
    mutationFn: (data: any) => api.post(`/routes/${route.id}/assignments`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['route-assignments', route.id] });
      qc.invalidateQueries({ queryKey: ['routes'] });
      onClose();
    },
    onError: (err: any) => setError(err.response?.data?.message || 'Failed to assign'),
  });

  const toggleDay = (d: DayOfWeek) => {
    setDaysOfWeek(prev => prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d]);
  };

  const handleSubmit = () => {
    setError('');
    if (!userId) { setError('Select a Sales Rep'); return; }
    if (scheduleType === 'WEEKLY_RECURRING' && daysOfWeek.length === 0) {
      setError('Select at least one day'); return;
    }
    if (scheduleType === 'ONE_TIME' && !date) {
      setError('Select a date'); return;
    }
    const u = users?.find(x => x.id === userId);
    if (!u) return;
    createAssignment.mutate({
      userId,
      role: u.role === 'SALES_PERSON' ? 'SALESPERSON' : 'ORDER_BOOKER',
      scheduleType,
      daysOfWeek: scheduleType === 'WEEKLY_RECURRING' ? daysOfWeek : [],
      date: scheduleType === 'ONE_TIME' ? date : undefined,
    });
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="text-base font-semibold">Assign: {route.name}</h2>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-lg"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-1.5">
              <AlertCircle size={13} className="shrink-0" />{error}
            </div>
          )}

          {/* Sales Rep selector */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Sales Rep *</label>
            <select className="input" value={userId} onChange={e => setUserId(e.target.value)}>
              <option value="">— Select Rep —</option>
              <optgroup label="Sales Persons">
                {users?.filter(u => u.role === 'SALES_PERSON').map(u => (
                  <option key={u.id} value={u.id}>{u.name} · {u.employeeCode}</option>
                ))}
              </optgroup>
              <optgroup label="Order Bookers">
                {users?.filter(u => u.role === 'ORDER_BOOKER').map(u => (
                  <option key={u.id} value={u.id}>{u.name} · {u.employeeCode}</option>
                ))}
              </optgroup>
            </select>
          </div>

          {/* Schedule type toggle */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Schedule Type</label>
            <div className="flex border border-gray-200 rounded-xl overflow-hidden">
              <button onClick={() => setScheduleType('WEEKLY_RECURRING')}
                className={`flex-1 py-2.5 text-sm font-medium transition-colors ${
                  scheduleType === 'WEEKLY_RECURRING' ? 'bg-teal-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                }`}>
                Weekly Recurring
              </button>
              <button onClick={() => setScheduleType('ONE_TIME')}
                className={`flex-1 py-2.5 text-sm font-medium transition-colors ${
                  scheduleType === 'ONE_TIME' ? 'bg-teal-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                }`}>
                One-time Date
              </button>
            </div>
          </div>

          {/* Weekly — day picker */}
          {scheduleType === 'WEEKLY_RECURRING' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Day of Week *</label>
              <div className="flex gap-1.5 flex-wrap">
                {DAYS.map(d => (
                  <button key={d.key} onClick={() => toggleDay(d.key)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                      daysOfWeek.includes(d.key)
                        ? 'bg-teal-600 text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}>
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* One-time — date picker */}
          {scheduleType === 'ONE_TIME' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Date *</label>
              <input type="date" className="input" value={date} onChange={e => setDate(e.target.value)}
                min={new Date().toISOString().split('T')[0]} />
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-1">
            <button onClick={onClose} className="btn-secondary flex-1">Cancel</button>
            <button onClick={handleSubmit} className="btn-primary flex-1" disabled={createAssignment.isPending}>
              {createAssignment.isPending ? 'Assigning...' : 'Assign Route'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
