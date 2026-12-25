import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight, CheckCircle, AlertCircle, Clock, XCircle,
  PackageX, ChevronDown, ChevronUp, Warehouse,
} from 'lucide-react';
import { format } from 'date-fns';
import api from '../../api/client';
import { useAuthStore } from '../../store/authStore';

interface ReturnItem {
  id: string;
  productId: string;
  requestedQty: number;
  confirmedQty?: number | null;
  product: { id: string; name: string; sku: string; flavor?: string };
}

interface StockReturn {
  id: string;
  returnNumber: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  spNote?: string;
  storekeeperNote?: string;
  createdAt: string;
  reviewedAt?: string;
  salesperson: { id: string; name: string; employeeCode: string };
  reviewedBy?: { id: string; name: string };
  warehouse?: { id: string; name: string };
  storekeeper?: { id: string; name: string };
  items: ReturnItem[];
}

const STATUS_BADGE: Record<string, string> = {
  PENDING:   'bg-yellow-100 text-yellow-700 border-yellow-200',
  CONFIRMED: 'bg-green-100 text-green-700 border-green-200',
  REJECTED:  'bg-red-100 text-red-600 border-red-200',
};

// ── Confirm dialog ───────────────────────────────────────────────────────────
function ConfirmDialog({
  stockReturn,
  warehouseAssignments,
  onConfirm,
  onCancel,
  loading,
}: {
  stockReturn: StockReturn;
  warehouseAssignments: Array<{ id: string; isPrimary: boolean; warehouse: { id: string; name: string; code: string } }>;
  onConfirm: (items: { stockReturnItemId: string; confirmedQty: number; warehouseId?: string }[], notes: string) => void;
  onCancel: () => void;
  loading: boolean;
}) {
  const [confirmedQtys, setConfirmedQtys] = useState<Record<string, number>>(
    Object.fromEntries(stockReturn.items.map((i) => [i.id, i.requestedQty]))
  );
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const isMulti = warehouseAssignments.length > 1;

  const primaryWarehouseId = warehouseAssignments.find(a => a.isPrimary)?.warehouse.id
    ?? warehouseAssignments[0]?.warehouse.id
    ?? '';

  // GIN-traced suggestion per line: the warehouse that stock was issued from
  const { data: suggestions = [], isSuccess: suggestionsLoaded } = useQuery({
    queryKey: ['return-warehouse-suggestions', stockReturn.id],
    queryFn: async (): Promise<Array<{ stockReturnItemId: string; suggestedWarehouse: { id: string; name: string; code: string } | null }>> => {
      const res = await api.get(`/inventory/stock-returns/${stockReturn.id}/warehouse-suggestions`);
      return res.data;
    },
    enabled: isMulti,
  });
  const suggestedByItem = new Map(suggestions.map(s => [s.stockReturnItemId, s.suggestedWarehouse]));

  // Per-line warehouse selection, pre-filled from the trace (when the
  // storekeeper is assigned to it) or their primary warehouse
  const [lineWarehouse, setLineWarehouse] = useState<Record<string, string>>({});

  useEffect(() => {
    // Single-warehouse fills immediately; multi waits for the GIN trace
    if (isMulti && !suggestionsLoaded) return;
    const assignedIds = new Set(warehouseAssignments.map(a => a.warehouse.id));
    const currentPrimaryId = warehouseAssignments.find(a => a.isPrimary)?.warehouse.id
      ?? warehouseAssignments[0]?.warehouse.id
      ?? '';
    const init: Record<string, string> = {};
    for (const item of stockReturn.items) {
      const sug = suggestedByItem.get(item.id);
      init[item.id] = sug && assignedIds.has(sug.id) ? sug.id : currentPrimaryId;
    }
    setLineWarehouse(init);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestionsLoaded, stockReturn.id, warehouseAssignments]);

  const handleSubmit = () => {
    setErr('');
    for (const item of stockReturn.items) {
      const qty = confirmedQtys[item.id] ?? 0;
      if (qty < 0) return setErr('Confirmed quantities cannot be negative.');
    }
    if (isMulti && stockReturn.items.some(item => !lineWarehouse[item.id])) {
      return setErr('Select a destination warehouse for every product line.');
    }
    const items = stockReturn.items.map((item) => ({
      stockReturnItemId: item.id,
      confirmedQty: confirmedQtys[item.id] ?? 0,
      warehouseId: lineWarehouse[item.id] || undefined,
    }));
    onConfirm(items, notes);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg space-y-4 p-6">
        <h2 className="text-lg font-bold text-gray-900">Confirm Return — {stockReturn.returnNumber}</h2>
        {/* Warehouse routing info */}
        {!isMulti && (
          <div className="flex items-center gap-2 p-2 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700">
            <span className="font-medium">Returning to:</span>
            <span>{warehouseAssignments[0]?.warehouse.name ?? '—'}</span>
          </div>
        )}

        {err && (
          <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm">
            <AlertCircle size={16} /> {err}
          </div>
        )}

        <div className="space-y-3 max-h-72 overflow-y-auto">
          {stockReturn.items.map((item) => (
            <div key={item.id} className="p-3 bg-gray-50 rounded-lg border border-gray-200 space-y-2">
              <div className="flex items-center gap-4">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-gray-900">{item.product.name}</div>
                  <div className="text-xs text-gray-500">{item.product.sku}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs text-gray-400">Requested</div>
                  <div className="text-sm font-semibold">{item.requestedQty}</div>
                </div>
                <div className="shrink-0 w-28">
                  <label className="block text-xs text-gray-500 mb-1 text-center">Confirmed qty</label>
                  <input
                    type="number"
                    min={0}
                    max={item.requestedQty}
                    className="input w-full text-center text-sm"
                    value={confirmedQtys[item.id] ?? item.requestedQty}
                    onChange={(e) =>
                      setConfirmedQtys((prev) => ({ ...prev, [item.id]: parseInt(e.target.value) || 0 }))
                    }
                  />
                </div>
              </div>
              {isMulti && (
                <div className="flex items-center gap-2">
                  <Warehouse size={13} className="text-gray-400 shrink-0" />
                  <select
                    className="input flex-1 text-sm"
                    value={lineWarehouse[item.id] ?? ''}
                    onChange={e => setLineWarehouse(prev => ({ ...prev, [item.id]: e.target.value }))}
                  >
                    <option value="">— destination warehouse —</option>
                    {warehouseAssignments.map(a => (
                      <option key={a.warehouse.id} value={a.warehouse.id}>
                        {a.warehouse.name} ({a.warehouse.code}){a.isPrimary ? ' — Primary' : ''}
                      </option>
                    ))}
                  </select>
                  {suggestedByItem.get(item.id) && (
                    <span className="text-xs text-gray-400 shrink-0">
                      issued from: {suggestedByItem.get(item.id)!.name}
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Note (optional)</label>
          <input
            type="text"
            className="input w-full"
            placeholder="e.g. 1 box counted short — noted"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="flex gap-3 pt-2">
          <button onClick={onCancel} className="btn btn-secondary flex-1">Cancel</button>
          <button
            onClick={handleSubmit}
            disabled={loading}
            className="btn btn-primary flex-1 justify-center"
          >
            <CheckCircle size={16} />
            {loading ? 'Confirming...' : 'Confirm & Move to Warehouse'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Return card ──────────────────────────────────────────────────────────────
function ReturnCard({
  ret,
  onConfirm,
  onReject,
  confirmLoading,
  rejectLoading,
}: {
  ret: StockReturn;
  onConfirm: (ret: StockReturn) => void;
  onReject: (ret: StockReturn) => void;
  confirmLoading: boolean;
  rejectLoading: boolean;
}) {
  const [expanded, setExpanded] = useState(ret.status === 'PENDING');

  return (
    <div className={`card border ${ret.status === 'PENDING' ? 'border-yellow-200' : ret.status === 'CONFIRMED' ? 'border-green-200' : 'border-red-100'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-gray-900">{ret.returnNumber}</span>
            <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${STATUS_BADGE[ret.status]}`}>
              {ret.status === 'PENDING' && <Clock size={11} />}
              {ret.status === 'CONFIRMED' && <CheckCircle size={11} />}
              {ret.status === 'REJECTED' && <XCircle size={11} />}
              {ret.status}
            </span>
          </div>
          <div className="text-sm text-gray-600 mt-0.5">
            SP: {ret.salesperson.name} ({ret.salesperson.employeeCode})
          </div>
          {ret.warehouse && (
            <div className="text-xs text-blue-600 mt-0.5">
              Warehouse: {ret.warehouse.name}
            </div>
          )}
          <div className="text-xs text-gray-400 mt-0.5">
            Submitted: {format(new Date(ret.createdAt), 'dd MMM yyyy HH:mm')}
            {ret.reviewedAt && ` · Reviewed: ${format(new Date(ret.reviewedAt), 'dd MMM yyyy HH:mm')}`}
          </div>
          {ret.spNote && (
            <div className="text-xs text-gray-500 italic mt-1">SP note: {ret.spNote}</div>
          )}
          {ret.storekeeperNote && (
            <div className="text-xs text-gray-500 italic mt-0.5">SK note: {ret.storekeeperNote}</div>
          )}
        </div>

        <button
          onClick={() => setExpanded((v) => !v)}
          className="shrink-0 text-gray-400 hover:text-gray-700 p-1"
        >
          {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
      </div>

      {expanded && (
        <div className="mt-3 space-y-2 pt-3 border-t border-gray-100">
          {ret.items.map((item) => (
            <div key={item.id} className="flex items-center justify-between text-sm">
              <span className="text-gray-700">{item.product.name}
                <span className="text-xs text-gray-400 ml-1">{item.product.sku}</span>
              </span>
              <span className="text-gray-500 text-xs">
                Requested: <strong>{item.requestedQty}</strong>
                {item.confirmedQty !== null && item.confirmedQty !== undefined && (
                  <> · Confirmed: <strong className="text-green-700">{item.confirmedQty}</strong></>
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      {ret.status === 'PENDING' && (
        <div className="mt-3 pt-3 border-t border-gray-100 flex gap-2">
          <button
            onClick={() => onReject(ret)}
            disabled={rejectLoading || confirmLoading}
            className="btn flex-1 justify-center border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            <XCircle size={14} />
            {rejectLoading ? 'Rejecting...' : 'Reject'}
          </button>
          <button
            onClick={() => onConfirm(ret)}
            disabled={confirmLoading || rejectLoading}
            className="btn btn-primary flex-1 justify-center disabled:opacity-50"
          >
            <CheckCircle size={14} />
            {confirmLoading ? 'Confirming...' : 'Verify & Confirm'}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────
export default function StoreGoodsReturn() {
  const qc = useQueryClient();
  const currentUser = useAuthStore(s => s.user);
  const [confirmTarget, setConfirmTarget] = useState<StockReturn | null>(null);
  const [rejectTarget, setRejectTarget] = useState<StockReturn | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [toast, setToast] = useState('');
  const [toastError, setToastError] = useState('');

  const { data: returns, isLoading } = useQuery({
    queryKey: ['stock-returns'],
    queryFn: async () => {
      const res = await api.get('/inventory/stock-returns');
      return res.data as StockReturn[];
    },
  });

  const { data: warehouseAssignments = [] } = useQuery({
    queryKey: ['my-warehouses', currentUser?.id],
    queryFn: async () => {
      const res = await api.get(`/users/${currentUser!.id}/warehouses`);
      return res.data as Array<{ id: string; isPrimary: boolean; warehouse: { id: string; name: string; code: string } }>;
    },
    enabled: !!currentUser?.id,
  });

  const confirmMutation = useMutation({
    mutationFn: async ({ id, items, notes }: { id: string; items: { stockReturnItemId: string; confirmedQty: number; warehouseId?: string }[]; notes: string }) =>
      api.put(`/inventory/stock-returns/${id}/confirm`, { items, notes }),
    onSuccess: () => {
      setToast('Return confirmed — stock moved to warehouse.');
      setConfirmTarget(null);
      qc.invalidateQueries({ queryKey: ['stock-returns'] });
      qc.invalidateQueries({ queryKey: ['stock-report'] });
    },
    onError: (err: any) => setToastError(err.response?.data?.error || 'Confirm failed.'),
  });

  const rejectMutation = useMutation({
    mutationFn: async ({ id, notes }: { id: string; notes: string }) =>
      api.put(`/inventory/stock-returns/${id}/reject`, { notes }),
    onSuccess: () => {
      setToast('Return request rejected.');
      setRejectTarget(null);
      setRejectNote('');
      qc.invalidateQueries({ queryKey: ['stock-returns'] });
    },
    onError: (err: any) => setToastError(err.response?.data?.error || 'Reject failed.'),
  });

  const pending   = (returns || []).filter((r) => r.status === 'PENDING');
  const reviewed  = (returns || []).filter((r) => r.status !== 'PENDING');

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-3xl mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <ArrowLeftRight size={22} className="text-orange-500" />
          Goods Return from Salesperson
        </h1>

      </div>

      {/* Toasts */}
      {toast && (
        <div className="flex items-center gap-3 p-4 bg-green-50 border border-green-200 rounded-lg text-green-700">
          <CheckCircle size={20} className="shrink-0" />
          <span className="text-sm font-medium">{toast}</span>
        </div>
      )}
      {toastError && (
        <div className="flex items-center gap-3 p-4 bg-red-50 border border-red-200 rounded-lg text-red-600">
          <AlertCircle size={20} className="shrink-0" />
          <span className="text-sm">{toastError}</span>
        </div>
      )}

      {/* Loading */}
      {isLoading && (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      )}

      {/* Pending section */}
      {!isLoading && (
        <>
          {pending.length > 0 ? (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-yellow-700 flex items-center gap-2">
                <Clock size={14} /> Pending Review ({pending.length})
              </h2>
              {pending.map((ret) => (
                <ReturnCard
                  key={ret.id}
                  ret={ret}
                  onConfirm={(r) => { setToast(''); setToastError(''); setConfirmTarget(r); }}
                  onReject={(r)  => { setToast(''); setToastError(''); setRejectTarget(r); }}
                  confirmLoading={confirmMutation.isPending}
                  rejectLoading={rejectMutation.isPending}
                />
              ))}
            </div>
          ) : (
            <div className="card text-center py-10 text-gray-400">
              <PackageX size={32} className="mx-auto mb-2 opacity-40" />
              <p className="text-sm">No pending return requests.</p>
            </div>
          )}

          {/* Reviewed history */}
          {reviewed.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-gray-500 flex items-center gap-2">History ({reviewed.length})</h2>
              {reviewed.map((ret) => (
                <ReturnCard
                  key={ret.id}
                  ret={ret}
                  onConfirm={() => {}}
                  onReject={() => {}}
                  confirmLoading={false}
                  rejectLoading={false}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* Confirm dialog */}
      {confirmTarget && (
        <ConfirmDialog
          stockReturn={confirmTarget}
          warehouseAssignments={warehouseAssignments}
          loading={confirmMutation.isPending}
          onCancel={() => setConfirmTarget(null)}
          onConfirm={(items, notes) =>
            confirmMutation.mutate({ id: confirmTarget.id, items, notes })
          }
        />
      )}

      {/* Reject dialog */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm space-y-4 p-6">
            <h2 className="text-lg font-bold text-gray-900">Reject Return — {rejectTarget.returnNumber}</h2>
            <p className="text-sm text-gray-500">The SP's stock will remain unchanged. Add an optional reason.</p>
            <input
              type="text"
              className="input w-full"
              placeholder="Reason (optional)"
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
            />
            <div className="flex gap-3">
              <button onClick={() => { setRejectTarget(null); setRejectNote(''); }} className="btn btn-secondary flex-1">Cancel</button>
              <button
                onClick={() => rejectMutation.mutate({ id: rejectTarget.id, notes: rejectNote })}
                disabled={rejectMutation.isPending}
                className="btn flex-1 justify-center bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
              >
                {rejectMutation.isPending ? 'Rejecting...' : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
