import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Package, AlertTriangle, TrendingDown, Users, CheckCircle, Bell, Trash2, X, ArrowLeftRight, Warehouse } from 'lucide-react';
import { Link } from 'react-router-dom';
import { format, parseISO, isPast } from 'date-fns';
import api from '../../api/client';
import { SalespersonStock, StockAlert } from '../../types';
import { useAuthStore } from '../../store/authStore';

// ─── Write-Off Confirmation Dialog ───────────────────────────────────────────

interface WriteOffItem {
  inventoryId: string;
  productId: string;
  batchId: string;
  warehouseId: string;
  warehouseName: string | null;
  productName: string;
  sku: string;
  batchNumber: string;
  expiryDate: string;
  qtyBoxes: number;
}

function WriteOffDialog({
  item,
  onConfirm,
  onCancel,
  loading,
}: {
  item: WriteOffItem;
  onConfirm: (qty: number, notes: string) => void;
  onCancel: () => void;
  loading: boolean;
}) {
  const [qty, setQty] = useState(item.qtyBoxes);
  const [notes, setNotes] = useState('');
  const [qtyError, setQtyError] = useState('');

  const handleConfirm = () => {
    if (qty <= 0 || qty > item.qtyBoxes) {
      setQtyError(`Enter a quantity between 1 and ${item.qtyBoxes}`);
      return;
    }
    onConfirm(qty, notes);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
          <div className="flex items-center gap-2">
            <Trash2 size={18} className="text-red-600" />
            <h2 className="text-base font-semibold text-gray-900">Write Off Expired Stock</h2>
          </div>
          <button onClick={onCancel} className="text-gray-400 hover:text-gray-600">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          {/* Warning */}
          <div className="flex items-start gap-3 p-3 bg-red-50 border border-red-200 rounded-lg">
            <AlertTriangle size={18} className="text-red-500 mt-0.5 shrink-0" />
            <div className="text-sm text-red-700">
              This will permanently reduce warehouse stock. This action cannot be undone.
            </div>
          </div>

          {/* Item details */}
          <div className="space-y-1 text-sm">
            <div className="flex justify-between py-1 border-b border-gray-100">
              <span className="text-gray-500">Product</span>
              <span className="font-medium text-gray-900">{item.productName}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-gray-100">
              <span className="text-gray-500">SKU</span>
              <span className="font-mono text-gray-700">{item.sku}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-gray-100">
              <span className="text-gray-500">Batch</span>
              <span className="font-mono text-gray-700">{item.batchNumber}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-gray-100">
              <span className="text-gray-500">Expiry Date</span>
              <span className="font-medium text-red-600">{item.expiryDate.slice(0, 10)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-gray-500">Current Stock</span>
              <span className="font-bold text-gray-900">{item.qtyBoxes} boxes</span>
            </div>
          </div>

          {/* Qty to write off */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Boxes to Write Off <span className="text-red-500">*</span>
            </label>
            <input
              type="number"
              min={1}
              max={item.qtyBoxes}
              className="input w-full"
              value={qty}
              onChange={e => { setQtyError(''); setQty(parseInt(e.target.value) || 0); }}
            />
            {qtyError && <p className="text-xs text-red-600 mt-1">{qtyError}</p>}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Notes (optional)</label>
            <input
              type="text"
              className="input w-full"
              placeholder="e.g. Found during stock count on shelf 3"
              value={notes}
              onChange={e => setNotes(e.target.value)}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex gap-3 px-5 py-4 border-t border-gray-200 bg-gray-50 rounded-b-xl">
          <button
            onClick={onCancel}
            className="btn btn-secondary flex-1 justify-center"
            disabled={loading}
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            className="btn flex-1 justify-center bg-red-600 text-white hover:bg-red-700 border-red-600"
            disabled={loading}
          >
            {loading ? 'Writing off…' : `Write Off ${qty} Box${qty !== 1 ? 'es' : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// Helper: safely format a date string, returning fallback if null/undefined
const fmtDate = (d?: string | null, fallback = '—') =>
  d ? format(parseISO(d), 'dd MMM yyyy') : fallback;

type Tab = 'warehouse' | 'salesperson' | 'alerts' | 'expired';

export default function StoreDashboard() {
  const qc = useQueryClient();
  const currentUser = useAuthStore(s => s.user);
  const [tab, setTab] = useState<Tab>('warehouse');
  const [writeOffItem, setWriteOffItem] = useState<WriteOffItem | null>(null);
  const [writeOffSuccess, setWriteOffSuccess] = useState('');
  const [whFilter, setWhFilter] = useState(''); // '' = all assigned warehouses

  // This storekeeper's assigned warehouses
  const { data: warehouseAssignments = [] } = useQuery({
    queryKey: ['my-warehouses', currentUser?.id],
    queryFn: async () => {
      const res = await api.get(`/users/${currentUser!.id}/warehouses`);
      return res.data as Array<{ id: string; isPrimary: boolean; warehouse: { id: string; name: string; code: string } }>;
    },
    enabled: !!currentUser?.id,
  });
  const isMultiWarehouse = warehouseAssignments.length > 1;

  // Warehouse name lookup for badges
  const whNameById = new Map(warehouseAssignments.map(a => [a.warehouse.id, a.warehouse.name]));

  const whParam = whFilter ? `?warehouseId=${whFilter}` : '';

  const { data: stockReport } = useQuery({
    queryKey: ['stock-report', whFilter],
    queryFn: async () => (await api.get(`/reports/stock${whParam}`)).data,
    refetchInterval: 60_000,
  });

  const { data: pendingGINs } = useQuery({
    queryKey: ['pending-gins'],
    queryFn: async () => (await api.get('/inventory/goods-issues')).data,
  });

  // All salespersons' stock (grouped by salesperson)
  const { data: spStock } = useQuery<SalespersonStock[]>({
    queryKey: ['sp-stock-all'],
    queryFn: async () => (await api.get('/inventory/salesperson-stock')).data,
    refetchInterval: 30_000,
  });

  // Unresolved stock alerts
  const { data: alerts, refetch: refetchAlerts } = useQuery<StockAlert[]>({
    queryKey: ['stock-alerts'],
    queryFn: async () => (await api.get('/inventory/stock-alerts')).data,
    refetchInterval: 30_000,
  });

  const resolveMutation = useMutation({
    mutationFn: (alertId: string) => api.put(`/inventory/stock-alerts/${alertId}/resolve`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['stock-alerts'] });
      qc.invalidateQueries({ queryKey: ['sp-stock-all'] });
    },
  });

  // Fetch all warehouse inventory rows (batch-level) to find expired ones
  const { data: inventoryRows } = useQuery({
    queryKey: ['inventory-all', whFilter],
    queryFn: async () => (await api.get(`/inventory${whParam}`)).data,
    refetchInterval: 60_000,
  });

  // Filter to expired rows that still have stock
  const expiredStock: WriteOffItem[] = (inventoryRows || [])
    .filter((inv: any) =>
      inv.batch?.expiryDate &&
      isPast(new Date(inv.batch.expiryDate)) &&
      inv.qtyBoxes > 0
    )
    .map((inv: any) => ({
      inventoryId: inv.id,
      productId: inv.productId,
      batchId: inv.batchId,
      warehouseId: inv.warehouseId,
      warehouseName: inv.warehouse?.name ?? null,
      productName: inv.product?.name ?? '—',
      sku: inv.product?.sku ?? '—',
      batchNumber: inv.batch?.batchNumber ?? '—',
      expiryDate: inv.batch?.expiryDate ?? '',
      qtyBoxes: inv.qtyBoxes,
    }));

  const writeOffMutation = useMutation({
    mutationFn: (payload: {
      productId: string; batchId: string; warehouseId: string;
      adjustQty: number; reason: string; notes?: string;
    }) => api.post('/inventory/adjust', payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory-all'] });
      qc.invalidateQueries({ queryKey: ['stock-report'] });
      setWriteOffSuccess('Stock written off successfully.');
      setWriteOffItem(null);
      setTimeout(() => setWriteOffSuccess(''), 4000);
    },
  });

  const pending = pendingGINs?.filter((g: any) => g.status === 'PENDING') || [];
  const unresolvedAlerts = alerts?.length || 0;

  // Group spStock by salesperson, then collapse batch rows into one per product within each SP
  const spMap: Record<string, { sp: SalespersonStock['salesperson']; items: SalespersonStock[] }> = {};
  for (const row of spStock || []) {
    const spId = row.salespersonId;
    if (!spMap[spId]) spMap[spId] = { sp: row.salesperson, items: [] };
    const existing = spMap[spId].items.find(i => i.productId === row.productId);
    if (existing) {
      existing.qtyBoxes += row.qtyBoxes;
      if (row.isBelowMinimum) existing.isBelowMinimum = true;
    } else {
      spMap[spId].items.push({ ...row });
    }
  }
  const spGroups = Object.values(spMap);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto">
      {/* Write-Off Confirmation Dialog */}
      {writeOffItem && (
        <WriteOffDialog
          item={writeOffItem}
          loading={writeOffMutation.isPending}
          onCancel={() => setWriteOffItem(null)}
          onConfirm={(qty, notes) =>
            writeOffMutation.mutate({
              productId: writeOffItem.productId,
              batchId: writeOffItem.batchId,
              warehouseId: writeOffItem.warehouseId,
              adjustQty: -qty,
              reason: 'EXPIRED',
              notes: notes || `Expired stock write-off — batch ${writeOffItem.batchNumber}`,
            })
          }
        />
      )}

      <div>
        <h1>Warehouse Dashboard</h1>
        <p className="text-sm text-gray-500 mt-0.5">Inventory & Goods Movement</p>
        {stockReport?.warehouseName && (
          <div className="flex items-center gap-1.5 mt-1 text-sm text-blue-600 font-medium">
            <Warehouse size={14} />
            {stockReport.warehouseName}
          </div>
        )}
      </div>

      {/* Write-off success banner */}
      {writeOffSuccess && (
        <div className="flex items-center gap-3 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
          <CheckCircle size={16} className="shrink-0" />
          {writeOffSuccess}
        </div>
      )}

      {/* Alert banner */}
      {unresolvedAlerts > 0 && (
        <div
          className="card border-red-200 border bg-red-50 cursor-pointer"
          onClick={() => setTab('alerts')}
        >
          <div className="flex items-center gap-2">
            <Bell size={16} className="text-red-500" />
            <span className="text-sm font-semibold text-red-700">
              {unresolvedAlerts} salesperson(s) need stock replenishment
            </span>
            <span className="ml-auto text-xs text-red-500 underline">View →</span>
          </div>
        </div>
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Link to="/store/goods-receiving"
          className="card flex items-center gap-3 p-4 hover:shadow-md transition-shadow border-2 border-blue-100 hover:border-blue-300">
          <div className="p-2 bg-blue-100 rounded-lg"><Package size={20} className="text-blue-600" /></div>
          <div>
            <div className="text-sm font-semibold">Goods Receiving</div>
            <div className="text-xs text-gray-500">Record incoming stock</div>
          </div>
        </Link>
        <Link to="/store/goods-issue"
          className="card flex items-center gap-3 p-4 hover:shadow-md transition-shadow border-2 border-green-100 hover:border-green-300">
          <div className="p-2 bg-green-100 rounded-lg"><TrendingDown size={20} className="text-green-600" /></div>
          <div>
            <div className="text-sm font-semibold">Goods Issue (GIN)</div>
            <div className="text-xs text-gray-500">
              {pending.length > 0
                ? <span className="text-orange-600">{pending.length} pending</span>
                : 'Issue van stock'}
            </div>
          </div>
        </Link>
        <Link to="/store/goods-return"
          className="card flex items-center gap-3 p-4 hover:shadow-md transition-shadow border-2 border-orange-100 hover:border-orange-300">
          <div className="p-2 bg-orange-100 rounded-lg"><ArrowLeftRight size={20} className="text-orange-600" /></div>
          <div>
            <div className="text-sm font-semibold">Goods Return</div>
            <div className="text-xs text-gray-500">Return unsold van stock</div>
          </div>
        </Link>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200">
        {([
          { key: 'warehouse', label: 'Warehouse Stock', icon: Package },
          { key: 'salesperson', label: 'SP Stock', icon: Users },
          { key: 'alerts', label: `Alerts${unresolvedAlerts > 0 ? ` (${unresolvedAlerts})` : ''}`, icon: AlertTriangle },
          { key: 'expired', label: `Expired${expiredStock.length > 0 ? ` (${expiredStock.length})` : ''}`, icon: Trash2 },
        ] as { key: Tab; label: string; icon: any }[]).map(t => (
          <button
            key={t.key}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              tab === t.key
                ? 'border-primary-600 text-primary-700'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            } ${t.key === 'alerts' && unresolvedAlerts > 0 ? 'text-red-600' : ''
              } ${t.key === 'expired' && expiredStock.length > 0 ? 'text-red-600' : ''}`}
            onClick={() => setTab(t.key)}
          >
            <t.icon size={14} />
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'warehouse' && (
        <div className="space-y-4">
          {/* Warehouse filter — sits directly above the stock it filters */}
          {isMultiWarehouse && (
            <div className="flex items-center gap-3 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600">
                <Warehouse size={14} />
                Warehouse
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    whFilter === ''
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300'
                  }`}
                  onClick={() => setWhFilter('')}
                >
                  All
                </button>
                {warehouseAssignments.map(a => (
                  <button
                    key={a.warehouse.id}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                      whFilter === a.warehouse.id
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300'
                    }`}
                    onClick={() => setWhFilter(a.warehouse.id)}
                  >
                    {a.warehouse.name}{a.isPrimary ? ' ★' : ''}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Stock Table */}
          <div className="card space-y-4">
            <h2 className="text-base font-semibold">Stock Summary</h2>
            {!stockReport?.summary || stockReport.summary.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-6">No stock data available</p>
            ) : (
              <>
                {/* Top-level totals: Warehouse + SP + Combined */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-center">
                    <div className="text-xs text-blue-600 font-medium">Warehouse Stock</div>
                    <div className="text-2xl font-bold text-blue-900 mt-1">
                      {(stockReport.stockTotals?.warehouseBoxes ?? stockReport.summary.reduce((s: number, p: any) => s + (p._sum?.qtyBoxes || 0), 0)).toLocaleString()}
                    </div>
                    <div className="text-xs text-blue-500 mt-0.5">boxes in warehouse</div>
                  </div>
                  <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg text-center">
                    <div className="text-xs text-purple-600 font-medium">On Salespersons</div>
                    <div className="text-2xl font-bold text-purple-900 mt-1">
                      {(stockReport.stockTotals?.spBoxes ?? 0).toLocaleString()}
                    </div>
                    <div className="text-xs text-purple-500 mt-0.5">boxes on vans</div>
                  </div>
                  <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-center">
                    <div className="text-xs text-green-600 font-medium">Total in System</div>
                    <div className="text-2xl font-bold text-green-900 mt-1">
                      {(stockReport.stockTotals?.totalBoxes ?? stockReport.summary.reduce((s: number, p: any) => s + (p._sum?.qtyBoxes || 0), 0)).toLocaleString()}
                    </div>
                    <div className="text-xs text-green-500 mt-0.5">warehouse + vans</div>
                  </div>
                </div>

                {/* Secondary stats row */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg">
                    <div className="text-xs text-gray-600 font-medium">Total Products</div>
                    <div className="text-2xl font-bold text-gray-900 mt-1">{stockReport.summary.length}</div>
                  </div>
                  <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg">
                    <div className="text-xs text-orange-600 font-medium">Expiring Soon</div>
                    <div className="text-2xl font-bold text-orange-900 mt-1">{stockReport.expiringProducts?.length || 0}</div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-200 bg-gray-50">
                        <th className="px-3 py-2 text-left font-semibold text-gray-700">Product</th>
                        <th className="px-3 py-2 text-left font-semibold text-gray-700">SKU</th>
                        <th className="px-3 py-2 text-right font-semibold text-gray-700">Warehouse</th>
                        <th className="px-3 py-2 text-right font-semibold text-gray-700">On Vans</th>
                        <th className="px-3 py-2 text-right font-semibold text-gray-700">Total</th>
                        <th className="px-3 py-2 text-center font-semibold text-gray-700">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stockReport.summary.map((s: any) => {
                        const whQty: number = s.warehouseBoxes ?? s._sum?.qtyBoxes ?? 0;
                        const spQty: number = s.spBoxes ?? 0;
                        const total: number = s.totalBoxes ?? whQty;
                        const isExpiring = stockReport.expiringProducts?.some((ep: any) => ep.productId === s.productId);
                        const status = whQty === 0 && spQty === 0
                          ? { label: 'OUT OF STOCK', cls: 'text-red-600 bg-red-50' }
                          : isExpiring
                          ? { label: 'EXPIRING', cls: 'text-orange-600 bg-orange-50' }
                          : whQty < 10
                          ? { label: 'LOW STOCK', cls: 'text-yellow-600 bg-yellow-50' }
                          : { label: 'OK', cls: 'text-green-600 bg-green-50' };
                        return (
                          <tr key={s.productId} className="border-b border-gray-100 hover:bg-gray-50">
                            <td className="px-3 py-3 font-medium">{s.product?.name}</td>
                            <td className="px-3 py-3 text-gray-500">{s.product?.sku}</td>
                            <td className="px-3 py-3 text-right font-bold text-blue-700">{whQty.toLocaleString()}</td>
                            <td className="px-3 py-3 text-right font-bold text-purple-700">{spQty.toLocaleString()}</td>
                            <td className="px-3 py-3 text-right font-bold text-green-700">{total.toLocaleString()}</td>
                            <td className="px-3 py-3 text-center">
                              <span className={`px-2 py-1 rounded-full text-xs font-medium ${status.cls}`}>
                                {status.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    {/* Totals footer */}
                    <tfoot>
                      <tr className="border-t-2 border-gray-300 bg-gray-50 font-bold">
                        <td className="px-3 py-3 text-gray-700" colSpan={2}>Total</td>
                        <td className="px-3 py-3 text-right text-blue-700">
                          {(stockReport.stockTotals?.warehouseBoxes ?? 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-3 text-right text-purple-700">
                          {(stockReport.stockTotals?.spBoxes ?? 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-3 text-right text-green-700">
                          {(stockReport.stockTotals?.totalBoxes ?? 0).toLocaleString()}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Expiring Soon */}
          {stockReport?.expiringProducts?.length > 0 && (
            <div className="card border-orange-200 border">
              <div className="flex items-center gap-2 mb-3">
                <AlertTriangle size={16} className="text-orange-500" />
                <h2 className="text-base font-semibold text-orange-700">Expiring in 30 Days</h2>
              </div>
              {stockReport.expiringProducts.map((inv: any) => (
                <div key={inv.id} className="flex justify-between items-center py-2 border-b border-gray-100 last:border-0">
                  <div>
                    <div className="text-sm font-medium">{inv.product?.name}</div>
                    <div className="text-xs text-gray-500">
                      Batch: {inv.batch?.batchNumber} · Exp: {inv.batch?.expiryDate?.slice(0, 10)}
                    </div>
                    {isMultiWarehouse && inv.warehouse?.name && (
                      <div className="mt-0.5">
                        <span className="inline-flex items-center gap-1 text-xs bg-blue-50 text-blue-700 border border-blue-100 px-1.5 py-0.5 rounded-full font-medium">
                          <Warehouse size={9} />
                          {inv.warehouse.name}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="text-sm font-bold text-orange-600">{inv.qtyBoxes} boxes</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── TAB: Salesperson Stock ── */}
      {tab === 'salesperson' && (
        <div className="space-y-4">
          {spGroups.length === 0 ? (
            <div className="card text-center py-8 text-gray-400">
              <Users size={32} className="mx-auto mb-2 opacity-40" />
              <p className="text-sm">No salesperson stock issued yet</p>
            </div>
          ) : (
            spGroups.map(({ sp, items }) => {
              const hasAlert = items.some(i => i.isBelowMinimum);
              const totalBoxes = items.reduce((s, i) => s + i.qtyBoxes, 0);
              return (
                <div key={sp?.id}
                  className={`card ${hasAlert ? 'border-red-200 border' : 'border-gray-200 border'}`}>
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <div className="font-semibold text-gray-900 flex items-center gap-2">
                        {sp?.name}
                        {hasAlert && (
                          <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
                            <AlertTriangle size={10} /> Low stock
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-gray-500">{sp?.employeeCode}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-gray-900">{totalBoxes} boxes</div>
                      <div className="text-xs text-gray-500">{items.length} product(s)</div>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {items.map(item => (
                      <div key={item.productId}
                        className={`flex justify-between items-start px-2 py-1.5 rounded text-sm ${
                          item.isBelowMinimum ? 'bg-red-50 text-red-800' : 'bg-gray-50 text-gray-700'
                        }`}
                      >
                        <div>
                          <span className="font-medium">{item.product?.name}</span>
                        </div>
                        <div className="text-right shrink-0 ml-3">
                          <span className={`font-bold ${item.isBelowMinimum ? 'text-red-600' : ''}`}>
                            {item.qtyBoxes} boxes
                          </span>
                          {item.isBelowMinimum && (
                            <div className="text-xs text-red-500">
                              min {item.product?.skuConfig?.minimumBoxes}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  {hasAlert && (
                    <div className="mt-2 pt-2 border-t border-red-100">
                      <Link to="/store/goods-issue"
                        className="btn btn-sm w-full justify-center text-red-700 bg-red-50 hover:bg-red-100 border border-red-200">
                        Issue Replenishment GIN →
                      </Link>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ── TAB: Stock Alerts ── */}
      {tab === 'alerts' && (
        <div className="space-y-3">
          {!alerts || alerts.length === 0 ? (
            <div className="card text-center py-8 text-gray-400">
              <CheckCircle size={32} className="mx-auto mb-2 text-green-400" />
              <p className="text-sm">No unresolved stock alerts</p>
            </div>
          ) : (
            alerts.map(alert => (
              <div key={alert.id} className="card border-red-200 border">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <AlertTriangle size={14} className="text-red-500 shrink-0" />
                      <span className="font-semibold text-gray-900">{alert.product?.name}</span>
                    </div>
                    <div className="text-sm text-gray-600 mt-1">
                      SP: <strong>{alert.salesperson?.name}</strong>
                      <span className="text-gray-400 ml-1">({alert.salesperson?.employeeCode})</span>
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      Current: <strong className="text-red-600">{alert.currentBoxes} boxes</strong>
                      {' · '}Minimum: {alert.minimumBoxes} boxes
                      {' · '}Raised: {new Date(alert.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="shrink-0 space-y-1">
                    <Link to="/store/goods-issue"
                      className="btn btn-sm btn-primary block text-center">
                      Issue GIN
                    </Link>
                    <button
                      className="btn btn-sm btn-secondary w-full"
                      onClick={() => resolveMutation.mutate(alert.id)}
                      disabled={resolveMutation.isPending}
                    >
                      {resolveMutation.isPending ? '…' : <><CheckCircle size={12} /> Resolve</>}
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ── TAB: Expired Stock ── */}
      {tab === 'expired' && (
        <div className="space-y-3">
          {expiredStock.length === 0 ? (
            <div className="card text-center py-8 text-gray-400">
              <CheckCircle size={32} className="mx-auto mb-2 text-green-400" />
              <p className="text-sm">No expired stock in warehouse</p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 px-1">
                <Trash2 size={15} className="text-red-600" />
                <p className="text-sm text-red-700 font-medium">
                  {expiredStock.length} batch{expiredStock.length !== 1 ? 'es' : ''} past expiry date — write off to remove from stock
                </p>
              </div>
              {expiredStock.map((item) => (
                <div
                  key={item.inventoryId}
                  className="card border-red-200 border"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-gray-900">{item.productName}</div>
                      <div className="text-sm text-gray-500 mt-0.5">
                        <span className="font-mono">{item.sku}</span>
                      </div>
                      <div className="text-xs text-gray-500 mt-1 space-x-2">
                        <span>Batch: <span className="font-mono text-gray-700">{item.batchNumber}</span></span>
                        <span>·</span>
                        <span>Expired: <span className="text-red-600 font-medium">{item.expiryDate.slice(0, 10)}</span></span>
                        <span>·</span>
                        <span className="font-semibold text-gray-700">{item.qtyBoxes} boxes</span>
                      </div>
                      <div className="mt-1.5">
                        <span className="inline-flex items-center gap-1 text-xs bg-blue-50 text-blue-700 border border-blue-100 px-2 py-0.5 rounded-full font-medium">
                          <Warehouse size={10} />
                          {item.warehouseName ?? whNameById.get(item.warehouseId) ?? '—'}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => setWriteOffItem(item)}
                      className="btn btn-sm flex items-center gap-1.5 bg-red-600 text-white hover:bg-red-700 border-red-600 shrink-0"
                    >
                      <Trash2 size={13} />
                      Write Off
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
