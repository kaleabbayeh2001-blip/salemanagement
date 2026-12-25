import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Edit, UserX, UserCheck, KeyRound, X, Save, Warehouse } from 'lucide-react';
import api from '../../api/client';
import { User, UserRole } from '../../types';
import { useAuthStore } from '../../store/authStore';

const ROLE_LABELS: Record<UserRole, string> = {
  GENERAL_MANAGER: 'General Manager',
  SALES_PERSON: 'Sales Person',
  ORDER_BOOKER: 'Order Booker',
  ACCOUNTANT: 'Accountant',
  STOREKEEPER: 'Storekeeper',
  SYSTEM_ADMIN: 'System Admin',
};

const ROLE_COLORS: Record<UserRole, string> = {
  GENERAL_MANAGER: 'badge-purple',
  SALES_PERSON: 'badge-blue',
  ORDER_BOOKER: 'badge-green',
  ACCOUNTANT: 'badge-yellow',
  STOREKEEPER: 'badge-yellow',
  SYSTEM_ADMIN: 'badge-gray',
};

const PROTECTED_ADMIN_EMAIL = 'admin@stika.com';

const EMPTY_CREATE_FORM = {
  employeeCode: '', name: '', email: '', phone: '',
  role: 'SALES_PERSON' as UserRole, password: '',
  warehouseIds: [] as string[],
};

interface WarehouseOption { id: string; code: string; name: string; }

