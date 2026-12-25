import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, Clock, Package, Plus, Trash2, ChevronDown, ChevronUp, X, CalendarClock, Warehouse } from 'lucide-react';
import api from '../../api/client';
import { format } from 'date-fns';
import { useAuthStore } from '../../store/authStore';

// ─── Create GIN Form ─────────────────────────────────────────────────────────

function CreateGINForm({ onCreated }: { onCreated: () => void }) {
  const currentUser = useAuthStore(s => s.user);
  const [salespersonId, setSalespersonId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [manualItems, setManualItems] = useState<Array<{ productId: string; qtyBoxes: number }>>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [newProductId, setNewProductId] = useState('');
  const [newQty, setNewQty] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');

  const { data: users } = useQuery({
    queryKey: ['users-salesperson'],
    queryFn: async () => {
      const res = await api.get('/users?role=SALES_PERSON&isActive=true');
      return res.data;
    },
  });

  const { data: routes } = useQuery({
    queryKey: ['routes'],
    queryFn: async () => {
      const res = await api.get('/routes');
      return res.data;
    },
  });

  const { data: products } = useQuery({
    queryKey: ['products'],
    queryFn: async () => {
      const res = await api.get('/products');
      return res.data;
    },
  });

  type WarehouseAssignment = { id: string; isPrimary: boolean; warehouse: { id: string; name: string; code: string } };

  // Fetch this storekeeper's assigned warehouses
  const { data: warehouseAssignments = [] } = useQuery<WarehouseAssignment[]>({
    queryKey: ['my-warehouses', currentUser?.id],
    queryFn: async () => {
      const res = await api.get(`/users/${currentUser!.id}/warehouses`);
      return res.data as WarehouseAssignment[];
    },
    enabled: !!currentUser?.id,
  });

  // Auto-select warehouse once assignments load
  useEffect(() => {
    if (warehouseAssignments.length === 1) {
      setWarehouseId(warehouseAssignments[0].warehouse.id);
    } else if (warehouseAssignments.length > 1) {
      const primary = warehouseAssignments.find((a) => a.isPrimary);
      if (primary) setWarehouseId(primary.warehouse.id);
    }
  }, [warehouseAssignments]);

  const { data: pendingOrders, isLoading: ordersLoading } = useQuery({
    queryKey: ['orders-for-gin', routeId],
    queryFn: async () => {
      const params = routeId ? `?routeId=${routeId}` : '';
      const res = await api.get(`/inventory/orders-for-gin${params}`);
      return res.data;
    },
    enabled: true,
  });

  const createMutation = useMutation({
    mutationFn: (payload: any) => api.post('/inventory/issue', payload),
    onSuccess: () => {
      onCreated();
      setSalespersonId('');
      setRouteId('');
      setSelectedOrderIds([]);
      setManualItems([]);
      setNote('');
      setError('');
      setScheduledFor('');
    },
    onError: (err: any) => setError(err.response?.data?.error || 'Failed to create GIN'),
  });

  const toggleOrder = (id: string) => {
    setSelectedOrderIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const addManualItem = () => {
    setError('');
    if (!newProductId) return setError('Select a product');
    if (!newQty || parseInt(newQty) <= 0) return setError('Quantity must be greater than 0');

    const existingIdx = manualItems.findIndex(i => i.productId === newProductId);
    if (existingIdx >= 0) {
      const updated = [...manualItems];
      updated[existingIdx].qtyBoxes += parseInt(newQty);
      setManualItems(updated);
    } else {
      setManualItems([...manualItems, { productId: newProductId, qtyBoxes: parseInt(newQty) }]);
    }
    setNewProductId('');
    setNewQty('');
  };

  const removeManualItem = (productId: string) => {
    setManualItems(manualItems.filter(i => i.productId !== productId));
  };

  const handleSubmit = () => {
    setError('');
    if (!salespersonId) return setError('Select a salesperson');
    if (!routeId) return setError('Select a route');
    if (warehouseAssignments.length > 1 && !warehouseId) return setError('Select a warehouse');
    if (selectedOrderIds.length === 0 && manualItems.length === 0) {
      return setError('Select at least one order or add manual items');
    }
    createMutation.mutate({
      salespersonId,
      routeId,
      warehouseId: warehouseId || undefined,
      orderIds: selectedOrderIds,
      items: manualItems.length > 0 ? manualItems : undefined,
      storekeeperNote: note,
      scheduledFor: scheduledFor || undefined,
    });
  };

  const selectedOrders = (pendingOrders || []).filter((o: any) => selectedOrderIds.includes(o.id));
  const totalBoxesFromOrders = selectedOrders.reduce((s: number, o: any) => s + o.totalBoxes, 0);
  const totalBoxesFromManual = manualItems.reduce((s: number, i: any) => s + i.qtyBoxes, 0);
  const totalBoxes = totalBoxesFromOrders + totalBoxesFromManual;

  const getProductName = (productId: string) => {
    return products?.find((p: any) => p.id === productId)?.name || productId;
  };

  return (
    <div className="card space-y-4">
      <h2 className="text-base font-semibold">Create New GIN</h2>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="label">Salesperson *</label>
          <select className="input" value={salespersonId} onChange={e => setSalespersonId(e.target.value)}>
            <option value="">Select salesperson...</option>
            {users?.map((u: any) => (
              <option key={u.id} value={u.id}>{u.name} ({u.employeeCode})</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Route *</label>
          <select className="input" value={routeId} onChange={e => { setRouteId(e.target.value); setSelectedOrderIds([]); }}>
            <option value="">All routes...</option>
            {routes?.map((r: any) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Warehouse selector — only shown when storekeeper manages multiple warehouses */}
      {warehouseAssignments.length > 1 && (
        <div>
          <label className="label">Warehouse * <span className="font-normal text-gray-400 text-xs">(you manage multiple)</span></label>
          <select className="input" value={warehouseId} onChange={e => setWarehouseId(e.target.value)}>
            <option value="">Select warehouse...</option>
            {warehouseAssignments.map(a => (
              <option key={a.warehouse.id} value={a.warehouse.id}>
                {a.warehouse.name} ({a.warehouse.code}){a.isPrimary ? ' — Primary' : ''}
              </option>
            ))}
          </select>
        </div>
      )}
      {warehouseAssignments.length === 1 && (
        <div className="text-xs text-blue-600 -mt-1">
          Issuing from: <span className="font-medium">{warehouseAssignments[0].warehouse.name}</span>
        </div>
      )}

      {/* Orders to attach */}
      <div>
        <label className="label">Select Orders to Issue Stock For (Optional)</label>
        {ordersLoading ? (
          <p className="text-sm text-gray-400 py-3">Loading orders...</p>
        ) : !pendingOrders?.length ? (
          <p className="text-sm text-gray-400 py-3 text-center">No approved orders waiting for stock{routeId ? ' on this route' : ''}.</p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto border rounded-lg p-2 bg-gray-50">
            {pendingOrders.map((order: any) => {
              const selected = selectedOrderIds.includes(order.id);
              return (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => toggleOrder(order.id)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors ${
                    selected
                      ? 'border-blue-400 bg-blue-50'
                      : 'border-gray-200 bg-white hover:border-blue-200 hover:bg-blue-50/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className={`w-4 h-4 rounded border-2 shrink-0 flex items-center justify-center ${selected ? 'bg-blue-500 border-blue-500' : 'border-gray-300'}`}>
                        {selected && <CheckCircle size={12} className="text-white" />}
                      </div>
                      <div>
                        <div className="text-sm font-semibold">{order.orderNumber}</div>
                        <div className="text-xs text-gray-500">{order.outlet?.name} · {order.route?.name}</div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-bold">{order.totalBoxes} boxes</div>
                      <div className="text-xs text-gray-400">{order.items?.length} SKU(s)</div>
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1 pl-6">
                    {order.items?.map((item: any) => (
                      <span key={item.id} className="text-xs bg-gray-100 px-2 py-0.5 rounded">
                        {item.product?.name} ×{item.qtyBoxes}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Manual Product Selection */}
      <div>
        <label className="label">Add Manual Product Selection (Optional)</label>
        <div className="flex gap-2 mb-2">
          <select
            className="input flex-1"
            value={newProductId}
            onChange={e => setNewProductId(e.target.value)}
          >
            <option value="">Select product...</option>
            {products?.map((p: any) => (
              <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
            ))}
          </select>
          <input
            type="number"
            className="input w-24"
            placeholder="Qty"
            value={newQty}
            onChange={e => setNewQty(e.target.value)}
            min="1"
          />
          <button
            type="button"
            onClick={addManualItem}
            className="btn btn-secondary"
          >
            <Plus size={14} />
          </button>
        </div>

        {manualItems.length > 0 && (
          <div className="space-y-2 p-2 bg-gray-50 border rounded-lg">
            {manualItems.map(item => (
              <div key={item.productId} className="flex items-center justify-between text-sm bg-white p-2 rounded border border-gray-200">
                <div>
                  <span className="font-medium">{getProductName(item.productId)}</span>
                  <span className="text-gray-500 ml-2">{item.qtyBoxes} boxes</span>
                </div>
                <button
                  type="button"
                  onClick={() => removeManualItem(item.productId)}
                  className="text-red-500 hover:text-red-700"
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {totalBoxes > 0 && (
        <div className="flex items-center justify-between px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg text-sm">
          <div>
            {selectedOrderIds.length > 0 && <span className="font-medium text-blue-800">{selectedOrderIds.length} order(s)</span>}
            {selectedOrderIds.length > 0 && manualItems.length > 0 && <span className="text-blue-600"> + </span>}
            {manualItems.length > 0 && <span className="font-medium text-blue-800">{manualItems.length} manual item(s)</span>}
          </div>
          <span className="font-bold text-blue-900">{totalBoxes} total boxes</span>
        </div>
      )}

      <div>
        <label className="label">
          Issue Date
          <span className="ml-1 text-xs text-gray-400 font-normal">(leave blank to issue immediately)</span>
        </label>
        <input
          type="date"
          className="input"
          value={scheduledFor}
          min={new Date(Date.now() + 86400000).toISOString().split('T')[0]}
          onChange={e => setScheduledFor(e.target.value)}
        />
        {scheduledFor && (
          <p className="mt-1 text-xs text-amber-600">
            ⏰ Warehouse stock will be reserved today. SP stock and orders activate on {scheduledFor}.
          </p>
        )}
      </div>

      <div>
        <label className="label">Storekeeper Note</label>
        <input className="input" placeholder="Optional note..." value={note} onChange={e => setNote(e.target.value)} />
      </div>

      <button
        onClick={handleSubmit}
        disabled={createMutation.isPending}
        className="btn btn-primary w-full justify-center"
      >
        <Plus size={14} />
        {createMutation.isPending ? 'Creating...' : 'Create GIN'}
      </button>
    </div>
  );
}

// ─── GIN Card ────────────────────────────────────────────────────────────────

function GINCard({ gin, onApprove, loading }: { gin: any; onApprove: () => void; loading: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const isPending = gin.status === 'PENDING';
  const isScheduled = gin.status === 'SCHEDULED';

  const borderColor = isScheduled ? 'border-amber-100' : isPending ? 'border-orange-100' : 'border-green-100';

  return (
    <div className={`card mb-3 ${borderColor} border`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="font-semibold text-gray-900">{gin.ginNumber}</div>
          <div className="text-sm text-gray-600 mt-0.5">
            SP: {gin.salesperson?.name} · Route: {gin.route?.name}
          </div>
          {gin.warehouse && (
            <div className="inline-flex items-center gap-1 mt-1 text-xs bg-blue-50 text-blue-700 border border-blue-100 px-2 py-0.5 rounded-full font-medium">
              <Warehouse size={10} />
              {gin.warehouse.name}
            </div>
          )}
          <div className="text-xs text-gray-400 mt-1">
            {format(new Date(gin.date), 'dd MMM yyyy HH:mm')}
          </div>

          {/* Linked Orders */}
          {gin.orders?.length > 0 && (
            <div className="mt-2">
              <button
                onClick={() => setExpanded(!expanded)}
                className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-medium"
              >
                {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                {gin.orders.length} linked order(s) ·{' '}
                {gin.items?.reduce((s: number, i: any) => s + i.qtyBoxes, 0)} boxes total
              </button>

              {expanded && (
                <div className="mt-2 space-y-2">
                  {/* Linked orders */}
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-gray-500 uppercase tracking-wide">Orders</div>
                    {gin.orders.map((o: any) => (
                      <div key={o.order?.id} className="text-xs bg-blue-50 rounded px-2 py-1.5 flex justify-between">
                        <div>
                          <span className="font-semibold">{o.order?.orderNumber}</span>
                          <span className="text-gray-500 ml-1">· {o.order?.outlet?.name}</span>
                        </div>
                        <span className="font-medium">{o.order?.totalBoxes} boxes</span>
                      </div>
                    ))}
                  </div>
                  {/* Physical items being issued */}
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-gray-500 uppercase tracking-wide">Stock to Issue</div>
                    {gin.items?.map((item: any) => (
                      <div key={item.id} className="text-xs flex gap-2 items-center">
                        <span className="bg-gray-100 px-2 py-0.5 rounded">{item.product?.name}</span>
                        <span className="font-medium">{item.qtyBoxes} boxes</span>
                        <span className="text-gray-400">Batch: {item.batch?.batchNumber}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* No linked orders (legacy GINs) */}
          {!gin.orders?.length && (
            <div className="mt-2 space-y-1">
              {gin.items?.map((item: any) => (
                <div key={item.id} className="text-xs flex gap-2 items-center">
                  <span className="bg-gray-100 px-2 py-0.5 rounded">{item.product?.name}</span>
                  <span className="font-medium">{item.qtyBoxes} boxes</span>
                  <span className="text-gray-400">Batch: {item.batch?.batchNumber}</span>
                </div>
              ))}
            </div>
          )}

          {gin.storekeeperNote && (
            <div className="mt-1.5 text-xs text-gray-500 italic">Note: {gin.storekeeperNote}</div>
          )}
        </div>

        <div className="text-right shrink-0">
          {isScheduled
            ? <span className="badge badge-yellow">Scheduled</span>
            : isPending
            ? <span className="badge badge-yellow">Pending</span>
            : <span className="badge badge-green">Approved</span>
          }
          {isScheduled && gin.scheduledFor && (
            <div className="text-xs text-amber-600 mt-1 font-medium">
              {format(new Date(gin.scheduledFor), 'dd MMM yyyy')}
            </div>
          )}
          {gin.approvedBy && (
            <div className="text-xs text-gray-400 mt-1">by {gin.approvedBy?.name}</div>
          )}
        </div>
      </div>

      {isPending && (
        <div className="mt-3 pt-3 border-t border-gray-100">
          <button
            className="btn btn-success w-full justify-center"
            onClick={onApprove}
            disabled={loading}
          >
            <CheckCircle size={14} />
            {loading ? 'Approving...' : 'Approve & Issue Stock'}
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function StoreGIN() {
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);

  const { data: gins, isLoading } = useQuery({
    queryKey: ['goods-issues'],
    queryFn: async () => {
      const res = await api.get('/inventory/goods-issues');
      return res.data;
    },
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => api.put(`/inventory/goods-issues/${id}/approve`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['goods-issues'] });
      qc.invalidateQueries({ queryKey: ['stock-report'] });
      qc.invalidateQueries({ queryKey: ['orders-for-gin'] });
    },
  });

  const pending = gins?.filter((g: any) => g.status === 'PENDING') || [];
  const scheduled = gins?.filter((g: any) => g.status === 'SCHEDULED') || [];
  const approved = gins?.filter((g: any) => g.status === 'APPROVED') || [];

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-4xl mx-auto">
      <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
        <div>
          <h1>Goods Issue Notes (GIN)</h1>
          <p className="text-sm text-gray-500 mt-0.5">Issue stock to sales personnel for specific orders or manual selection</p>
        </div>
        <button
          className="btn btn-primary shrink-0"
          onClick={() => setShowCreate(!showCreate)}
        >
          {showCreate ? <Trash2 size={14} /> : <Plus size={14} />}
          {showCreate ? 'Cancel' : 'New GIN'}
        </button>
      </div>

      {showCreate && (
        <CreateGINForm onCreated={() => {
          setShowCreate(false);
          qc.invalidateQueries({ queryKey: ['goods-issues'] });
          qc.invalidateQueries({ queryKey: ['orders-for-gin'] });
        }} />
      )}

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      ) : (
        <div className="space-y-4">
          {pending.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-orange-600 mb-2 flex items-center gap-2">
                <Clock size={14} /> Pending Approval ({pending.length})
              </h2>
              {pending.map((gin: any) => (
                <GINCard key={gin.id} gin={gin} onApprove={() => approveMutation.mutate(gin.id)} loading={approveMutation.isPending} />
              ))}
            </div>
          )}
          {scheduled.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-amber-600 mb-2 flex items-center gap-2">
                <CalendarClock size={14} /> Scheduled ({scheduled.length})
              </h2>
              {scheduled.map((gin: any) => (
                <GINCard key={gin.id} gin={gin} onApprove={() => {}} loading={false} />
              ))}
            </div>
          )}
          {approved.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-green-600 mb-2 flex items-center gap-2">
                <CheckCircle size={14} /> Approved ({approved.length})
              </h2>
              {approved.map((gin: any) => (
                <GINCard key={gin.id} gin={gin} onApprove={() => {}} loading={false} />
              ))}
            </div>
          )}
          {gins?.length === 0 && (
            <div className="text-center py-12 text-gray-400">
              <Package size={36} className="mx-auto mb-2 opacity-40" />
              <p>No Goods Issue Notes yet</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
