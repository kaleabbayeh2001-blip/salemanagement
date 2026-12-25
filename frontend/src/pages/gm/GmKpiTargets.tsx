import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Edit2, Trash2, AlertCircle, User, Users } from 'lucide-react';
import api from '../../api/client';
import { format } from 'date-fns';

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

const DEFAULT_FORM: FormData = {
  userRole: 'ORDER_BOOKER',
  userId: '',
  visitTarget: 30,
  productiveTarget: 15,
  avgOrderTarget: 2,
  effectiveFrom: new Date().toISOString().split('T')[0],
};

// "Active" = effective today, "Upcoming" = a future date, "Past" = an earlier date.
// Uses the browser's local calendar day, which matches the system's EAT notion of "today"
// when the client runs in East Africa (UTC+3).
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

export default function GmKpiTargets() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm]     = useState(false);
  const [editingId, setEditingId]   = useState<string | null>(null);
  const [error, setError]           = useState('');
  const [success, setSuccess]       = useState('');
  const [formData, setFormData]     = useState<FormData>(DEFAULT_FORM);

  // All targets
  const { data: targetsData, isLoading } = useQuery({
    queryKey: ['kpi-targets'],
    queryFn: async () => {
      const res = await api.get('/kpi-targets?take=200');
      return res.data.targets as KpiTarget[];
    },
  });

  // People list for the person picker
  const { data: people } = useQuery({
    queryKey: ['kpi-people'],
    queryFn: async () => {
      const [spRes, obRes] = await Promise.all([
        api.get('/users?role=SALES_PERSON&isActive=true&take=200'),
        api.get('/users?role=ORDER_BOOKER&isActive=true&take=200'),
      ]);
      const sp = (spRes.data.users ?? spRes.data) as PersonOption[];
      const ob = (obRes.data.users ?? obRes.data) as PersonOption[];
      return [...sp, ...ob];
    },
  });

  const filteredPeople = (people ?? []).filter(p => p.role === formData.userRole);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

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
        setSuccess('Target updated successfully');
      } else {
        await api.post('/kpi-targets', payload);
        setSuccess('Target created successfully');
      }

      queryClient.invalidateQueries({ queryKey: ['kpi-targets'] });
      setShowForm(false);
      setEditingId(null);
      setFormData(DEFAULT_FORM);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to save target');
    }
  };

  const handleEdit = (target: KpiTarget) => {
    setFormData({
      userRole:         target.userRole,
      userId:           target.userId ?? '',
      visitTarget:      target.visitTarget,
      productiveTarget: target.productiveTarget,
      avgOrderTarget:   target.avgOrderTarget,
      effectiveFrom:    target.effectiveFrom.split('T')[0],
    });
    setEditingId(target.id);
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this target? This cannot be undone.')) return;
    try {
      await api.delete(`/kpi-targets/${id}`);
      setSuccess('Target deleted');
      queryClient.invalidateQueries({ queryKey: ['kpi-targets'] });
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to delete target');
    }
  };

  const handleCancel = () => {
    setShowForm(false);
    setEditingId(null);
    setFormData(DEFAULT_FORM);
    setError('');
  };

  const targets = targetsData ?? [];
  // One combined list: Active (today) first, then Upcoming (soonest future first),
  // then Past (most recent first). This makes a just-created future target visible
  // immediately instead of hidden until its effective date.
  const sortedTargets = [...targets].sort((a, b) => {
    const sa = getStatus(a.effectiveFrom);
    const sb = getStatus(b.effectiveFrom);
    if (sa !== sb) return STATUS_ORDER[sa] - STATUS_ORDER[sb];
    const da = new Date(a.effectiveFrom).getTime();
    const db = new Date(b.effectiveFrom).getTime();
    return sa === 'upcoming' ? da - db : db - da; // upcoming: soonest first; else newest first
  });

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

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
        <div>
          <h1>KPI Targets</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Set role defaults or personal targets for Sales Persons and Order Bookers
          </p>
        </div>
        <button onClick={() => setShowForm(true)} className="btn-primary flex items-center gap-2 shrink-0">
          <Plus size={18} /> New Target
        </button>
      </div>

      {/* Alerts */}
      {error && (
        <div className="card flex items-start gap-3 bg-red-50 border border-red-200 text-red-800">
          <AlertCircle size={20} className="shrink-0 mt-0.5" />
          <div><div className="font-semibold">Error</div><div className="text-sm">{error}</div></div>
        </div>
      )}
      {success && (
        <div className="card flex items-start gap-3 bg-green-50 border border-green-200 text-green-800">
          <div className="font-semibold">✓</div><div className="text-sm">{success}</div>
        </div>
      )}

      {/* Form Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-lg p-6 max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-semibold mb-4">
              {editingId ? 'Edit KPI Target' : 'New KPI Target'}
            </h2>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Role */}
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

              {/* Person picker — optional */}
              <div>
                <label className="block text-sm font-medium mb-1">
                  Person
                  <span className="text-xs text-gray-400 ml-1 font-normal">
                    — leave blank to set a role default for everyone
                  </span>
                </label>
                <select
                  value={formData.userId}
                  onChange={e => setFormData({ ...formData, userId: e.target.value })}
                  disabled={!!editingId}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:bg-gray-100"
                >
                  <option value="">— Role Default (all {formData.userRole.replace(/_/g, ' ')}s) —</option>
                  {filteredPeople.map(p => (
                    <option key={p.id} value={p.id}>{p.name} ({p.employeeCode})</option>
                  ))}
                </select>
              </div>

              {/* Metrics */}
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Visit Target <span className="text-xs text-gray-400">(outlets)</span>
                  </label>
                  <input
                    type="number" min="0"
                    value={formData.visitTarget}
                    onChange={e => setFormData({ ...formData, visitTarget: parseInt(e.target.value) || 0 })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Productive Target <span className="text-xs text-gray-400">(with orders)</span>
                  </label>
                  <input
                    type="number" min="0"
                    value={formData.productiveTarget}
                    onChange={e => setFormData({ ...formData, productiveTarget: parseInt(e.target.value) || 0 })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Avg Order <span className="text-xs text-gray-400">(boxes)</span>
                  </label>
                  <input
                    type="number" min="0" step="0.1"
                    value={formData.avgOrderTarget}
                    onChange={e => setFormData({ ...formData, avgOrderTarget: parseFloat(e.target.value) || 0 })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
              </div>

              {/* Effective Date */}
              <div>
                <label className="block text-sm font-medium mb-1">Effective Date</label>
                <input
                  type="date"
                  value={formData.effectiveFrom}
                  onChange={e => setFormData({ ...formData, effectiveFrom: e.target.value })}
                  disabled={!!editingId}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:bg-gray-100"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button type="submit" className="btn-primary flex-1">
                  {editingId ? 'Update' : 'Create'}
                </button>
                <button type="button" onClick={handleCancel} className="btn-secondary flex-1">
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="card">
        {isLoading ? (
          <div className="text-center py-8 text-gray-500">Loading…</div>
        ) : sortedTargets.length === 0 ? (
          <div className="text-center py-8 text-gray-400">
            No KPI targets yet. Create one above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="text-left py-3 px-4">Target For</th>
                  <th className="text-left py-3 px-4">Role</th>
                  <th className="text-right py-3 px-4">Visit</th>
                  <th className="text-right py-3 px-4">Productive</th>
                  <th className="text-right py-3 px-4">Avg Order</th>
                  <th className="text-left py-3 px-4">Effective Date</th>
                  <th className="text-left py-3 px-4">Status</th>
                  <th className="text-left py-3 px-4">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedTargets.map(target => {
                  const status = getStatus(target.effectiveFrom);
                  return (
                    <tr key={target.id} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-3 px-4"><TargetBadge target={target} /></td>
                      <td className="py-3 px-4 text-xs text-gray-500">{target.userRole.replace(/_/g, ' ')}</td>
                      <td className="py-3 px-4 text-right font-medium">{target.visitTarget}</td>
                      <td className="py-3 px-4 text-right font-medium">{target.productiveTarget}</td>
                      <td className="py-3 px-4 text-right">{target.avgOrderTarget}</td>
                      <td className="py-3 px-4 text-xs text-gray-600">
                        {format(new Date(target.effectiveFrom), 'MMM dd, yyyy')}
                      </td>
                      <td className="py-3 px-4"><StatusBadge status={status} /></td>
                      <td className="py-3 px-4 flex gap-2">
                        <button
                          onClick={() => handleEdit(target)}
                          className="p-1.5 hover:bg-blue-100 text-blue-600 rounded"
                          title="Edit"
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          onClick={() => handleDelete(target.id)}
                          className="p-1.5 hover:bg-red-100 text-red-600 rounded"
                          title="Delete"
                        >
                          <Trash2 size={15} />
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
    </div>
  );
}
