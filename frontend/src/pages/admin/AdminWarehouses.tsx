import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Edit, X, Save, Warehouse, Users } from 'lucide-react';
import api from '../../api/client';
import { useAuthStore } from '../../store/authStore';

interface WarehouseData {
  id: string;
  code: string;
  name: string;
  location: string | null;
  isActive: boolean;
  createdAt: string;
  storekeepers: { id: string; name: string; employeeCode: string }[];
  _count: { storekeepers: number };
}

const EMPTY_FORM = { code: '', name: '', location: '' };

export default function AdminWarehouses() {
  const qc = useQueryClient();
  const currentUser = useAuthStore(s => s.user);
  const isAdmin = currentUser?.role === 'SYSTEM_ADMIN';

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_FORM);
  const [createError, setCreateError] = useState('');

  const [editingWh, setEditingWh] = useState<WarehouseData | null>(null);
  const [editForm, setEditForm] = useState({ name: '', location: '' });
  const [editError, setEditError] = useState('');

  // ── Queries ──────────────────────────────────────────────────────────────────
  const { data: warehouses = [], isLoading } = useQuery<WarehouseData[]>({
    queryKey: ['warehouses'],
    queryFn: async () => (await api.get('/warehouses')).data,
  });

  // ── Mutations ────────────────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: (data: typeof EMPTY_FORM) => api.post('/warehouses', data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['warehouses'] });
      qc.invalidateQueries({ queryKey: ['warehouses-active'] });
      setShowCreate(false);
      setCreateForm(EMPTY_FORM);
      setCreateError('');
    },
    onError: (err: any) => setCreateError(err.response?.data?.error || 'Failed to create warehouse'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.put(`/warehouses/${id}`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['warehouses'] });
      qc.invalidateQueries({ queryKey: ['warehouses-active'] });
      setEditingWh(null);
      setEditError('');
    },
    onError: (err: any) => setEditError(err.response?.data?.error || 'Failed to update warehouse'),
  });

  // ── Handlers ─────────────────────────────────────────────────────────────────
  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    createMutation.mutate(createForm);
  };

  const openEdit = (wh: WarehouseData) => {
    setEditingWh(wh);
    setEditForm({ name: wh.name, location: wh.location ?? '' });
    setEditError('');
  };

  const handleEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWh) return;
    setEditError('');
    updateMutation.mutate({ id: editingWh.id, data: { ...editForm, location: editForm.location || null } });
  };

  const toggleActive = (wh: WarehouseData) => {
    const action = wh.isActive ? 'deactivate' : 'activate';
    if (!confirm(`${action.charAt(0).toUpperCase() + action.slice(1)} "${wh.name}"?`)) return;
    updateMutation.mutate({ id: wh.id, data: { isActive: !wh.isActive } });
  };

  // ── Render ────────────────────────────────────────────────────────────────────
  return (
    <div className="p-3 sm:p-6 space-y-4 sm:space-y-5 max-w-4xl mx-auto">
      <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
        <div>
          <h1>Warehouses</h1>
          <p className="text-sm text-gray-500 mt-0.5">Manage warehouse locations and storekeeper assignments</p>
        </div>
        {isAdmin && (
          <button className="btn-primary shrink-0" onClick={() => { setShowCreate(!showCreate); setCreateError(''); }}>
            <Plus size={16} /> New Warehouse
          </button>
        )}
      </div>

      {/* ── Create Form ── */}
      {isAdmin && showCreate && (
        <div className="card">
          <h2 className="text-base font-semibold mb-4">New Warehouse</h2>
          {createError && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm mb-3">{createError}</div>}
          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Code * <span className="text-gray-400 font-normal">(auto-uppercased)</span></label>
              <input className="input" required value={createForm.code}
                onChange={e => setCreateForm({ ...createForm, code: e.target.value })}
                placeholder="WH-02" />
            </div>
            <div>
              <label className="label">Name *</label>
              <input className="input" required value={createForm.name}
                onChange={e => setCreateForm({ ...createForm, name: e.target.value })}
                placeholder="East Warehouse" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Location</label>
              <input className="input" value={createForm.location}
                onChange={e => setCreateForm({ ...createForm, location: e.target.value })}
                placeholder="Bole sub-city, Addis Ababa" />
            </div>
            <div className="sm:col-span-2 flex gap-3">
              <button type="submit" className="btn-primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Create Warehouse'}
              </button>
              <button type="button" className="btn-secondary"
                onClick={() => { setShowCreate(false); setCreateError(''); }}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Edit Form ── */}
      {editingWh && (
        <div className="card border border-blue-200">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold">Edit — {editingWh.name}</h2>
            <button className="text-gray-400 hover:text-gray-600" onClick={() => setEditingWh(null)}><X size={18} /></button>
          </div>
          {editError && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm mb-3">{editError}</div>}
          <form onSubmit={handleEdit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Name *</label>
              <input className="input" required value={editForm.name}
                onChange={e => setEditForm({ ...editForm, name: e.target.value })} />
            </div>
            <div>
              <label className="label">Location</label>
              <input className="input" value={editForm.location}
                onChange={e => setEditForm({ ...editForm, location: e.target.value })} />
            </div>
            <div className="sm:col-span-2 flex gap-3">
              <button type="submit" className="btn-primary" disabled={updateMutation.isPending}>
                <Save size={14} /> {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setEditingWh(null)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {/* ── List ── */}
      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      ) : warehouses.length === 0 ? (
        <div className="text-center py-12 text-gray-400">No warehouses yet</div>
      ) : (
        <div className="space-y-3">
          {warehouses.map(wh => (
            <div key={wh.id}
              className={`card p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${!wh.isActive ? 'opacity-60' : ''}`}>
              {/* Icon */}
              <div className={`p-2 rounded-lg shrink-0 ${wh.isActive ? 'bg-blue-100' : 'bg-gray-100'}`}>
                <Warehouse size={20} className={wh.isActive ? 'text-blue-600' : 'text-gray-400'} />
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-gray-900">{wh.name}</span>
                  <span className="text-xs font-mono text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">{wh.code}</span>
                  {wh.isActive
                    ? <span className="badge badge-green text-xs">Active</span>
                    : <span className="badge badge-gray text-xs">Inactive</span>}
                </div>
                {wh.location && <div className="text-sm text-gray-500 mt-0.5">{wh.location}</div>}
                {wh.storekeepers.length > 0 ? (
                  <div className="flex items-center gap-1 mt-1 text-xs text-gray-500">
                    <Users size={12} />
                    {wh.storekeepers.map(s => s.name).join(', ')}
                  </div>
                ) : (
                  <div className="text-xs text-amber-600 mt-1">⚠ No storekeeper assigned</div>
                )}
              </div>

              {/* Actions */}
              {isAdmin && (
                <div className="flex gap-2 shrink-0">
                  <button className="btn btn-sm btn-secondary" onClick={() => openEdit(wh)}>
                    <Edit size={13} />
                  </button>
                  <button
                    className={`btn btn-sm btn-secondary ${wh.isActive ? 'text-red-600 hover:bg-red-50' : 'text-green-600 hover:bg-green-50'}`}
                    onClick={() => toggleActive(wh)}
                    title={wh.isActive ? 'Deactivate' : 'Activate'}
                  >
                    {wh.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
