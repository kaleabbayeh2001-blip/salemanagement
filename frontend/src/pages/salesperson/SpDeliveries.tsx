import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Truck, CheckCircle, XCircle, Phone,
  Navigation, Map, AlertTriangle, Filter,
  ChevronDown, ChevronUp, Loader2, ShieldAlert,
  Pencil, X, ArrowLeftRight,
} from 'lucide-react';
import api from '../../api/client';
import { Delivery, FailureReason, StockCheckResult, StockCheckItem, DeliveryPricingPreview, DeliveryPricingItem, DeliveryVanStockItem } from '../../types';
import { useAuthStore } from '../../store/authStore';

const FAILURE_REASONS: { value: FailureReason; label: string }[] = [
  { value: 'OUTLET_CLOSED', label: 'Outlet Closed' },
  { value: 'CUSTOMER_UNAVAILABLE', label: 'Customer Unavailable' },
  { value: 'CUSTOMER_CANCELLED', label: 'Customer Cancelled' },
  { value: 'INSUFFICIENT_CASH', label: 'Insufficient Cash' },
  { value: 'WRONG_LOCATION', label: 'Wrong Location' },
  { value: 'PRODUCT_UNAVAILABLE', label: 'Product Unavailable' },
  { value: 'PRICE_ISSUE', label: 'Price Issue' },
  { value: 'CUSTOMER_REFUSED', label: 'Customer Refused' },
  { value: 'ROUTE_PROBLEM', label: 'Route Problem' },
  { value: 'OTHER', label: 'Other' },
];

// ── Item state for confirm form ───────────────────────────────────────────────
interface ConfirmItemState {
  orderItemId: string;
  originalBoxes: number;
  deliverQty: number;          // single value the SP adjusts with +/−
  adjustmentReason: string;
  stockInfo?: StockCheckItem;
}

// derived helpers
function adjustedBoxes(s: ConfirmItemState) { return Math.max(0, s.originalBoxes - s.deliverQty); }
function additionalBoxes(s: ConfirmItemState) { return Math.max(0, s.deliverQty - s.originalBoxes); }

