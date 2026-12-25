import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Warehouse, Truck, Package, RefreshCw, AlertTriangle,
  Boxes, TrendingUp, Coins, Users, ChevronDown, ChevronRight,
} from 'lucide-react';
import api from '../../api/client';
import {
  StockReport, SalespersonStock,
} from '../../types';
import { format } from 'date-fns';

interface WarehouseOption {
  id: string;
  name: string;
  code: string;
}

const POLL_INTERVAL = 60_000;

const fmtBoxes = (n: number | undefined) => (n ?? 0).toLocaleString();
const fmtMoney = (n: number | undefined) =>
  (n ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Boxes × per-box purchase price — values stock at cost. */
const valueOf = (boxes: number, price?: number) => (price ? boxes * price : 0);

export default function AccStockReview() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'summary' | 'salesperson'>('summary');
  const [expandedSp, setExpandedSp] = useState<string | null>(null);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('');

  // Fetch active warehouses for the dropdown
  const { data: warehouses = [] } = useQuery<WarehouseOption[]>({
    queryKey: ['warehouses-active'],
    queryFn: async () => {
      const res = await api.get('/warehouses?isActive=true');
      return res.data;
    },
  });

  const { data: stock, isFetching } = useQuery<StockReport>({
    queryKey: ['acc-stock-report', selectedWarehouseId],
    queryFn: async () => {
      const params = selectedWarehouseId ? `?warehouseId=${selectedWarehouseId}` : '';
      return (await api.get(`/reports/stock${params}`)).data;
    },
    refetchInterval: POLL_INTERVAL,
    staleTime: 0,
  });

  // Per-salesperson stock (read-only). ACCOUNTANT is now authorized for this endpoint.
  const { data: spStock, isFetching: fetchingSp } = useQuery<SalespersonStock[]>({
    queryKey: ['acc-sp-stock'],
    queryFn: async () => (await api.get('/inventory/salesperson-stock')).data,
    refetchInterval: POLL_INTERVAL,
    staleTime: 0,
  });

  const summary = stock?.summary ?? [];
  const totals = stock?.stockTotals;
  const expiring = stock?.expiringProducts ?? [];

  // ── System-wide valuation ────────────────────────────────────────────
  const valuation = useMemo(() => {
    let whSelling = 0, whCost = 0, spSelling = 0, spCost = 0;
    for (const s of summary) {
      const sell = s.product?.skuConfig?.purchasePrice;
      const cost = s.product?.skuConfig?.purchasePrice;
      whSelling += valueOf(s.warehouseBoxes, sell);
      whCost    += valueOf(s.warehouseBoxes, cost);
      spSelling += valueOf(s.spBoxes, sell);
      spCost    += valueOf(s.spBoxes, cost);
    }
    return {
      whSelling, whCost, spSelling, spCost,
      totalSelling: whSelling + spSelling,
      totalCost: whCost + spCost,
      potentialMargin: (whSelling + spSelling) - (whCost + spCost),
    };
  }, [summary]);

  // ── Group salesperson stock rows by salesperson, then by product within each SP ──────────────
  const spGroups = useMemo(() => {
    const map: Record<string, { sp: SalespersonStock['salesperson']; items: SalespersonStock[] }> = {};
    for (const row of spStock ?? []) {
      const sp = row.salesperson;
      if (!sp) continue;
      (map[sp.id] ??= { sp, items: [] }).items.push(row);
    }
    // Within each SP, collapse batch rows into one row per product
    return Object.values(map)
      .sort((a, b) => (a.sp?.name || '').localeCompare(b.sp?.name || ''))
      .map(group => {
        const productMap = new Map<string, SalespersonStock>();
        for (const item of group.items) {
          const existing = productMap.get(item.productId);
          if (existing) {
            existing.qtyBoxes += item.qtyBoxes;
            if (item.isBelowMinimum) existing.isBelowMinimum = true;
          } else {
            productMap.set(item.productId, { ...item });
          }
        }
        return { sp: group.sp, items: Array.from(productMap.values()) };
      });
  }, [spStock]);

  function refreshAll() {
    qc.refetchQueries({ queryKey: ['acc-stock-report', selectedWarehouseId] });
    qc.refetchQueries({ queryKey: ['acc-sp-stock'] });
  }

  const live = !isFetching && !fetchingSp;
  const selectedWarehouse = warehouses.find(w => w.id === selectedWarehouseId);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto">

      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1>Stock Review</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {format(new Date(), 'EEEE, dd MMMM yyyy')} · Financial stock position (warehouse + salesperson)
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {/* Warehouse filter dropdown */}
          <div className="flex items-center gap-1.5">
            <Warehouse size={15} className="text-gray-400" />
            <select
              className="input py-1.5 text-sm pr-8 min-w-[160px]"
              value={selectedWarehouseId}
              onChange={e => setSelectedWarehouseId(e.target.value)}
            >
              <option value="">All Warehouses</option>
              {warehouses.map(wh => (
                <option key={wh.id} value={wh.id}>{wh.name} ({wh.code})</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-gray-400">
            <span className={`h-2 w-2 rounded-full inline-block ${live ? 'bg-green-500' : 'bg-amber-400 animate-pulse'}`} />
            <span>{live ? 'Up to date' : 'Updating…'}</span>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={refreshAll} title="Refresh now">
            <RefreshCw size={13} className={isFetching || fetchingSp ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* Warehouse filter banner */}
      {selectedWarehouse && (
        <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700">
          <Warehouse size={14} className="shrink-0" />
          <span>Showing stock for <strong>{selectedWarehouse.name}</strong> ({selectedWarehouse.code})</span>
          <button
            className="ml-auto text-xs text-blue-500 hover:text-blue-700 underline"
            onClick={() => setSelectedWarehouseId('')}
          >
            Clear filter
          </button>
        </div>
      )}

      {/* ── Totals cards ───────────────────────────────────────────── */}
      <div>
        <h2 className="text-base font-semibold text-gray-700 mb-3">Stock Position</h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">

          <div className="card border border-blue-200 bg-blue-50">
            <div className="flex items-center gap-2 mb-1">
              <Warehouse size={15} className="text-blue-600" />
              <span className="text-xs font-medium text-blue-700">Warehouse Boxes</span>
            </div>
            <div className="text-2xl font-bold text-blue-700">{fmtBoxes(totals?.warehouseBoxes)}</div>
            <div className="text-xs text-blue-600 mt-0.5">
              ETB {fmtMoney(valuation.whSelling)} at sell · {fmtMoney(valuation.whCost)} cost
            </div>
          </div>

          <div className="card border border-purple-200 bg-purple-50">
            <div className="flex items-center gap-2 mb-1">
              <Truck size={15} className="text-purple-600" />
              <span className="text-xs font-medium text-purple-700">Salesperson Boxes</span>
            </div>
            <div className="text-2xl font-bold text-purple-700">{fmtBoxes(totals?.spBoxes)}</div>
            <div className="text-xs text-purple-600 mt-0.5">
              ETB {fmtMoney(valuation.spSelling)} at sell · {fmtMoney(valuation.spCost)} cost
            </div>
          </div>

          <div className="card border border-green-200 bg-green-50">
            <div className="flex items-center gap-2 mb-1">
              <Boxes size={15} className="text-green-600" />
              <span className="text-xs font-medium text-green-700">Total Boxes</span>
            </div>
            <div className="text-2xl font-bold text-green-700">{fmtBoxes(totals?.totalBoxes)}</div>
            <div className="text-xs text-green-600 mt-0.5">warehouse + salesperson</div>
          </div>

          <div className="card border border-emerald-200 bg-emerald-50">
            <div className="flex items-center gap-2 mb-1">
              <Coins size={15} className="text-emerald-600" />
              <span className="text-xs font-medium text-emerald-700">Stock Value (selling)</span>
            </div>
            <div className="text-2xl font-bold text-emerald-700">ETB {fmtMoney(valuation.totalSelling)}</div>
            <div className="text-xs text-emerald-600 mt-0.5 flex items-center gap-1">
              <TrendingUp size={11} />
              Potential margin ETB {fmtMoney(valuation.potentialMargin)}
            </div>
          </div>
        </div>
      </div>

      {/* ── Tabs ────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-1 border-b border-gray-200">
        {[
          { key: 'summary', label: 'By Product', icon: <Package size={14} /> },
          { key: 'salesperson', label: `By Salesperson (${spGroups.length})`, icon: <Users size={14} /> },
        ].map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key as typeof tab)}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === t.key
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* ── TAB: By Product ────────────────────────────────────────── */}
      {tab === 'summary' && (
        <div className="space-y-4">
          {/* Expiring alert */}
          {expiring.length > 0 && (
            <div className="border border-orange-300 bg-orange-50 rounded-xl p-3 flex items-start gap-2">
              <AlertTriangle size={16} className="text-orange-600 shrink-0 mt-0.5" />
              <div className="text-sm text-orange-700">
                <span className="font-semibold">{expiring.length}</span> batch
                {expiring.length !== 1 ? 'es' : ''} expiring within 30 days — review before counting as healthy stock.
              </div>
            </div>
          )}

          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="px-3 py-2 text-left font-semibold text-gray-700">Product</th>
                  <th className="px-3 py-2 text-left font-semibold text-gray-700">Brand</th>
                  <th className="px-3 py-2 text-left font-semibold text-gray-700">SKU</th>
                  <th className="px-3 py-2 text-right font-semibold text-gray-700">Warehouse</th>
                  <th className="px-3 py-2 text-right font-semibold text-gray-700">Salesperson</th>
                  <th className="px-3 py-2 text-right font-semibold text-gray-700">Total</th>
                  <th className="px-3 py-2 text-right font-semibold text-gray-700">Value (sell)</th>
                  <th className="px-3 py-2 text-right font-semibold text-gray-700">Value (cost)</th>
                  <th className="px-3 py-2 text-center font-semibold text-gray-700">Status</th>
                </tr>
              </thead>
              <tbody>
                {summary.map(s => {
                  const sell = s.product?.skuConfig?.purchasePrice;
                  const cost = s.product?.skuConfig?.purchasePrice;
                  const total = s.totalBoxes ?? 0;
                  const isExpiring = expiring.some(ep => ep.productId === s.productId);
                  const status =
                    s.warehouseBoxes === 0 && s.spBoxes === 0
                      ? { label: 'OUT OF STOCK', cls: 'text-red-600 bg-red-50' }
                      : isExpiring
                        ? { label: 'EXPIRING', cls: 'text-orange-600 bg-orange-50' }
                        : total < 10
                          ? { label: 'LOW', cls: 'text-yellow-600 bg-yellow-50' }
                          : { label: 'OK', cls: 'text-green-600 bg-green-50' };
                  return (
                    <tr key={s.productId} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="px-3 py-3 font-medium text-gray-800">{s.product?.name ?? '—'}</td>
                      <td className="px-3 py-3 text-gray-500">{s.product?.brand?.name ?? '—'}</td>
                      <td className="px-3 py-3 text-gray-500">{s.product?.sku ?? '—'}</td>
                      <td className="px-3 py-3 text-right font-bold text-blue-700">{fmtBoxes(s.warehouseBoxes)}</td>
                      <td className="px-3 py-3 text-right font-bold text-purple-700">{fmtBoxes(s.spBoxes)}</td>
                      <td className="px-3 py-3 text-right font-bold text-green-700">{fmtBoxes(total)}</td>
                      <td className="px-3 py-3 text-right text-gray-700">ETB {fmtMoney(valueOf(total, sell))}</td>
                      <td className="px-3 py-3 text-right text-gray-500">ETB {fmtMoney(valueOf(total, cost))}</td>
                      <td className="px-3 py-3 text-center">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${status.cls}`}>
                          {status.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-gray-300 bg-gray-50 font-bold">
                  <td className="px-3 py-3 text-gray-700" colSpan={3}>Total</td>
                  <td className="px-3 py-3 text-right text-blue-700">{fmtBoxes(totals?.warehouseBoxes)}</td>
                  <td className="px-3 py-3 text-right text-purple-700">{fmtBoxes(totals?.spBoxes)}</td>
                  <td className="px-3 py-3 text-right text-green-700">{fmtBoxes(totals?.totalBoxes)}</td>
                  <td className="px-3 py-3 text-right text-emerald-700">ETB {fmtMoney(valuation.totalSelling)}</td>
                  <td className="px-3 py-3 text-right text-gray-600">ETB {fmtMoney(valuation.totalCost)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
            {summary.length === 0 && (
              <div className="text-center py-8 text-gray-400 text-sm">No stock recorded yet.</div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB: By Salesperson ─────────────────────────────────────── */}
      {tab === 'salesperson' && (
        <div className="space-y-3">
          {spGroups.length === 0 && (
            <div className="card text-center py-8 text-gray-400">
              <Users size={32} className="mx-auto mb-2 opacity-40" />
              <p className="text-sm">No salesperson stock issued yet.</p>
            </div>
          )}

          {spGroups.map(({ sp, items }) => {
            const open = expandedSp === sp?.id;
            const totalBoxes = items.reduce((s, i) => s + i.qtyBoxes, 0);
            const totalValue = items.reduce(
              (s, i) => s + valueOf(i.qtyBoxes, i.product?.skuConfig?.purchasePrice), 0);
            const hasAlert = items.some(i => i.isBelowMinimum);
            return (
              <div
                key={sp?.id}
                className={`card ${hasAlert ? 'border border-red-200' : 'border border-gray-200'}`}
              >
                <button
                  onClick={() => setExpandedSp(open ? null : sp?.id ?? null)}
                  className="w-full flex items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-2">
                    {open ? <ChevronDown size={16} className="text-gray-400" /> : <ChevronRight size={16} className="text-gray-400" />}
                    <div>
                      <div className="font-semibold text-gray-900 flex items-center gap-2">
                        {sp?.name ?? '—'}
                        {hasAlert && (
                          <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
                            <AlertTriangle size={10} /> Low stock
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-gray-500">{sp?.employeeCode}</div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-gray-900">{fmtBoxes(totalBoxes)} boxes</div>
                    <div className="text-xs text-emerald-600">ETB {fmtMoney(totalValue)}</div>
                  </div>
                </button>

                {open && (
                  <div className="mt-3 overflow-x-auto border-t border-gray-100 pt-3">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-200 bg-gray-50">
                          <th className="px-3 py-2 text-left font-semibold text-gray-700">Product</th>
                          <th className="px-3 py-2 text-right font-semibold text-gray-700">Boxes</th>
                          <th className="px-3 py-2 text-right font-semibold text-gray-700">Value (sell)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map(i => {
                          return (
                            <tr key={i.productId} className="border-b border-gray-100">
                              <td className="px-3 py-2 font-medium text-gray-800">
                                {i.product?.name ?? '—'}
                                <span className="text-gray-400 font-normal"> · {i.product?.sku}</span>
                              </td>
                              <td className="px-3 py-2 text-right font-bold text-purple-700">
                                {fmtBoxes(i.qtyBoxes)}
                              </td>
                              <td className="px-3 py-2 text-right text-gray-700">
                                ETB {fmtMoney(valueOf(i.qtyBoxes, i.product?.skuConfig?.purchasePrice))}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-gray-200 bg-gray-50 font-semibold">
                          <td className="px-3 py-2 text-gray-600" colSpan={1}>Salesperson total</td>
                          <td className="px-3 py-2 text-right text-purple-700">{fmtBoxes(totalBoxes)}</td>
                          <td className="px-3 py-2 text-right text-emerald-700">ETB {fmtMoney(totalValue)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
