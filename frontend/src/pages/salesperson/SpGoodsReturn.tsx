import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight, CheckCircle, AlertCircle, Send, PackageX,
  Clock, XCircle, User, Warehouse, ChevronDown, ChevronUp,
} from 'lucide-react';
import { format } from 'date-fns';
import api from '../../api/client';

// ── Types ────────────────────────────────────────────────────────────────────

interface ProductRow {
  product: { id: string; name: string; sku: string; flavor?: string };
  totalBoxes: number;
}

interface StockGroup {
  storekeeper: { id: string; name: string } | null;
  warehouse:   { id: string; name: string } | null;
  products:    ProductRow[];
}

interface StockReturn {
  id: string;
  returnNumber: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  spNote?: string;
  storekeeperNote?: string;
  createdAt: string;
  storekeeper?: { id: string; name: string };
  warehouse?:   { id: string; name: string };
  items: {
    id: string;
    productId: string;
    requestedQty: number;
    confirmedQty?: number;
    product: { name: string; sku: string };
  }[];
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_BADGE: Record<string, string> = {
  PENDING:   'bg-yellow-100 text-yellow-700 border-yellow-200',
  CONFIRMED: 'bg-green-100 text-green-700 border-green-200',
  REJECTED:  'bg-red-100 text-red-600 border-red-200',
};
const STATUS_ICON: Record<string, React.ReactNode> = {
  PENDING:   <Clock size={13} />,
  CONFIRMED: <CheckCircle size={13} />,
  REJECTED:  <XCircle size={13} />,
};

// ── Single storekeeper group form ────────────────────────────────────────────

function StockGroupForm({
  group,
  hasPendingForThisSK,
  pendingReturn,
}: {
  group: StockGroup;
  hasPendingForThisSK: boolean;
  pendingReturn?: StockReturn;
}) {
  const qc = useQueryClient();
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});
  const [notes, setNotes]           = useState('');
  const [success, setSuccess]       = useState('');
  const [error, setError]           = useState('');
  const [collapsed, setCollapsed]   = useState(false);

  const skLabel      = group.storekeeper?.name ?? 'Unknown Storekeeper';
  const whLabel      = group.warehouse?.name   ?? 'Unknown Warehouse';
  const totalSelected = Object.values(returnQtys).reduce((s, q) => s + (q > 0 ? q : 0), 0);

  const submitMutation = useMutation({
    mutationFn: async (payload: { items: { productId: string; requestedQty: number }[]; notes?: string }) => {
      const res = await api.post('/inventory/stock-returns', payload);
      return res.data;
    },
    onSuccess: (data) => {
      setSuccess(`Return ${data.stockReturn.returnNumber} submitted to ${skLabel}. Waiting for confirmation.`);
      setReturnQtys({});
      setNotes('');
      qc.invalidateQueries({ queryKey: ['my-stock-returns'] });
      qc.invalidateQueries({ queryKey: ['sp-stock-grouped'] });
    },
    onError: (err: any) => {
      setError(err.response?.data?.error || 'Failed to submit return request.');
    },
  });

  const handleSubmit = () => {
    setError('');
    setSuccess('');

    const items = Object.entries(returnQtys)
      .filter(([, qty]) => qty > 0)
      .map(([productId, requestedQty]) => ({ productId, requestedQty }));

    if (items.length === 0) return setError('Enter a return quantity for at least one product.');

    for (const item of items) {
      const held = group.products.find(p => p.product.id === item.productId)?.totalBoxes ?? 0;
      if (item.requestedQty > held) {
        const name = group.products.find(p => p.product.id === item.productId)?.product.name || item.productId;
        return setError(`Cannot return ${item.requestedQty} boxes of "${name}" — you only hold ${held}.`);
      }
    }

    submitMutation.mutate({ items, notes: notes || undefined });
  };

  return (
    <div className="card border border-gray-200 space-y-4">
      {/* Group header */}
      <div
        className="flex items-center justify-between cursor-pointer"
        onClick={() => setCollapsed(v => !v)}
      >
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <User size={15} className="text-primary-600 shrink-0" />
            <span className="font-semibold text-gray-900">{skLabel}</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-gray-500 ml-5">
            <Warehouse size={12} className="text-gray-400" />
            {whLabel}
          </div>
        </div>
        <button className="text-gray-400 hover:text-gray-700 p-1">
          {collapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
      </div>

      {!collapsed && (
        <>
          {/* Alerts */}
          {success && (
            <div className="flex items-start gap-2 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
              <CheckCircle size={16} className="shrink-0 mt-0.5" /> {success}
            </div>
          )}
          {error && (
            <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm">
              <AlertCircle size={16} className="shrink-0 mt-0.5" /> {error}
            </div>
          )}

          {/* Pending notice for this SK */}
          {hasPendingForThisSK && pendingReturn && (
            <div className="flex items-start gap-2 p-3 bg-yellow-50 border border-yellow-200 rounded-lg text-yellow-700 text-sm">
              <Clock size={16} className="shrink-0 mt-0.5" />
              <span>
                Pending return <strong>{pendingReturn.returnNumber}</strong> is awaiting {skLabel}'s review.
                You cannot submit another until it is processed.
              </span>
            </div>
          )}

          {!hasPendingForThisSK && (
            <>
              {/* Product rows */}
              <div className="space-y-2">
                {group.products.map(({ product, totalBoxes }) => {
                  const qty   = returnQtys[product.id] ?? 0;
                  const isOver = qty > totalBoxes;
                  return (
                    <div
                      key={product.id}
                      className={`flex items-center gap-3 p-3 rounded-lg border transition-colors ${
                        isOver    ? 'border-red-300 bg-red-50'
                        : qty > 0 ? 'border-orange-300 bg-orange-50'
                                  : 'border-gray-100 bg-gray-50'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-gray-900 truncate">{product.name}</div>
                        <div className="text-xs text-gray-400">
                          {product.sku}{product.flavor ? ` · ${product.flavor}` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs text-gray-400">On van</div>
                        <div className="text-sm font-semibold text-gray-700">{totalBoxes} boxes</div>
                      </div>
                      <div className="shrink-0 w-28">
                        <label className="block text-xs text-gray-400 mb-1 text-center">Return qty</label>
                        <input
                          type="number"
                          min={0}
                          max={totalBoxes}
                          className={`input w-full text-center text-sm ${isOver ? 'border-red-400 focus:ring-red-300' : ''}`}
                          placeholder="0"
                          value={qty === 0 ? '' : qty}
                          onChange={(e) =>
                            setReturnQtys(prev => ({ ...prev, [product.id]: parseInt(e.target.value) || 0 }))
                          }
                        />
                        {isOver && <p className="text-xs text-red-500 mt-0.5 text-center">Max {totalBoxes}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Note */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Note to {skLabel} (optional)</label>
                <input
                  type="text"
                  className="input w-full"
                  placeholder="e.g. 2 damaged boxes included"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              {/* Submit */}
              <button
                onClick={handleSubmit}
                disabled={submitMutation.isPending || totalSelected === 0}
                className="btn btn-primary w-full justify-center py-2.5 font-medium disabled:opacity-50"
              >
                <Send size={15} />
                {submitMutation.isPending
                  ? 'Submitting...'
                  : `Return to ${skLabel}${totalSelected > 0 ? ` (${totalSelected} boxes)` : ''}`}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────

export default function SpGoodsReturn() {
  // ── Grouped stock ────────────────────────────────────────────────────────
  const { data: groups, isLoading: groupsLoading } = useQuery({
    queryKey: ['sp-stock-grouped'],
    queryFn: async () => {
      const res = await api.get('/inventory/salesperson-stock/grouped-by-storekeeper');
      return res.data as StockGroup[];
    },
  });

  // ── My past return requests ──────────────────────────────────────────────
  const { data: myReturns } = useQuery({
    queryKey: ['my-stock-returns'],
    queryFn: async () => {
      const res = await api.get('/inventory/stock-returns');
      return res.data as StockReturn[];
    },
  });

  // Map: storekeperId → pending StockReturn (at most one per SK)
  const pendingBySK = new Map<string, StockReturn>();
  (myReturns || [])
    .filter(r => r.status === 'PENDING')
    .forEach(r => {
      if (r.storekeeper) pendingBySK.set(r.storekeeper.id, r);
    });

  const noStock = !groupsLoading && (!groups || groups.length === 0);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-2xl mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <ArrowLeftRight size={22} className="text-orange-500" />
          Return Goods to Store
        </h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Stock is grouped by the storekeeper who issued it. Each group returns to its own storekeeper.
        </p>
      </div>

      {/* Loading */}
      {groupsLoading && (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-primary-600" />
        </div>
      )}

      {/* Empty */}
      {noStock && (
        <div className="card text-center py-12 text-gray-400">
          <PackageX size={36} className="mx-auto mb-2 opacity-40" />
          <p className="text-sm">You have no stock on hand to return.</p>
        </div>
      )}

      {/* One form card per storekeeper */}
      {(groups || []).map((group, idx) => {
        const skId              = group.storekeeper?.id ?? '__unknown__';
        const hasPending        = pendingBySK.has(skId);
        const pendingReturn     = pendingBySK.get(skId);
        return (
          <StockGroupForm
            key={skId + idx}
            group={group}
            hasPendingForThisSK={hasPending}
            pendingReturn={pendingReturn}
          />
        );
      })}

      {/* Return history */}
      {myReturns && myReturns.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-semibold text-gray-900 text-sm border-t border-gray-100 pt-4">Return History</h2>
          {myReturns.map((ret) => (
            <div key={ret.id} className="card space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-semibold text-gray-900 text-sm">{ret.returnNumber}</div>
                  <div className="text-xs text-gray-400">{format(new Date(ret.createdAt), 'dd MMM yyyy HH:mm')}</div>
                  <div className="flex flex-wrap gap-3 mt-0.5">
                    {ret.storekeeper && (
                      <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                        <User size={11} className="text-gray-400" /> {ret.storekeeper.name}
                      </span>
                    )}
                    {ret.warehouse && (
                      <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                        <Warehouse size={11} className="text-gray-400" /> {ret.warehouse.name}
                      </span>
                    )}
                  </div>
                </div>
                <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full border ${STATUS_BADGE[ret.status]}`}>
                  {STATUS_ICON[ret.status]} {ret.status}
                </span>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-gray-100">
                {ret.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-sm">
                    <span className="text-gray-700">{item.product.name}</span>
                    <span className="text-gray-500 text-xs">
                      Requested: <strong>{item.requestedQty}</strong>
                      {item.confirmedQty !== null && item.confirmedQty !== undefined && (
                        <> · Confirmed: <strong className="text-green-700">{item.confirmedQty}</strong></>
                      )}
                    </span>
                  </div>
                ))}
              </div>

              {ret.storekeeperNote && (
                <div className="text-xs text-gray-500 bg-gray-50 rounded px-3 py-2 border border-gray-100">
                  Storekeeper note: {ret.storekeeperNote}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