export default function AdminUsers() {
  const qc = useQueryClient();
  const currentUser = useAuthStore(s => s.user);
  const isAdmin = currentUser?.role === 'SYSTEM_ADMIN';

  const [search, setSearch] = useState('');

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);
  const [createError, setCreateError] = useState('');

  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editForm, setEditForm] = useState({
    name: '', phone: '', role: 'SALES_PERSON' as UserRole, warehouseIds: [] as string[],
  });
  const [editError, setEditError] = useState('');

  const [resetUser, setResetUser] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetSuccess, setResetSuccess] = useState(false);

  // ── Queries ──────────────────────────────────────────────────────────────────
  const { data: users, isLoading } = useQuery<User[]>({
    queryKey: ['users', search],
    queryFn: async () => (await api.get(`/users?search=${search}`)).data,
  });

  const { data: warehouses = [] } = useQuery<WarehouseOption[]>({
    queryKey: ['warehouses-active'],
    queryFn: async () => {
      const res = await api.get('/warehouses?isActive=true');
      return res.data;
    },
  });

  // ── Mutations ────────────────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: (data: typeof EMPTY_CREATE_FORM) => api.post('/users', data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      setShowCreateForm(false);
      setCreateForm(EMPTY_CREATE_FORM);
      setCreateError('');
    },
    onError: (err: any) => setCreateError(err.response?.data?.error || 'Failed to create user'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.put(`/users/${id}`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      setEditingUser(null);
      setEditError('');
    },
    onError: (err: any) => setEditError(err.response?.data?.error || 'Failed to update user'),
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => api.put(`/users/${id}/deactivate`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
  });

  const activateMutation = useMutation({
    mutationFn: (id: string) => api.put(`/users/${id}`, { isActive: true }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      api.put(`/users/${id}/reset-password`, { newPassword: password }),
    onSuccess: () => { setResetSuccess(true); setNewPassword(''); setConfirmPassword(''); },
    onError: (err: any) => setResetError(err.response?.data?.error || 'Failed to reset password'),
  });

  // ── Handlers ─────────────────────────────────────────────────────────────────
  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    if (createForm.role === 'STOREKEEPER' && createForm.warehouseIds.length === 0) {
      setCreateError('At least one warehouse is required for storekeepers');
      return;
    }
    createMutation.mutate(createForm);
  };

  const openEdit = (user: User) => {
    setEditingUser(user);
    const existingIds = (user as any).warehouseAssignments?.map((a: any) => a.warehouse.id) ?? 
                        ((user as any).warehouseId ? [(user as any).warehouseId] : []);
    setEditForm({
      name: user.name,
      phone: user.phone ?? '',
      role: user.role,
      warehouseIds: existingIds,
    });
    setEditError('');
  };

  const handleEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError('');
    if (editForm.role === 'STOREKEEPER' && editForm.warehouseIds.length === 0) {
      setEditError('At least one warehouse is required for storekeepers');
      return;
    }
    updateMutation.mutate({ id: editingUser.id, data: editForm });
  };

  const openResetPassword = (user: User) => {
    setResetUser(user);
    setNewPassword(''); setConfirmPassword('');
    setResetError(''); setResetSuccess(false);
  };

  const handleResetPassword = (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    if (newPassword.length < 8) { setResetError('Password must be at least 8 characters'); return; }
    if (newPassword !== confirmPassword) { setResetError('Passwords do not match'); return; }
    if (!resetUser) return;
    resetPasswordMutation.mutate({ id: resetUser.id, password: newPassword });
  };

  // ── Sub-component ─────────────────────────────────────────────────────────────
  const UserActions = ({ user }: { user: User }) => {
    if (user.email === PROTECTED_ADMIN_EMAIL) return null;
    return (
      <div className="flex gap-1.5">
        <button className="btn btn-sm btn-secondary" title="Edit user" onClick={() => openEdit(user)}>
          <Edit size={13} />
        </button>
        <button className="btn btn-sm btn-secondary" title="Reset password" onClick={() => openResetPassword(user)}>
          <KeyRound size={13} />
        </button>
        {user.isActive ? (
          <button className="btn btn-sm btn-secondary text-red-600 hover:bg-red-50" title="Deactivate"
            onClick={() => { if (confirm(`Deactivate ${user.name}?`)) deactivateMutation.mutate(user.id); }}>
            <UserX size={13} />
          </button>
        ) : (
          <button className="btn btn-sm btn-secondary text-green-600 hover:bg-green-50" title="Activate"
            onClick={() => { if (confirm(`Activate ${user.name}?`)) activateMutation.mutate(user.id); }}>
            <UserCheck size={13} />
          </button>
        )}
      </div>
    );
  };

  // ── Render ────────────────────────────────────────────────────────────────────
  return (
    <div className="p-3 sm:p-6 space-y-4 sm:space-y-5 max-w-5xl mx-auto">
      <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
        <h1>Users</h1>
        {isAdmin && (
          <button className="btn-primary shrink-0" onClick={() => { setShowCreateForm(!showCreateForm); setCreateError(''); }}>
            <Plus size={16} /> Add User
          </button>
        )}
      </div>

      {/* ── Create Form ── */}
      {isAdmin && showCreateForm && (
        <div className="card">
          <h2 className="text-base font-semibold mb-4">New User</h2>
          {createError && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm mb-3">{createError}</div>}
          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Employee Code *</label>
              <input className="input" required value={createForm.employeeCode}
                onChange={e => setCreateForm({ ...createForm, employeeCode: e.target.value })} placeholder="EMP-007" />
            </div>
            <div>
              <label className="label">Full Name *</label>
              <input className="input" required value={createForm.name}
                onChange={e => setCreateForm({ ...createForm, name: e.target.value })} placeholder="Kebede Alemu" />
            </div>
            <div>
              <label className="label">Email *</label>
              <input type="email" className="input" required value={createForm.email}
                onChange={e => setCreateForm({ ...createForm, email: e.target.value })} placeholder="user@stika.com" />
            </div>
            <div>
              <label className="label">Phone</label>
              <input className="input" value={createForm.phone}
                onChange={e => setCreateForm({ ...createForm, phone: e.target.value })} placeholder="+251911..." />
            </div>
            <div>
              <label className="label">Role *</label>
              <select className="input" value={createForm.role}
                onChange={e => setCreateForm({ ...createForm, role: e.target.value as UserRole, warehouseIds: [] })}>
                {Object.entries(ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            {createForm.role === 'STOREKEEPER' && (
              <div className="sm:col-span-2">
                <label className="label">Warehouses * <span className="font-normal text-gray-400">(select one or more)</span></label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  {warehouses.map(w => (
                    <label key={w.id} className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${createForm.warehouseIds.includes(w.id) ? 'border-blue-400 bg-blue-50' : 'border-gray-200 hover:border-blue-200'}`}>
                      <input
                        type="checkbox"
                        checked={createForm.warehouseIds.includes(w.id)}
                        onChange={e => {
                          const ids = e.target.checked
                            ? [...createForm.warehouseIds, w.id]
                            : createForm.warehouseIds.filter(id => id !== w.id);
                          setCreateForm({ ...createForm, warehouseIds: ids });
                        }}
                        className="rounded"
                      />
                      <span className="text-sm font-medium">{w.name}</span>
                      <span className="text-xs text-gray-400">({w.code})</span>
                    </label>
                  ))}
                </div>
                {createForm.warehouseIds.length > 0 && (
                  <p className="text-xs text-blue-600 mt-1">Primary: {warehouses.find(w => w.id === createForm.warehouseIds[0])?.name}</p>
                )}
              </div>
            )}
            <div>
              <label className="label">Password *</label>
              <input type="password" className="input" required value={createForm.password}
                onChange={e => setCreateForm({ ...createForm, password: e.target.value })} placeholder="min 8 chars" />
            </div>
            <div className="sm:col-span-2 flex gap-3">
              <button type="submit" className="btn-primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Create User'}
              </button>
              <button type="button" className="btn-secondary"
                onClick={() => { setShowCreateForm(false); setCreateError(''); }}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Edit Form ── */}
      {isAdmin && editingUser && (
        <div className="card border border-blue-200">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold">Edit — {editingUser.name}</h2>
            <button className="text-gray-400 hover:text-gray-600" onClick={() => setEditingUser(null)}><X size={18} /></button>
          </div>
          {editError && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm mb-3">{editError}</div>}
          <form onSubmit={handleEdit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Full Name *</label>
              <input className="input" required value={editForm.name}
                onChange={e => setEditForm({ ...editForm, name: e.target.value })} />
            </div>
            <div>
              <label className="label">Phone</label>
              <input className="input" value={editForm.phone}
                onChange={e => setEditForm({ ...editForm, phone: e.target.value })} />
            </div>
            <div>
              <label className="label">Role *</label>
              <select className="input" value={editForm.role}
                onChange={e => setEditForm({ ...editForm, role: e.target.value as UserRole, warehouseIds: [] })}>
                {Object.entries(ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            {editForm.role === 'STOREKEEPER' && (
              <div className="sm:col-span-2">
                <label className="label">Warehouses * <span className="font-normal text-gray-400">(select one or more)</span></label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  {warehouses.map(w => (
                    <label key={w.id} className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${editForm.warehouseIds.includes(w.id) ? 'border-blue-400 bg-blue-50' : 'border-gray-200 hover:border-blue-200'}`}>
                      <input
                        type="checkbox"
                        checked={editForm.warehouseIds.includes(w.id)}
                        onChange={e => {
                          const ids = e.target.checked
                            ? [...editForm.warehouseIds, w.id]
                            : editForm.warehouseIds.filter(id => id !== w.id);
                          setEditForm({ ...editForm, warehouseIds: ids });
                        }}
                        className="rounded"
                      />
                      <span className="text-sm font-medium">{w.name}</span>
                      <span className="text-xs text-gray-400">({w.code})</span>
                    </label>
                  ))}
                </div>
                {editForm.warehouseIds.length > 0 && (
                  <p className="text-xs text-blue-600 mt-1">Primary: {warehouses.find(w => w.id === editForm.warehouseIds[0])?.name}</p>
                )}
              </div>
            )}
            <div className="sm:col-span-2 flex gap-3">
              <button type="submit" className="btn-primary" disabled={updateMutation.isPending}>
                <Save size={14} /> {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setEditingUser(null)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Reset Password Form ── */}
      {isAdmin && resetUser && (
        <div className="card border border-yellow-200">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold">Reset Password — {resetUser.name}</h2>
            <button className="text-gray-400 hover:text-gray-600"
              onClick={() => { setResetUser(null); setResetSuccess(false); }}><X size={18} /></button>
          </div>
          {resetSuccess ? (
            <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
              Password reset successfully.
              <button className="ml-3 underline" onClick={() => { setResetUser(null); setResetSuccess(false); }}>Close</button>
            </div>
          ) : (
            <>
              {resetError && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm mb-3">{resetError}</div>}
              <form onSubmit={handleResetPassword} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="label">New Password *</label>
                  <input type="password" className="input" required value={newPassword}
                    onChange={e => setNewPassword(e.target.value)} placeholder="min 8 characters" />
                </div>
                <div>
                  <label className="label">Confirm Password *</label>
                  <input type="password" className="input" required value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)} placeholder="repeat password" />
                </div>
                <div className="sm:col-span-2 flex gap-3">
                  <button type="submit" className="btn-primary" disabled={resetPasswordMutation.isPending}>
                    <KeyRound size={14} /> {resetPasswordMutation.isPending ? 'Resetting...' : 'Reset Password'}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => { setResetUser(null); setResetError(''); }}>Cancel</button>
                </div>
              </form>
            </>
          )}
        </div>
      )}

      {/* ── Search ── */}
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input className="input pl-9" placeholder="Search by name, email, or code..."
          value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      {/* ── User List ── */}
      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      ) : users?.length === 0 ? (
        <div className="text-center py-12 text-gray-400">No users found</div>
      ) : (
        <>
          {/* Mobile cards */}
          <div className="sm:hidden space-y-2">
            {users?.map(user => (
              <div key={user.id} className="card p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-medium text-sm">{user.name}</div>
                    <div className="text-xs text-gray-400">{user.employeeCode}</div>
                    <div className="text-xs text-gray-500 mt-0.5 break-all">{user.email}</div>
                    {user.role === 'STOREKEEPER' && (user as any).warehouseAssignments?.length > 0 && (
                      <div className="flex items-center gap-1 text-xs text-blue-600 mt-0.5">
                        <Warehouse size={11} />
                        {(user as any).warehouseAssignments.map((a: any) => a.warehouse.name).join(', ')}
                      </div>
                    )}
                    {user.role === 'STOREKEEPER' && !(user as any).warehouseAssignments?.length && (
                      <div className="text-xs text-red-500 mt-0.5">⚠ No warehouse assigned</div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className={`${ROLE_COLORS[user.role]} text-xs`}>{ROLE_LABELS[user.role]}</span>
                    {user.isActive
                      ? <span className="badge badge-green text-xs">Active</span>
                      : <span className="badge badge-gray text-xs">Inactive</span>}
                  </div>
                </div>
                {isAdmin && <div className="pt-1 border-t border-gray-100"><UserActions user={user} /></div>}
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden sm:block table-container">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Warehouse</th>
                  <th>Status</th>
                  {isAdmin && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {users?.map(user => (
                  <tr key={user.id}>
                    <td>
                      <div className="font-medium">{user.name}</div>
                      <div className="text-xs text-gray-400">{user.employeeCode}</div>
                    </td>
                    <td className="text-gray-600">{user.email}</td>
                    <td><span className={ROLE_COLORS[user.role]}>{ROLE_LABELS[user.role]}</span></td>
                    <td>
                      {user.role === 'STOREKEEPER' ? (
                        (user as any).warehouseAssignments?.length > 0
                          ? <span className="text-sm text-blue-700">{(user as any).warehouseAssignments.map((a: any) => a.warehouse.name).join(', ')}</span>
                          : <span className="text-xs text-red-500">⚠ Not assigned</span>
                      ) : <span className="text-gray-300">—</span>}
                    </td>
                    <td>
                      {user.isActive
                        ? <span className="badge badge-green">Active</span>
                        : <span className="badge badge-gray">Inactive</span>}
                    </td>
                    {isAdmin && <td><UserActions user={user} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
