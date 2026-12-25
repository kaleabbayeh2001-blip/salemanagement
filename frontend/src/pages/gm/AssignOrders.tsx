import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { UserCheck, Package, Store, AlertCircle, CheckCircle, Loader2, RefreshCw } from 'lucide-react';
import api from '../../api/client';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
interface Order {
  id: string;
  orderNumber: string;
  status: string;
  totalBoxes: number;
  totalValue: number;
  orderDate: string;
  salespersonId: string | null;
  salesperson: { id: string; name: string; employeeCode: string } | null;
  orderBooker: { id: string; name: string; employeeCode: string };
  outlet: { id: string; name: string; outletCode: string };
  route: { id: string; name: string };
}

interface SalesPerson {
  id: string;
  name: string;
  employeeCode: string;
  role: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────
export default function AssignOrders() {
  const qc = useQueryClient();
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [selections, setSelections]   = useState<Record<string, string>>({}); // orderId → spId
  const [feedback, setFeedback]       = useState<Record<string, { ok: boolean; msg: string }>>({});

  // All orders that are SUBMITTED but have no salesperson yet
  const { data, isLoading, refetch, isRefetching } = useQuery<{ data: Order[]; total: number }>({
    queryKey: ['unassigned-orders'],
    queryFn: async () =>
      (await api.get('/orders?status=SUBMITTED&limit=100')).data,
    select: (res) => ({
      ...res,
      data: res.data.filter((o: Order) => !o.salespersonId),
    }),
    refetchInterval: 30_000, // poll every 30 s so new orders appear automatically
  });

  const { data: salesPersons } = useQuery<SalesPerson[]>({
    queryKey: ['salespeople'],
    queryFn: async () => (await api.get('/users?role=SALES_PERSON&isActive=true')).data,
  });

  const assignMutation = useMutation({
    mutationFn: async ({ orderId, spId }: { orderId: string; spId: string }) => {
      setAssigningId(orderId);
      return (await api.patch(`/orders/${orderId}/assign`, { salespersonId: spId })).data;
    },
    onSuccess: (_data, { orderId }) => {
      setFeedback(f => ({ ...f, [orderId]: { ok: true, msg: 'Assigned ✓' } }));
      setAssigningId(null);
      qc.invalidateQueries({ queryKey: ['unassigned-orders'] });
      // Clear success message after 3 s
      setTimeout(() => setFeedback(f => { const n = { ...f }; delete n[orderId]; return n; }), 3000);
    },
    onError: (err: any, { orderId }) => {
      setFeedback(f => ({
        ...f,
        [orderId]: { ok: false, msg: err.response?.data?.error || 'Failed to assign' },
      }));
      setAssigningId(null);
    },
  });

  function handleAssign(orderId: string) {
    const spId = selections[orderId];
    if (!spId) return;
    setFeedback(f => { const n = { ...f }; delete n[orderId]; return n; });
    assignMutation.mutate({ orderId, spId });
  }

  const unassigned = data?.data ?? [];

  return (
    <div className="bg-gray-50 min-h-screen p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-5">

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Assign Orders</h1>
            <p className="text-xs text-gray-500 mt-0.5">
              Orders submitted by order bookers waiting for a salesperson assignment
            </p>
          </div>
          <button
            onClick={() => refetch()}
            disabled={isRefetching}
            className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-200 transition-colors"
          >
            <RefreshCw size={14} className={isRefetching ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {/* Loading */}
        {isLoading && (
          <div className="flex items-center justify-center py-20 text-gray-400">
            <Loader2 size={28} className="animate-spin mr-3" />
            Loading unassigned orders…
          </div>
        )}

        {/* Empty state */}
        {!isLoading && unassigned.length === 0 && (
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-10 text-center">
            <CheckCircle size={40} className="mx-auto text-green-400 mb-3" />
            <p className="font-semibold text-gray-700">All orders are assigned</p>
            <p className="text-xs text-gray-400 mt-1">No submitted orders are waiting for a salesperson.</p>
          </div>
        )}

        {/* Order cards */}
        {unassigned.map(order => {
          const isThisAssigning = assigningId === order.id;
          const fb = feedback[order.id];
          const selectedSpId = selections[order.id] ?? '';

          return (
            <div
              key={order.id}
              className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden"
            >
              {/* Order info row */}
              <div className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1 space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-gray-900 text-sm">{order.orderNumber}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">
                      Unassigned
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
                    <span className="flex items-center gap-1">
                      <Store size={12} /> {order.outlet.name}
                    </span>
                    <span className="text-gray-300">·</span>
                    <span>{order.route.name}</span>
                    <span className="text-gray-300">·</span>
                    <span className="flex items-center gap-1">
                      <Package size={12} /> {order.totalBoxes} boxes
                    </span>
                    <span className="text-gray-300">·</span>
                    <span>ETB {order.totalValue.toLocaleString()}</span>
                  </div>
                  <div className="text-xs text-gray-400">
                    By {order.orderBooker.name} · {new Date(order.orderDate).toLocaleDateString()}
                  </div>
                </div>

                {/* Assign controls */}
                <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
                  <select
                    value={selectedSpId}
                    onChange={e => setSelections(s => ({ ...s, [order.id]: e.target.value }))}
                    disabled={isThisAssigning}
                    className={`px-3 py-2 border rounded-lg text-sm outline-none transition-colors bg-white ${
                      selectedSpId
                        ? 'border-blue-400 focus:border-blue-500'
                        : 'border-gray-300 focus:border-blue-400'
                    } disabled:opacity-50`}
                  >
                    <option value="">— Select salesperson —</option>
                    {salesPersons?.map(sp => (
                      <option key={sp.id} value={sp.id}>
                        {sp.name} ({sp.employeeCode})
                      </option>
                    ))}
                  </select>

                  <button
                    onClick={() => handleAssign(order.id)}
                    disabled={!selectedSpId || isThisAssigning}
                    className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-sm font-semibold transition-colors active:scale-95 shrink-0"
                  >
                    {isThisAssigning
                      ? <><Loader2 size={14} className="animate-spin" /> Assigning…</>
                      : <><UserCheck size={14} /> Assign</>
                    }
                  </button>
                </div>
              </div>

              {/* Feedback strip */}
              {fb && (
                <div className={`px-4 py-2 text-xs font-medium flex items-center gap-1.5 ${
                  fb.ok
                    ? 'bg-green-50 text-green-700 border-t border-green-100'
                    : 'bg-red-50 text-red-700 border-t border-red-100'
                }`}>
                  {fb.ok
                    ? <CheckCircle size={13} />
                    : <AlertCircle size={13} />
                  }
                  {fb.msg}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