// ── GPS tracking helpers ──────────────────────────────────────────────────────
function useGpsTracking() {
  const watchIdRef = useRef<number | null>(null);
  const activeIdRef = useRef<string | null>(null);

  function start(deliveryId: string) {
    if (!navigator.geolocation || watchIdRef.current !== null) return;
    activeIdRef.current = deliveryId;
    watchIdRef.current = navigator.geolocation.watchPosition(
      pos => {
        api.post('/tracking/location', {
          lat: pos.coords.latitude, lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy, heading: pos.coords.heading,
          speed: pos.coords.speed, deliveryId: activeIdRef.current,
        }).catch(() => {});
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 15000 }
    );
  }

  function stop() {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null; activeIdRef.current = null;
    }
  }

  useEffect(() => () => stop(), []);
  return { start, stop };
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function SpDeliveries() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const gps = useGpsTracking();
  const { user } = useAuthStore();

  const isAdmin = user?.role === 'SYSTEM_ADMIN' || user?.role === 'GENERAL_MANAGER';

  // ── Filters — seeded from URL params so dashboard links pre-filter ────────
  const [filterDate, setFilterDate]               = useState(searchParams.get('date') || todayISO());
  const [filterStatus, setFilterStatus]           = useState(searchParams.get('status') || '');
  const [filterSalesperson, setFilterSalesperson] = useState(searchParams.get('salespersonId') || '');
  const [showFilters, setShowFilters]             = useState(
    !!(searchParams.get('date') || searchParams.get('status') || searchParams.get('salespersonId'))
  );

  const isToday = filterDate === todayISO();

  const [activeId, setActiveId] = useState<string | null>(null);
  const [mode, setMode] = useState<'confirm' | 'fail' | null>(null);

  // Confirm form state
  const [itemStates, setItemStates] = useState<ConfirmItemState[]>([]);
  const [confirmNotes, setConfirmNotes] = useState('');
  const [stockCheck, setStockCheck] = useState<StockCheckResult | null>(null);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockError, setStockError] = useState('');

  // Fail form state
  const [failReason, setFailReason] = useState<FailureReason>('OUTLET_CLOSED');
  const [failNotes, setFailNotes] = useState('');

  // Pricing-correction modal (GM / Admin only)
  const [pricingId, setPricingId] = useState<string | null>(null);

  // Salesperson list (admin/GM only)
  const { data: salespersons } = useQuery<{ id: string; name: string; employeeCode: string }[]>({
    queryKey: ['sp-list'],
    queryFn: async () => {
      const res = await api.get('/users?role=SALES_PERSON&isActive=true&limit=100');
      return res.data?.data ?? res.data;
    },
    enabled: isAdmin,
  });

  // Build query params
  const params = new URLSearchParams();
  if (filterDate)        params.set('date', filterDate);
  if (filterStatus)      params.set('status', filterStatus);
  if (filterSalesperson) params.set('salespersonId', filterSalesperson);

  const { data: deliveries, isLoading } = useQuery<Delivery[]>({
    queryKey: ['sp-deliveries-today', filterDate, filterStatus, filterSalesperson],
    queryFn: async () => (await api.get(`/deliveries/today?${params.toString()}`)).data,
  });

  // Pricing-correction preview for the selected delivery (admin/GM only)
  const { data: pricingPreview, isLoading: pricingLoading } = useQuery<DeliveryPricingPreview>({
    queryKey: ['delivery-pricing', pricingId],
    queryFn: async () => (await api.get(`/deliveries/${pricingId}/pricing`)).data,
    enabled: !!pricingId,
  });

  // Apply the pricing correction
  const pricingMutation = useMutation({
    mutationFn: async ({ id, tier, updateOutletType }: { id: string; tier: 'WHOLESALE' | 'RETAIL'; updateOutletType: boolean }) =>
      api.patch(`/deliveries/${id}/pricing`, { tier, updateOutletType }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sp-deliveries-today'] });
      qc.invalidateQueries({ queryKey: ['delivery-pricing', pricingId] });
      setPricingId(null);
    },
  });

  // Van stock for the selected delivery (for swap product selector)
  const { data: vanStock } = useQuery<DeliveryVanStockItem[]>({
    queryKey: ['delivery-van-stock', pricingId],
    queryFn: async () => (await api.get(`/deliveries/${pricingId}/van-stock`)).data,
    enabled: !!pricingId,
  });

  // Swap delivery item mutation
  const swapMutation = useMutation({
    mutationFn: async ({ deliveryItemId, newProductId, newQty }: { deliveryItemId: string; newProductId: string; newQty: number }) =>
      (await api.patch(`/deliveries/${pricingId}/swap-item`, { deliveryItemId, newProductId, newQty })).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sp-deliveries-today'] });
      qc.invalidateQueries({ queryKey: ['delivery-pricing', pricingId] });
      qc.invalidateQueries({ queryKey: ['delivery-van-stock', pricingId] });
    },
  });

  // When SP taps "Delivered" on a card: run stock check first, build item states
  async function handleOpenConfirm(delivery: Delivery) {
    gps.start(delivery.id);
    setMode('confirm');
    setActiveId(delivery.id);
    setStockError('');
    setStockCheck(null);
    setConfirmNotes('');
    setStockLoading(true);

    try {
      const res = await api.get<StockCheckResult>(`/deliveries/${delivery.id}/stock-check`);
      const check = res.data;
      setStockCheck(check);

      // Build per-item state seeded from stock check
      const states: ConfirmItemState[] = (delivery.order?.items || []).map(oi => {
        const info = check.items.find(ci => ci.orderItemId === oi.id);
        const isOos = info?.stockStatus === 'OUT_OF_STOCK';
        return {
          orderItemId: oi.id,
          originalBoxes: oi.qtyBoxes,
          // Auto-set OOS items to 0 so the SP doesn't have to manually reduce them
          deliverQty: isOos ? 0 : oi.qtyBoxes,
          // Pre-fill reason for OOS items so backend validation passes
          adjustmentReason: isOos ? 'Out of stock' : '',
          stockInfo: info,
        };
      });
      setItemStates(states);
    } catch (e: any) {
      setStockError(e.response?.data?.error || 'Failed to check stock. Try again.');
    } finally {
      setStockLoading(false);
    }
  }

  function handleCancel() {
    setActiveId(null); setMode(null);
    setItemStates([]); setConfirmNotes('');
    setStockCheck(null); setStockError('');
    setFailReason('OUTLET_CLOSED'); setFailNotes('');
  }

  function updateItem(orderItemId: string, patch: Partial<ConfirmItemState>) {
    setItemStates(prev => prev.map(s => s.orderItemId === orderItemId ? { ...s, ...patch } : s));
  }

  // Validate — only blocks if deliverQty < 0 (sanity); stock issues show warnings but don't block
  function validateItems(): string | null {
    for (const s of itemStates) {
      if (s.deliverQty < 0) return `Delivery quantity cannot be negative for ${s.stockInfo?.productName}`;
    }
    return null;
  }

  const confirmMutation = useMutation({
    mutationFn: async ({ id }: { id: string }) => {
      const err = validateItems();
      if (err) throw new Error(err);
      return api.put(`/deliveries/${id}/confirm`, {
        notes: confirmNotes,
        items: itemStates.map(s => ({
          orderItemId: s.orderItemId,
          adjustedBoxes: adjustedBoxes(s),
          additionalBoxes: additionalBoxes(s),
          adjustmentReason: s.adjustmentReason || undefined,
        })),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sp-deliveries-today'] });
      qc.invalidateQueries({ queryKey: ['kpi-sp'] });
      qc.invalidateQueries({ queryKey: ['sp-stock'] });
      handleCancel();
    },
    onError: () => {
      // error is shown via confirmSubmitError prop derived from confirmMutation.error
    },
  });

  const failMutation = useMutation({
    mutationFn: async ({ id }: { id: string }) =>
      api.put(`/deliveries/${id}/fail`, { failureReason: failReason, failureNotes: failNotes }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sp-deliveries-today'] });
      handleCancel();
    },
  });

  const pending = deliveries?.filter(d => ['PENDING', 'IN_TRANSIT'].includes(d.status)) || [];
  const completed = deliveries?.filter(d => !['PENDING', 'IN_TRANSIT'].includes(d.status)) || [];

  // Format the date label
  const dateLabelFull = new Date(filterDate + 'T00:00:00').toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  });

  // Active filter count (excluding date since it always has a value)
  const activeFilterCount = [filterStatus, filterSalesperson].filter(Boolean).length;

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-4xl mx-auto">

      {/* ── Page header ── */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1>{isToday ? "Today's Deliveries" : `Deliveries — ${dateLabelFull}`}</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {deliveries?.length || 0} total · {pending.length} pending
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          {/* Filter toggle */}
          <button
            onClick={() => setShowFilters(v => !v)}
            className={`btn btn-sm flex items-center gap-1.5 ${
              showFilters || activeFilterCount > 0
                ? 'btn-primary'
                : 'btn-secondary'
            }`}
          >
            <Filter size={13} />
            Filters
            {activeFilterCount > 0 && (
              <span className="ml-0.5 bg-white text-blue-600 rounded-full text-xs font-bold w-4 h-4 flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
          <button onClick={() => navigate('/sp/route-map', { state: { date: filterDate, salespersonId: filterSalesperson } })}
            className="btn btn-sm btn-secondary flex items-center gap-1.5">
            <Map size={14} /><span>Map</span>
          </button>
        </div>
      </div>

      {/* ── Filter bar ── */}
      {showFilters && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-3">
          <div className={`grid gap-3 ${isAdmin ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>

            {/* Date */}
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Date</label>
              <input
                type="date"
                value={filterDate}
                onChange={e => { setFilterDate(e.target.value || todayISO()); setActiveId(null); setMode(null); }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>

            {/* Status */}
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
              <select
                value={filterStatus}
                onChange={e => setFilterStatus(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
              >
                <option value="">All statuses</option>
                <option value="PENDING">Pending</option>
                <option value="IN_TRANSIT">In Transit</option>
                <option value="DELIVERED">Delivered</option>
                <option value="PARTIALLY_DELIVERED">Partially Delivered</option>
                <option value="FAILED">Failed</option>
              </select>
            </div>

            {/* Salesperson (admin / GM only) */}
            {isAdmin && (
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Salesperson</label>
                <select
                  value={filterSalesperson}
                  onChange={e => setFilterSalesperson(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                >
                  <option value="">All salespersons</option>
                  {salespersons?.map(sp => (
                    <option key={sp.id} value={sp.id}>{sp.name} ({sp.employeeCode})</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Reset */}
          {(filterStatus || filterSalesperson || !isToday) && (
            <button
              onClick={() => { setFilterDate(todayISO()); setFilterStatus(''); setFilterSalesperson(''); }}
              className="text-xs text-blue-600 hover:underline"
            >
              Reset filters
            </button>
          )}
        </div>
      )}

      {/* ── Overdue warning banner ── */}
      {!isToday && pending.length > 0 && (
        <div className="flex items-start gap-2 p-3 bg-orange-50 border border-orange-200 rounded-xl text-sm text-orange-700">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <span>
            <strong>{pending.length} overdue {pending.length === 1 ? 'delivery' : 'deliveries'}</strong> from {dateLabelFull} — you can still mark them as Delivered or Failed below.
          </span>
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      ) : deliveries?.length === 0 ? (
        <div className="text-center py-12 text-gray-400">
          <Truck size={36} className="mx-auto mb-2 opacity-40" />
          <p>{isToday ? 'No deliveries assigned for today' : `No deliveries found for ${dateLabelFull}`}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {pending.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-gray-700 mb-2">Pending ({pending.length})</h2>
              {pending.map(d => (
                <DeliveryCard
                  key={d.id}
                  delivery={d}
                  isActive={activeId === d.id}
                  mode={activeId === d.id ? mode : null}
                  readOnly={!isToday && d.status !== 'PENDING' && d.status !== 'IN_TRANSIT'}
                  isAdmin={isAdmin}
                  onEditPrice={() => setPricingId(d.id)}
                  // Confirm props
                  itemStates={itemStates}
                  stockCheck={stockCheck}
                  stockLoading={stockLoading}
                  stockError={stockError}
                  confirmNotes={confirmNotes}
                  confirmSubmitError={confirmMutation.isError ? ((confirmMutation.error as any)?.response?.data?.error || (confirmMutation.error as any)?.message || 'Insufficient Stock') : ''}
                  onConfirmNotesChange={setConfirmNotes}
                  onItemChange={updateItem}
                  onConfirm={() => handleOpenConfirm(d)}
                  onSubmitConfirm={() => confirmMutation.mutate({ id: d.id })}
                  // Fail props
                  failReason={failReason}
                  failNotes={failNotes}
                  onFail={() => { setActiveId(d.id); setMode('fail'); gps.start(d.id); }}
                  onFailReasonChange={setFailReason}
                  onFailNotesChange={setFailNotes}
                  onSubmitFail={() => failMutation.mutate({ id: d.id })}
                  // Shared
                  onCancel={handleCancel}
                  loading={confirmMutation.isPending || failMutation.isPending}
                />
              ))}
            </div>
          )}
          {completed.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-gray-700 mb-2">Completed ({completed.length})</h2>
              {completed.map(d => (
                <CompletedCard key={d.id} delivery={d} isAdmin={isAdmin} onEditPrice={() => setPricingId(d.id)} />
              ))}
            </div>
          )}
        </div>
      )}

      {pricingId && (
        <PricingEditModal
          deliveryId={pricingId}
          preview={pricingPreview}
          loading={pricingLoading}
          vanStock={vanStock}
          onClose={() => { setPricingId(null); swapMutation.reset(); }}
          onApply={(tier, updateOutletType) => pricingMutation.mutate({ id: pricingId, tier, updateOutletType })}
          applying={pricingMutation.isPending}
          error={pricingMutation.isError ? ((pricingMutation.error as any)?.response?.data?.error || 'Failed to update pricing') : ''}
          onSwapItem={(deliveryItemId, newProductId, newQty) => swapMutation.mutate({ deliveryItemId, newProductId, newQty })}
          swapping={swapMutation.isPending}
          swapError={swapMutation.isError ? ((swapMutation.error as any)?.response?.data?.error || 'Failed to swap product') : ''}
          swapSuccess={swapMutation.isSuccess}
          swapData={swapMutation.data}
        />
      )}
    </div>
  );
}

// ── Completed delivery card (read-only) ───────────────────────────────────────
function CompletedCard({ delivery, isAdmin, onEditPrice }: { delivery: Delivery; isAdmin?: boolean; onEditPrice?: () => void }) {
  const order = delivery.order;
  const [expanded, setExpanded] = useState(false);

  const borderColorMap: Record<string, string> = {
    DELIVERED: 'border-l-4 border-green-400',
    FAILED: 'border-l-4 border-red-400',
    PARTIALLY_DELIVERED: 'border-l-4 border-yellow-400',
  };
  const borderColor = borderColorMap[delivery.status] || 'border-l-4 border-gray-300';

  // ── Compute ACTUAL delivered figures from delivery.items ───────────────────
  // Previously this card showed order.totalBoxes / order.totalValue — the quantity
  // the ORDER BOOKER booked. For partial deliveries (reductions) or over-deliveries
  // (additional boxes) that's wrong: it must reflect what the salesperson handed over.
  //
  // /deliveries/today returns delivery.items[] with { orderItemId, deliveredBoxes, ... }
  // but does NOT nest the orderItem, so we map orderItemId → order item to resolve
  // the product name + unitPrice for the value calculation.
  const orderItemMap = Object.fromEntries((order?.items || []).map(oi => [oi.id, oi]));
  const hasDeliveryItems = !!delivery.items && delivery.items.length > 0;

  const orderedBoxes = order?.totalBoxes ?? 0;
  const orderedValue = order?.totalValue ?? 0;

  // Fall back to the order totals when no per-item delivery records exist
  // (e.g. auto-delivery where the salesperson booked + delivered same-day).
  const deliveredBoxes = hasDeliveryItems
    ? delivery.items!.reduce((sum, di) => sum + (di.deliveredBoxes ?? 0), 0)
    : orderedBoxes;
  const deliveredValue = hasDeliveryItems
    ? delivery.items!.reduce((sum, di) => {
        const oi = orderItemMap[di.orderItemId];
        return sum + (di.deliveredBoxes ?? 0) * (oi?.unitPrice ?? 0);
      }, 0)
    : orderedValue;

  const differs = hasDeliveryItems && (deliveredBoxes !== orderedBoxes || deliveredValue !== orderedValue);

  // Show the breakdown whenever we have delivered-item records — covers
  // PARTIALLY_DELIVERED (reductions) and DELIVERED over-deliveries (additionalBoxes),
  // both of which diverge from the original order.
  const showBreakdown = hasDeliveryItems && delivery.status !== 'FAILED';

  return (
    <div className={`card mb-3 ${borderColor}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="font-semibold text-gray-900 flex items-center gap-2 flex-wrap">
            {order?.outlet?.name}
            <TierBadge outletType={order?.outlet?.outletType} />
          </div>
          <div className="text-xs text-gray-500">{order?.orderNumber}</div>
        </div>
        <div className="text-right shrink-0">
          {differs ? (
            <>
              <div className="text-xs text-gray-400">
                Ordered: {orderedBoxes} · ETB {orderedValue.toFixed(0)}
              </div>
              <div className="text-sm font-bold text-gray-700">
                Delivered: {deliveredBoxes} · ETB {deliveredValue.toFixed(0)}
              </div>
            </>
          ) : (
            <div className="text-sm font-bold text-gray-700">{deliveredBoxes} boxes</div>
          )}
        </div>
      </div>

      {isAdmin && onEditPrice && (
        <div className="mt-2">
          <button className="btn btn-sm btn-secondary" onClick={onEditPrice}>
            <Pencil size={13} /> Edit Price
          </button>
        </div>
      )}

      {delivery.status === 'DELIVERED' && (
        <div className="mt-2 p-2 bg-green-50 rounded text-xs text-green-700">
          ✓ Delivered successfully
        </div>
      )}
      {delivery.status === 'PARTIALLY_DELIVERED' && (
        <div className="mt-2 p-2 bg-yellow-50 rounded text-xs text-yellow-700">
          ⚡ Partially delivered
        </div>
      )}
      {showBreakdown && (
        <div>
          <button
            className="mt-1 text-xs text-blue-600 flex items-center gap-1"
            onClick={() => setExpanded(e => !e)}
          >
            {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            View breakdown
          </button>
          {expanded && delivery.items?.map(item => {
            const oi = orderItemMap[item.orderItemId];
            const name = oi?.product?.flavor || oi?.product?.name || 'Product';
            return (
              <div key={item.id} className="mt-1 text-xs text-gray-600 flex justify-between">
                <span>{name}</span>
                <span>
                  Ordered: {item.originalBoxes} →
                  {item.adjustedBoxes > 0 && <span className="text-red-600"> −{item.adjustedBoxes}</span>}
                  {item.additionalBoxes > 0 && <span className="text-green-600"> +{item.additionalBoxes}</span>}
                  {' '}= <strong>{item.deliveredBoxes}</strong>
                  {item.adjustmentReason && <span className="text-gray-400 ml-1">({item.adjustmentReason})</span>}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {delivery.status === 'FAILED' && (
        <div className="mt-2 p-2 bg-red-50 rounded text-xs text-red-700">
          ✗ Failed: {delivery.failureReason?.replace(/_/g, ' ')}
          {delivery.failureNotes && ` — ${delivery.failureNotes}`}
        </div>
      )}
    </div>
  );
}

// ── Active delivery card with confirm/fail UI ─────────────────────────────────
function DeliveryCard({
  delivery, isActive, mode,
  readOnly,
  isAdmin, onEditPrice,
  itemStates, stockCheck, stockLoading, stockError, confirmNotes, confirmSubmitError,
  onConfirmNotesChange, onItemChange,
  onConfirm, onSubmitConfirm,
  failReason, failNotes, onFail, onFailReasonChange, onFailNotesChange, onSubmitFail,
  onCancel, loading,
}: {
  delivery: Delivery; isActive: boolean; mode: 'confirm' | 'fail' | null;
  readOnly: boolean;
  isAdmin?: boolean; onEditPrice?: () => void;
  itemStates: ConfirmItemState[]; stockCheck: StockCheckResult | null;
  stockLoading: boolean; stockError: string; confirmNotes: string; confirmSubmitError: string;
  onConfirmNotesChange: (v: string) => void;
  onItemChange: (orderItemId: string, patch: Partial<ConfirmItemState>) => void;
  onConfirm: () => void; onSubmitConfirm: () => void;
  failReason: FailureReason; failNotes: string;
  onFail: () => void; onFailReasonChange: (v: FailureReason) => void;
  onFailNotesChange: (v: string) => void; onSubmitFail: () => void;
  onCancel: () => void; loading: boolean;
}) {
  const order = delivery.order;

  const borderColor = isActive && mode === 'confirm'
    ? 'border-l-4 border-blue-400'
    : isActive && mode === 'fail'
    ? 'border-l-4 border-red-400'
    : 'border-l-4 border-blue-300';

  // Can submit as long as stock check loaded, no fatal error, all qtys ≥ 0,
  // and every item that was reduced has an adjustment reason filled in.
  // Out-of-stock items are auto-set to 0 (handled in handleOpenConfirm) and
  // don't need a reason since they'll be treated as adjusted-away by the backend.
  const canSubmit = !stockLoading &&
    stockCheck !== null &&
    itemStates.every(s => s.deliverQty >= 0) &&
    itemStates.every(s => {
      const isOos = s.stockInfo?.stockStatus === 'OUT_OF_STOCK';
      // OOS items are locked at 0 — backend handles them as full adjustment, no reason needed in UI
      if (isOos) return true;
      // Reduced items need a reason
      return s.deliverQty >= s.originalBoxes || s.adjustmentReason.trim() !== '';
    });

  const hasAnyStockIssue = stockCheck && !stockCheck.canProceed;

  return (
    <div className={`card mb-3 ${borderColor}`}>
      {/* Card header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="font-semibold text-gray-900 flex items-center gap-2 flex-wrap">
            {order?.outlet?.name}
            <TierBadge outletType={order?.outlet?.outletType} />
          </div>
          <div className="text-xs text-gray-500 mt-0.5">
            {order?.outlet?.address} · {order?.orderNumber}
          </div>
          <div className="flex gap-2 mt-2 flex-wrap">
            {order?.items?.map((item: any) => (
              <span key={item.id} className="text-xs bg-gray-100 rounded px-2 py-0.5">
                {item.product?.flavor || item.product?.name}: {item.qtyBoxes} boxes
              </span>
            ))}
          </div>
          <div className="text-xs text-gray-400 mt-1">OB: {order?.orderBooker?.name}</div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-bold text-gray-900">{order?.totalBoxes} boxes</div>
          <div className="text-xs text-gray-400">ETB {order?.totalValue?.toFixed(0)}</div>
        </div>
      </div>

      {/* Contact / Navigate buttons */}
      {(order?.outlet?.phone || (order?.outlet?.gpsLat && order?.outlet?.gpsLng)) && (
        <div className="mt-2 flex gap-2 flex-wrap">
          {order?.outlet?.phone && (
            <a href={`tel:${order.outlet.phone}`} className="btn btn-sm btn-secondary w-fit">
              <Phone size={13} /> {order.outlet.phone}
            </a>
          )}
          {order?.outlet?.gpsLat && order?.outlet?.gpsLng && (
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${order.outlet.gpsLat},${order.outlet.gpsLng}`}
              target="_blank" rel="noopener noreferrer"
              className="btn btn-sm btn-secondary w-fit"
            >
              <Navigation size={13} /> Navigate
            </a>
          )}
        </div>
      )}

      {/* ── Action buttons (idle, today only) ── */}
      {!isActive && !readOnly && (
        <div className="flex gap-2 mt-3">
          <button className="btn btn-sm btn-success flex-1" onClick={onConfirm}>
            <CheckCircle size={13} /> Delivered
          </button>
          <button className="btn btn-sm btn-danger flex-1" onClick={onFail}>
            <XCircle size={13} /> Failed
          </button>
        </div>
      )}

      {/* ── Edit price (GM / Admin) — available even on past-date pending ── */}
      {isAdmin && !isActive && onEditPrice && (
        <div className="flex gap-2 mt-2">
          <button className="btn btn-sm btn-secondary flex-1" onClick={onEditPrice}>
            <Pencil size={13} /> Edit Price
          </button>
        </div>
      )}

      {/* ── Confirm flow ── */}
      {isActive && mode === 'confirm' && (
        <div className="mt-3 space-y-3">
          {/* Loading stock check */}
          {stockLoading && (
            <div className="flex items-center gap-2 text-sm text-gray-500 py-2">
              <Loader2 size={16} className="animate-spin" />
              Checking available stock…
            </div>
          )}

          {/* Stock check error (fatal network/auth error only — not stock issues) */}
          {!stockLoading && stockError && !stockCheck && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm flex items-start gap-2">
              <ShieldAlert size={16} className="shrink-0 mt-0.5" />
              <div className="space-y-1">
                {stockError.split('\n').filter(Boolean).map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            </div>
          )}

          {/* Per-item adjustment UI — shown as soon as stock check loads */}
          {!stockLoading && stockCheck && (
            <div className="space-y-3">
              {/* Overall stock warning banner */}
              {hasAnyStockIssue && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-amber-800 text-xs flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Stock issue detected</div>
                    <div>
                      {stockCheck.summary.outOfStockItems > 0 && (
                        <span>{stockCheck.summary.outOfStockItems} item(s) out of stock. </span>
                      )}
                      {stockCheck.summary.insufficientItems > 0 && (
                        <span>{stockCheck.summary.insufficientItems} item(s) have insufficient stock. </span>
                      )}
                      Set quantity to 0 for unavailable items or request replenishment.
                    </div>
                  </div>
                </div>
              )}

              {/* Per-item rows */}
              {itemStates.map(s => {
                const stock = s.stockInfo;
                const isOos = stock?.stockStatus === 'OUT_OF_STOCK';
                const isLow = stock?.stockStatus === 'INSUFFICIENT';

                return (
                  <div key={s.orderItemId}
                    className={`p-3 border rounded-lg ${
                      isOos ? 'border-red-200 bg-red-50'
                        : isLow ? 'border-amber-200 bg-amber-50'
                        : 'border-gray-200 bg-white'
                    }`}
                  >
                    {/* Product name + SKU + stock badge */}
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-gray-900 truncate">
                          {stock?.productName}
                          {stock?.flavor && <span className="text-gray-400 ml-1 font-normal">({stock.flavor})</span>}
                        </div>
                        <div className="text-xs text-gray-400 mt-0.5">{stock?.productSku}</div>
                      </div>
                      <StockBadge status={stock?.stockStatus ?? 'AVAILABLE'} />
                    </div>

                    {/* Out-of-stock items: show message, stepper locked at 0 */}
                    {isOos ? (
                      <div className="text-xs text-red-600 font-medium py-1">
                        No stock available — quantity set to 0
                      </div>
                    ) : (
                      <>
                        {/* Stepper row */}
                        <div className="flex items-center gap-3">
                          {/* − button */}
                          <button
                            onClick={() => onItemChange(s.orderItemId, { deliverQty: Math.max(0, s.deliverQty - 1) })}
                            className="w-10 h-10 rounded-lg border-2 border-gray-300 flex items-center justify-center text-xl font-bold text-gray-600 active:bg-gray-200 select-none bg-white">
                            −
                          </button>

                          {/* Count display */}
                          <div className="flex-1 text-center">
                            <div className={`text-2xl font-bold ${
                              s.deliverQty < s.originalBoxes ? 'text-orange-600'
                                : s.deliverQty > s.originalBoxes ? 'text-green-600'
                                : 'text-gray-900'
                            }`}>{s.deliverQty}</div>
                            <div className="text-xs text-gray-400 mt-0.5">
                              boxes · ordered {s.originalBoxes}
                            </div>
                          </div>

                          {/* + button */}
                          <button
                            onClick={() => onItemChange(s.orderItemId, { deliverQty: s.deliverQty + 1 })}
                            className="w-10 h-10 rounded-lg border-2 border-blue-300 flex items-center justify-center text-xl font-bold text-blue-600 active:bg-blue-100 select-none bg-white">
                            +
                          </button>
                        </div>

                        {/* Adjustment reason — required when SP reduces below ordered qty */}
                        {s.deliverQty < s.originalBoxes && (
                          <div className="mt-2">
                            <input
                              type="text"
                              className="input text-sm"
                              placeholder="Reason for reducing quantity (required)…"
                              value={s.adjustmentReason}
                              onChange={e => onItemChange(s.orderItemId, { adjustmentReason: e.target.value })}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Confirm error from mutation */}
          {confirmSubmitError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm space-y-1">
              {confirmSubmitError.split('\n').filter(Boolean).map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
          )}

          {/* Notes + submit */}
          {!stockLoading && stockCheck && (
            <>
              <textarea
                className="input resize-none text-sm"
                rows={2}
                placeholder="Delivery notes (optional)…"
                value={confirmNotes}
                onChange={e => onConfirmNotesChange(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  className="btn btn-sm btn-success flex-1"
                  onClick={onSubmitConfirm}
                  disabled={loading || !canSubmit}
                  title={!canSubmit ? 'Fix stock issues before confirming' : ''}
                >
                  {loading ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle size={13} />}
                  {loading ? 'Saving…' : 'Confirm Delivery'}
                </button>
                <button className="btn btn-sm btn-secondary" onClick={onCancel}>Cancel</button>
              </div>
              {!canSubmit && !stockLoading && stockCheck && (
                <p className="text-xs text-red-600 text-center">
                  {itemStates.some(s => s.deliverQty < s.originalBoxes && !s.adjustmentReason.trim())
                    ? 'Enter an adjustment reason for all reduced items'
                    : 'Delivery quantity cannot be negative'}
                </p>
              )}
            </>
          )}

          {!stockLoading && stockError && !stockCheck && (
            <div className="flex gap-2">
              <button className="btn btn-sm btn-secondary flex-1" onClick={onCancel}>Cancel</button>
            </div>
          )}
        </div>
      )}

      {/* ── Fail flow ── */}
      {isActive && mode === 'fail' && (
        <div className="mt-3 space-y-2">
          <select
            className="input"
            value={failReason}
            onChange={e => onFailReasonChange(e.target.value as FailureReason)}
          >
            {FAILURE_REASONS.map(r => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </select>
          <textarea
            className="input resize-none text-sm" rows={2}
            placeholder="Additional notes…"
            value={failNotes}
            onChange={e => onFailNotesChange(e.target.value)}
          />
          <div className="flex gap-2">
            <button className="btn btn-sm btn-danger flex-1" onClick={onSubmitFail} disabled={loading}>
              {loading ? 'Saving…' : '✗ Record Failure'}
            </button>
            <button className="btn btn-sm btn-secondary" onClick={onCancel}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Stock status badge ────────────────────────────────────────────────────────
function StockBadge({ status }: { status: string }) {
  if (status === 'AVAILABLE') {
    return (
      <span className="text-xs font-semibold text-green-700 bg-green-100 px-2 py-0.5 rounded-full">
        ✓ In Stock
      </span>
    );
  }
  if (status === 'INSUFFICIENT') {
    return (
      <span className="text-xs font-semibold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full flex items-center gap-1">
        <AlertTriangle size={11} /> Low
      </span>
    );
  }
  return (
    <span className="text-xs font-semibold text-red-700 bg-red-100 px-2 py-0.5 rounded-full flex items-center gap-1">
      <XCircle size={11} /> Out of Stock
    </span>
  );
}

// ── Tier badge ────────────────────────────────────────────────────────────────
function TierBadge({ outletType }: { outletType?: string }) {
  const isWholesale = outletType === 'WHOLESALE';
  return isWholesale ? (
    <span className="text-xs font-semibold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full">Wholesale</span>
  ) : (
    <span className="text-xs font-semibold text-gray-600 bg-gray-100 px-2 py-0.5 rounded-full">Retail</span>
  );
}

// ── Pricing correction modal (GM / Admin) ─────────────────────────────────────
function PricingEditModal({
  deliveryId, preview, loading, vanStock, onClose, onApply, applying, error,
  onSwapItem, swapping, swapError, swapSuccess, swapData,
}: {
  deliveryId: string;
  preview?: DeliveryPricingPreview;
  loading: boolean;
  vanStock?: DeliveryVanStockItem[];
  onClose: () => void;
  onApply: (tier: 'WHOLESALE' | 'RETAIL', updateOutletType: boolean) => void;
  applying: boolean;
  error: string;
  onSwapItem: (deliveryItemId: string, newProductId: string, newQty: number) => void;
  swapping: boolean;
  swapError: string;
  swapSuccess: boolean;
  swapData?: { cashWarning?: string | null } | null;
}) {
  // Default to the tier OPPOSITE the current one — the manager is opening this
  // to switch away from the wrong tier.
  const [tier, setTier] = useState<'WHOLESALE' | 'RETAIL'>('WHOLESALE');
  const [updateOutletType, setUpdateOutletType] = useState(true);
  const [inited, setInited] = useState(false);

  // ── Swap item state ──────────────────────────────────────────────────────────
  // activeTab: 'price' = pricing correction, 'swap' = wrong product swap
  const [activeTab, setActiveTab] = useState<'price' | 'swap'>('price');
  // Per delivery-item swap state: deliveryItemId → { newProductId, newQty }
  const [swapState, setSwapState] = useState<Record<string, { newProductId: string; newQty: number }>>({});
  const [swapItemId, setSwapItemId] = useState<string | null>(null); // which item is being edited

  useEffect(() => {
    if (preview && !inited) {
      setTier(preview.currentTier === 'WHOLESALE' ? 'RETAIL' : 'WHOLESALE');
      setUpdateOutletType(preview.currentTier !== 'WHOLESALE');
      setInited(true);
    }
  }, [preview, inited]);

  // Reset defaults when a different delivery is opened.
  useEffect(() => { setInited(false); setSwapState({}); setSwapItemId(null); setActiveTab('price'); }, [deliveryId]);

  const isDelivered = preview?.deliveryStatus === 'DELIVERED' || preview?.deliveryStatus === 'PARTIALLY_DELIVERED';
  const cashBlocked = isDelivered && !preview?.cashInfo.applicable;

  const newPriceFor = (it: DeliveryPricingItem) => (tier === 'WHOLESALE' ? it.wholesalePrice : it.retailPrice);
  const missingPrice = !!preview && preview.items.some(it => newPriceFor(it) == null);
  const newTotal = (tier === 'WHOLESALE' ? preview?.wholesaleTotal : preview?.retailTotal) ?? null;
  const diff = preview && newTotal != null ? newTotal - preview.currentTotal : 0;

  const canApply = !!preview && !loading && !applying && !missingPrice && !cashBlocked;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between p-4 border-b">
          <div>
            <div className="font-semibold text-gray-900 flex items-center gap-2">
              {preview?.outletName || 'Loading…'}
              {preview && <TierBadge outletType={preview.outletType} />}
            </div>
            <div className="text-xs text-gray-500">{preview?.orderNumber}</div>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>

        {loading || !preview ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
          </div>
        ) : (
          <div className="p-4 space-y-4">

            {/* ── Tab selector ── */}
            <div className="flex border border-gray-200 rounded-lg overflow-hidden">
              <button
                onClick={() => setActiveTab('price')}
                className={`flex-1 py-2 text-sm font-medium flex items-center justify-center gap-1.5 ${
                  activeTab === 'price' ? 'bg-blue-50 text-blue-700 border-b-2 border-blue-500' : 'text-gray-500 hover:bg-gray-50'
                }`}
              >
                <Pencil size={13} /> Fix Price
              </button>
              <button
                onClick={() => setActiveTab('swap')}
                className={`flex-1 py-2 text-sm font-medium flex items-center justify-center gap-1.5 ${
                  activeTab === 'swap' ? 'bg-orange-50 text-orange-700 border-b-2 border-orange-500' : 'text-gray-500 hover:bg-gray-50'
                }`}
              >
                <ArrowLeftRight size={13} /> Swap Product
              </button>
            </div>

            {/* ── Cash deposited/reconciled block — disables both tabs ── */}
            {isDelivered && cashBlocked && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm flex items-start gap-2">
                <ShieldAlert size={16} className="shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Editing not allowed</div>
                  <div>{preview.cashInfo.blockReason}</div>
                </div>
              </div>
            )}

            {/* ── Price correction tab ── */}
            {activeTab === 'price' && !cashBlocked && (
              <div className="space-y-4">
                <div className="text-sm text-gray-600">
                  Currently priced at <strong>{preview.currentTier.toLowerCase()}</strong> (from this outlet's type).
                </div>

                {/* Tier selector */}
                <div className="flex gap-2">
                  {(['WHOLESALE', 'RETAIL'] as const).map(t => (
                    <button
                      key={t}
                      onClick={() => setTier(t)}
                      className={`flex-1 px-3 py-2 rounded-lg border-2 text-sm font-medium ${
                        tier === t ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600'
                      }`}
                    >
                      {t === 'WHOLESALE' ? 'Wholesale' : 'Retail'}
                    </button>
                  ))}
                </div>

                {/* Items table */}
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-xs text-gray-500">
                      <tr>
                        <th className="text-left p-2 font-medium">Product</th>
                        <th className="text-right p-2 font-medium">Qty</th>
                        <th className="text-right p-2 font-medium">Now</th>
                        <th className="text-right p-2 font-medium">New</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.items.map(it => {
                        const np = newPriceFor(it);
                        return (
                          <tr key={it.orderItemId} className="border-t">
                            <td className="p-2">{it.productName}</td>
                            <td className="text-right p-2 text-gray-500">{it.qtyBoxes}</td>
                            <td className="text-right p-2 text-gray-500">{it.currentUnitPrice.toFixed(2)}</td>
                            <td className="text-right p-2 font-medium text-gray-900">
                              {np == null ? <span className="text-red-600 text-xs">not set</span> : np.toFixed(2)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-gray-50 border-t-2">
                      <tr>
                        <td className="p-2 font-semibold" colSpan={3}>Order total</td>
                        <td className="text-right p-2">
                          <span className="text-xs text-gray-400 line-through mr-1">{preview.currentTotal.toFixed(0)}</span>
                          <span className="font-bold text-gray-900">{(newTotal ?? 0).toFixed(0)}</span>
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {diff !== 0 && (
                  <div className={`text-sm font-medium ${diff < 0 ? 'text-green-700' : 'text-amber-700'}`}>
                    {diff < 0 ? `Saves ETB ${Math.abs(diff).toFixed(0)}` : `Adds ETB ${diff.toFixed(0)}`} vs current total.
                  </div>
                )}

                {missingPrice && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs">
                    One or more products have no {tier.toLowerCase()} price configured. Set prices in Admin → Products first.
                  </div>
                )}

                {isDelivered && !cashBlocked && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-xs">
                      This order was already delivered. The salesperson's cash record for that day will be adjusted to match the new prices.
                    </div>
                )}

                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={updateOutletType}
                    onChange={e => setUpdateOutletType(e.target.checked)}
                  />
                  Also set this outlet's type to <strong>{tier === 'WHOLESALE' ? 'Wholesale' : 'Retail'}</strong> for future orders
                </label>

                {error && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    className="btn btn-sm btn-primary flex-1"
                    disabled={!canApply}
                    onClick={() => onApply(tier, updateOutletType)}
                  >
                    {applying ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle size={13} />}
                    {applying ? 'Saving…' : 'Apply Price Change'}
                  </button>
                  <button className="btn btn-sm btn-secondary" onClick={onClose}>Cancel</button>
                </div>
              </div>
            )}

            {/* ── Swap product tab ── */}
            {activeTab === 'swap' && !cashBlocked && (
              <div className="space-y-4">
                <div className="text-sm text-gray-600">
                  Select the correct product and quantity for each item the salesperson delivered wrong.
                </div>

                {!vanStock ? (
                  <div className="flex justify-center py-6">
                    <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary-600" />
                  </div>
                ) : vanStock.length === 0 ? (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-sm">
                    No stock found on this salesperson's van.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {preview.items.map(item => {
                      const state = swapState[item.orderItemId] ?? { newProductId: item.productId, newQty: item.qtyBoxes };
                      const isEditing = swapItemId === item.orderItemId;
                      const isChanged = state.newProductId !== item.productId || state.newQty !== item.qtyBoxes;
                      const selectedVanItem = vanStock.find(v => v.productId === state.newProductId);

                      return (
                        <div key={item.orderItemId} className="border rounded-lg overflow-hidden">
                          <div className="p-3 bg-gray-50 flex items-center justify-between gap-2">
                            <div>
                              <div className="text-sm font-semibold text-gray-800">{item.productName}</div>
                              <div className="text-xs text-gray-500">
                                {item.qtyBoxes} boxes · ETB {item.currentUnitPrice.toFixed(2)}/box
                              </div>
                            </div>
                            <button
                              className="btn btn-sm btn-secondary"
                              onClick={() => setSwapItemId(isEditing ? null : item.orderItemId)}
                            >
                              {isEditing ? 'Done' : 'Change'}
                            </button>
                          </div>

                          {isEditing && (
                            <div className="p-3 space-y-3 border-t">
                              <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">Replace with</label>
                                <select
                                  className="input text-sm"
                                  value={state.newProductId}
                                  onChange={e => setSwapState(prev => ({
                                    ...prev,
                                    [item.orderItemId]: { ...state, newProductId: e.target.value },
                                  }))}
                                >
                                  {vanStock.map(v => (
                                    <option key={v.productId} value={v.productId}>
                                      {v.product?.flavor || v.product?.name || v.productId} — {v.availableBoxes} boxes available
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">Quantity (boxes)</label>
                                <div className="flex items-center gap-2">
                                  <button
                                    className="w-9 h-9 rounded-lg border-2 border-gray-300 flex items-center justify-center text-lg font-bold text-gray-600 bg-white"
                                    onClick={() => setSwapState(prev => ({
                                      ...prev,
                                      [item.orderItemId]: { ...state, newQty: Math.max(0, state.newQty - 1) },
                                    }))}
                                  >−</button>
                                  <input
                                    type="number"
                                    min={0}
                                    className="input text-center text-sm w-20"
                                    value={state.newQty}
                                    onChange={e => setSwapState(prev => ({
                                      ...prev,
                                      [item.orderItemId]: { ...state, newQty: Math.max(0, parseInt(e.target.value) || 0) },
                                    }))}
                                  />
                                  <button
                                    className="w-9 h-9 rounded-lg border-2 border-blue-300 flex items-center justify-center text-lg font-bold text-blue-600 bg-white"
                                    onClick={() => setSwapState(prev => ({
                                      ...prev,
                                      [item.orderItemId]: { ...state, newQty: state.newQty + 1 },
                                    }))}
                                  >+</button>
                                  {selectedVanItem && (
                                    <span className="text-xs text-gray-400 ml-1">
                                      max {selectedVanItem.availableBoxes + (state.newProductId === item.productId ? item.qtyBoxes : 0)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}

                          {isChanged && !isEditing && (
                            <div className="px-3 pb-3">
                              <div className="text-xs text-orange-700 bg-orange-50 border border-orange-200 rounded p-2 flex items-center justify-between">
                                <span>
                                  → {vanStock.find(v => v.productId === state.newProductId)?.product?.flavor
                                    || vanStock.find(v => v.productId === state.newProductId)?.product?.name
                                    || state.newProductId
                                  } × {state.newQty} boxes
                                </span>
                                <button
                                  className="text-orange-600 underline text-xs ml-2"
                                  onClick={() => setSwapState(prev => {
                                    const next = { ...prev };
                                    delete next[item.orderItemId];
                                    return next;
                                  })}
                                >Undo</button>
                              </div>
                            </div>
                          )}

                          {isChanged && (
                            <div className="px-3 pb-3">
                              <button
                                className="btn btn-sm w-full"
                                style={{ background: '#ea580c', color: '#fff' }}
                                disabled={swapping}
                                onClick={() => {
                                  onSwapItem(item.orderItemId, state.newProductId, state.newQty);
                                  setSwapItemId(null);
                                }}
                              >
                                {swapping ? <Loader2 size={13} className="animate-spin" /> : <ArrowLeftRight size={13} />}
                                {swapping ? 'Swapping…' : 'Apply Swap'}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {swapError && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{swapError}</div>
                )}
                {swapSuccess && (
                  <div className="space-y-2">
                    <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm flex items-center gap-2">
                      <CheckCircle size={14} /> Product swapped. Van stock and customer charge updated.
                    </div>
                    {swapData?.cashWarning && (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-sm flex items-start gap-2">
                        <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                        <div><strong>Cash not adjusted:</strong> {swapData.cashWarning}</div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button className="btn btn-sm btn-secondary flex-1" onClick={onClose}>Close</button>
                </div>
              </div>
            )}

          </div>
        )}
      </div>
    </div>
  );
}
