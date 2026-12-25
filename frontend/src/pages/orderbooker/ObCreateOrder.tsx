import { useState, useRef, useCallback } from 'react';
import { useGpsCapture } from '../../hooks/useGpsCapture';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Phone, Plus, Trash2, ShoppingCart, CheckCircle,
  MapPin, Crosshair, X, AlertCircle,
  Store, ClipboardList, PackageSearch, Loader2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import api from '../../api/client';
import { Outlet, Product, Route } from '../../types';
import { useAuthStore } from '../../store/authStore';
import LandmarkPicker from '../../components/shared/LandmarkPicker';

// ─────────────────────────────────────────────────────────────────────────────
// Leaflet icon fix (bundlers break the default icon path)
// ─────────────────────────────────────────────────────────────────────────────
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// ─────────────────────────────────────────────────────────────────────────────
// DraggablePin — a Leaflet marker the user can drag to fine-tune location.
// Also allows tapping the map to reposition the pin.
// ─────────────────────────────────────────────────────────────────────────────
function DraggablePin({
  position,
  onChange,
}: {
  position: [number, number];
  onChange: (lat: number, lng: number) => void;
}) {
  // Tap-on-map repositions the pin
  useMapEvents({
    click(e) { onChange(e.latlng.lat, e.latlng.lng); },
  });

  return (
    <Marker
      position={position}
      draggable
      eventHandlers={{
        dragend(e) {
          const latlng = (e.target as L.Marker).getLatLng();
          onChange(latlng.lat, latlng.lng);
        },
      }}
    />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────
const OUTLET_TYPES = [
  'SUPERMARKET', 'MINIMARKET', 'WHOLESALE', 'RETAIL',
];

/** Returns the correct tier price for a product based on the outlet's type.
 *  WHOLESALE outlets use the wholesale tier; everything else uses retail. */
function getTierPrice(product: Product, outletType?: string | null): number {
  const tier = outletType === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
  return product.skuConfig?.priceTiers?.find(t => t.tier === tier)?.price ?? 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
interface OrderLine {
  productId: string;
  product: Product;
  qtyBoxes: number;
}

interface ShelfItem {
  productId: string;
  product?: Product;
  shelfCount: number;
  expiryDate?: string; // "YYYY-MM" — month/year only
}

const NOT_ORDERED_REASONS = [
  'Owner not present',
  'Already has enough stock',
  'Price too high',
  'No budget',
  'Other',
];

// Which panel is active after outlet is resolved
type ActivePanel = 'none' | 'shelf' | 'order';

const BLANK_FORM = {
  name: '', ownerName: '', phone: '', address: '', landmark: '',
  routeId: '', outletType: 'RETAIL', gpsLat: '', gpsLng: '',
};

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────
export default function ObCreateOrder() {
  const navigate   = useNavigate();
  const qc         = useQueryClient();
  const { user }   = useAuthStore();

  // ── Search phase ──────────────────────────────────────────────────────
  const [phone, setPhone]               = useState('');
  const [searched, setSearched]         = useState(false);          // did user initiate search
  const [outlet, setOutlet]             = useState<Outlet | null>(null);
  const [showRegForm, setShowRegForm]   = useState(false);
  const [expandedRouteId, setExpandedRouteId] = useState<string | null>(null);

  // ── Registration form ─────────────────────────────────────────────────
  const [form, setForm]         = useState({ ...BLANK_FORM });
  const [gpsCapturing, setGpsCapturing] = useState(false); // kept for TS — overridden below
  const [ownerNameEdited, setOwnerNameEdited] = useState(false);

  // ── Proximity warning — set when backend returns a nearby-outlet warning ──
  const [proximityWarning, setProximityWarning] = useState<{
    message: string; outletName: string; outletCode: string; distanceMetres: number;
    pendingPayload: any;
  } | null>(null);

  // GPS capture via accuracy-guarded hook
  const { state: gpsState, capture: captureGps, useCurrent: useCurrentGps } = useGpsCapture(
    useCallback((lat, lng) => {
      setForm(f => ({ ...f, gpsLat: lat.toFixed(7), gpsLng: lng.toFixed(7) }));
    }, []),
  );
  // Shadow the old state vars so no other code needs touching
  const gpsCapturingResolved = gpsState.capturing;
  const gpsError             = gpsState.error;
  void setGpsCapturing; // suppress unused warning

  // ── Active panel: shelf or order ──────────────────────────────────────
  const [panel, setPanel] = useState<ActivePanel>('none');

  // ── Shelf state ───────────────────────────────────────────────────────
  const [shelfItems, setShelfItems]     = useState<ShelfItem[]>([]);
  const [shelfSaved, setShelfSaved]     = useState(false);
  const [notOrderedReason, setNotOrderedReason] = useState('');
  const [notOrderedOther, setNotOrderedOther]   = useState('');

  // ── Order state ───────────────────────────────────────────────────────
  const [lines, setLines]   = useState<OrderLine[]>([]);
  const [notes, setNotes]   = useState('');
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);

  // ── Feedback ──────────────────────────────────────────────────────────
  const [success, setSuccess] = useState('');
  const [error, setError]     = useState('');

  // ── Idempotency key — one UUID per order attempt, reset on new outlet ──
  // Using useRef so changing it doesn't trigger a re-render
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  // ─────────────────────────────────────────────────────────────────────
  // Queries
  // ─────────────────────────────────────────────────────────────────────
  // Search outlets by phone — fires live after 4 digits so suggestions appear
  const { data: searchResults, isFetching: searching } = useQuery<{ data: Outlet[] }>({
    queryKey: ['outlets-phone', phone],
    queryFn: async () => (await api.get(`/outlets?search=${encodeURIComponent(phone)}&limit=5`)).data,
    enabled: phone.length >= 4,   // live suggestions — no need to press Search first
  });

  const { data: products } = useQuery<Product[]>({
    queryKey: ['products-active'],
    queryFn: async () => (await api.get('/products?isActive=true')).data,
  });

  const { data: routes, isError: routesError } = useQuery<Route[]>({
    queryKey: ['my-routes'],
    queryFn: async () => (await api.get('/routes/my')).data,
  });

  // Fetch outlets for the expanded route (when a route chip is tapped)
  const { data: routeOutlets, isLoading: routeOutletsLoading, isError: routeOutletsError } = useQuery<{ data: Outlet[] }>({
    queryKey: ['route-outlets', expandedRouteId],
    queryFn: async () => (await api.get(`/outlets?routeId=${expandedRouteId}&limit=200`)).data,
    enabled: !!expandedRouteId,
  });

  // Fetch all active sales persons — no longer needed for OB order creation
  // (kept for future use or SP path reference)

  // ─────────────────────────────────────────────────────────────────────
  // Mutations
  // ─────────────────────────────────────────────────────────────────────

  const registerMutation = useMutation({
    mutationFn: async (payload: any) =>
      (await api.post('/outlets/register-and-order', { outlet: payload })).data,
    onSuccess: (data) => {
      setOutlet(data.outlet);
      setShowRegForm(false);
      setPanel('none');
      setError('');
      setProximityWarning(null);
    },
    onError: (err: any, payload: any) => {
      const data = err.response?.data;
      if (data?.proximityWarning && data?.canOverride) {
        // Backend found a nearby similar outlet — show confirmation dialog
        setProximityWarning({
          message: data.error,
          outletName: data.conflictingOutlet.name,
          outletCode: data.conflictingOutlet.code,
          distanceMetres: data.conflictingOutlet.distanceMetres,
          pendingPayload: payload,
        });
      } else {
        setError(data?.error || 'Failed to register outlet');
      }
    },
  });

  // Save shelf counts for an existing outlet
  const shelfMutation = useMutation({
    mutationFn: async ({ outletId, items, notOrderedReason: reason }: { outletId: string; items: ShelfItem[]; notOrderedReason?: string }) =>
      (await api.put(`/outlets/${outletId}/shelf`, {
        items: items.map(s => ({
          productId: s.productId,
          shelfCount: s.shelfCount,
          // Convert "YYYY-MM" to last day of that month for the backend DateTime
          expiryDate: s.expiryDate ? `${s.expiryDate}-28` : undefined,
          notOrderedReason: reason || undefined,
        })),
      })).data,
    onSuccess: () => {
      setShelfSaved(true);
      setPanel('order');               // auto-advance to order
    },
    onError: (err: any) => setError(err.response?.data?.error || 'Failed to save shelf counts'),
  });

  // Create order for an existing outlet
  const orderMutation = useMutation({
    mutationFn: async (payload: any) =>
      (await api.post('/orders', payload, {
        headers: { 'X-Idempotency-Key': idempotencyKeyRef.current },
      })).data,
    onSuccess: (data) => {
      setSuccess(`Order ${data.orderNumber} created successfully!`);
      qc.invalidateQueries({ queryKey: ['ob-today-orders'] });
      qc.invalidateQueries({ queryKey: ['outlets-phone'] });
      qc.invalidateQueries({ queryKey: ['ob-kpi'] });
      qc.invalidateQueries({ queryKey: ['kpi'] });
      setTimeout(() => navigate('/ob/orders'), 2000);
    },
    onError: (err: any) => {
      // Rotate the key on failure so a corrected retry isn't blocked
      idempotencyKeyRef.current = crypto.randomUUID();
      setError(err.response?.data?.error || 'Failed to create order');
    },
  });

  // ─────────────────────────────────────────────────────────────────────
  // Handlers
  // ─────────────────────────────────────────────────────────────────────
  function handleSearch() {
    if (phone.length < 4) return;
    setSearched(true);
    setOutlet(null);
    setShowRegForm(false);
    setPanel('none');
    setLines([]);
    setShelfItems([]);
    setShelfSaved(false);
    setNotOrderedReason('');
    setNotOrderedOther('');
    setError('');
  }

  function handleSelectOutlet(o: Outlet) {
    setOutlet(o);
    setPanel('none');
    setLines([]);
    setShelfItems([]);
    setShelfSaved(false);
    setNotOrderedReason('');
    setNotOrderedOther('');
    setError('');
    idempotencyKeyRef.current = crypto.randomUUID(); // fresh key for this outlet's order
  }

  function handleReset() {
    setPhone('');
    setSearched(false);
    setOutlet(null);
    setShowRegForm(false);
    setPanel('none');
    setLines([]);
    setShelfItems([]);
    setShelfSaved(false);
    setNotOrderedReason('');
    setNotOrderedOther('');
    setSuccess('');
    setError('');
    setOwnerNameEdited(false);
    setForm({ ...BLANK_FORM });
    idempotencyKeyRef.current = crypto.randomUUID(); // fresh key for next order
  }

  function handleRegister() {
    setError('');
    if (!form.name || !form.ownerName || !form.phone || !form.routeId) {
      return setError('Shop name, owner name, phone and route are required');
    }
    if (!form.gpsLat || !form.gpsLng) {
      return setError('GPS location is required — tap "Capture GPS" to get your current location.');
    }
    const payload: any = {
      name: form.name, ownerName: form.ownerName, phone: form.phone,
      address: form.address || undefined, landmark: form.landmark || undefined,
      routeId: form.routeId, outletType: form.outletType,
      gpsLat: parseFloat(form.gpsLat),
      gpsLng: parseFloat(form.gpsLng),
    };
    registerMutation.mutate(payload);
  }

  function handleProximityConfirm() {
    if (!proximityWarning?.pendingPayload) return;
    setProximityWarning(null);
    registerMutation.mutate({ ...proximityWarning.pendingPayload, bypassProximityCheck: true });
  }

  function handleSaveShelf() {
    if (!outlet) return;
    const filled = shelfItems.filter(s => s.shelfCount > 0);
    const finalReason = notOrderedReason === 'Other' ? notOrderedOther.trim() : notOrderedReason;
    if (filled.length === 0) {
      // No shelf counts — skip API call and go to order
      setPanel('order');
      return;
    }
    shelfMutation.mutate({ outletId: outlet.id, items: filled, notOrderedReason: finalReason || undefined });
  }

  function handleOrder() {
    if (orderMutation.isPending) return; // guard against double-tap
    setError('');
    if (!outlet) return setError('No outlet selected');
    if (lines.length === 0) return setError('Add at least one product');
    const isSalesPerson = (user as any)?.role === 'SALES_PERSON';
    const routeId = outlet.routeId || (user as any)?.routeId;
    if (!routeId) return setError('No route assigned to this outlet — contact your manager to get a route assignment');
    orderMutation.mutate({
      outletId: outlet.id,
      routeId,
      // Sales person uses their own id; order booker leaves assignment to manager
      ...(isSalesPerson ? { salespersonId: (user as any)?.id } : {}),
      notes: notes || undefined,
      items: lines.map(l => ({ productId: l.productId, qtyBoxes: l.qtyBoxes })),
    });
  }

  // Product helpers
  const addProduct    = (p: Product) => {
    if (!lines.find(l => l.productId === p.id)) {
      setLines([...lines, { productId: p.id, product: p, qtyBoxes: 1 }]);
      setExpandedProductId(p.id);
    }
  };
  const removeProduct = (id: string)  => { setLines(lines.filter(l => l.productId !== id)); if (expandedProductId === id) setExpandedProductId(null); };
  const updateQty     = (id: string, qty: number) => setLines(lines.map(l => l.productId === id ? { ...l, qtyBoxes: Math.max(1, qty) } : l));
  const toggleProduct = (p: Product) => {
    const line = lines.find(l => l.productId === p.id);
    if (line) {
      setExpandedProductId(expandedProductId === p.id ? null : p.id);
    } else {
      addProduct(p);
    }
  };
  const totalBoxes    = lines.reduce((s, l) => s + l.qtyBoxes, 0);
  const totalValue    = lines.reduce((s, l) => s + l.qtyBoxes * getTierPrice(l.product, outlet?.outletType), 0);

  // Search results list (exclude already selected outlet)
  const foundOutlets = searchResults?.data ?? [];
  const notFound     = searched && !searching && foundOutlets.length === 0 && phone.length === 10;

  // ─────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────
  return (
    <div className="bg-gray-50 p-3 sm:p-5 pb-16">
      <div className="max-w-2xl mx-auto space-y-4">

        {/* ── Page Header ───────────────────────────────────────────── */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Take Order</h1>
            <p className="text-xs text-gray-500 mt-0.5">Search outlet by phone, record shelf count, then order</p>
          </div>
          {(outlet || searched) && (
            <button onClick={handleReset} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-200 transition-colors">
              <X size={14} /> Reset
            </button>
          )}
        </div>

        {/* ── Global feedback ───────────────────────────────────────── */}
        {success && (
          <div className="flex items-center gap-2 p-4 bg-green-50 border-l-4 border-green-500 rounded-lg text-green-800 text-sm font-medium">
            <CheckCircle size={18} className="shrink-0" /> {success}
          </div>
        )}
        {error && (
          <div className="flex items-start gap-2 p-3 bg-red-50 border-l-4 border-red-500 rounded-lg text-red-700 text-sm">
            <span className="shrink-0 mt-0.5"></span> {error}
          </div>
        )}

        {/* ── Assigned routes banner ────────────────────────────────── */}
        {routesError ? (
          <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-xl">
            <AlertCircle size={15} className="text-red-600 shrink-0" />
            <span className="text-xs text-red-700">Failed to load your routes. Is the backend running the latest code? Restart it.</span>
          </div>
        ) : routes && routes.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2 p-3 bg-teal-50 border border-teal-200 rounded-xl">
              <MapPin size={15} className="text-teal-600 shrink-0" />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-teal-700">Your routes:</span>
                {routes.map(r => (
                  <button
                    key={r.id}
                    onClick={() => setExpandedRouteId(expandedRouteId === r.id ? null : r.id)}
                    className={`px-2 py-0.5 rounded-full text-xs font-medium transition-colors ${
                      expandedRouteId === r.id
                        ? 'bg-teal-600 text-white'
                        : 'bg-teal-100 text-teal-800 hover:bg-teal-200'
                    }`}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Outlets grouped by landmark for the expanded route */}
            {expandedRouteId && (
              <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
                <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-600">
                    Outlets — {routes.find(r => r.id === expandedRouteId)?.name}
                  </span>
                  <button onClick={() => setExpandedRouteId(null)} className="text-gray-400 hover:text-gray-600">
                    <X size={15} />
                  </button>
                </div>
                {routeOutletsLoading ? (
                  <div className="flex justify-center py-4">
                    <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-teal-600" />
                  </div>
                ) : routeOutletsError ? (
                  <div className="text-center py-4 text-xs text-red-500">Failed to load outlets. Is the backend running?</div>
                ) : (routeOutlets?.data ?? []).length > 0 ? (
                  <RouteOutletsByLandmark
                    outlets={routeOutlets!.data}
                    onSelect={o => { handleSelectOutlet(o); setExpandedRouteId(null); }}
                  />
                ) : (
                  <div className="text-center py-4 text-xs text-gray-400">No outlets on this route yet</div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-xl">
            <AlertCircle size={15} className="text-amber-600 shrink-0" />
            <span className="text-xs text-amber-700">No routes assigned to you. Contact your manager to get a route assignment.</span>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════
            PHASE 1 — PHONE SEARCH
        ═══════════════════════════════════════════════════════════ */}
        {!outlet && (
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 font-bold text-sm flex items-center justify-center">1</div>
              <h2 className="font-semibold text-gray-900">Search Outlet by Phone</h2>
            </div>

            {/* Big phone input */}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Phone size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                <input
                  type="tel"
                  inputMode="numeric"
                  className="w-full pl-10 pr-4 py-3.5 text-lg border-2 border-gray-300 rounded-xl focus:border-blue-500 focus:ring-0 outline-none transition-colors font-medium tracking-wide"
                  placeholder="0911223344"
                  value={phone}
                  onChange={e => { const digits = e.target.value.replace(/\D/g, '').slice(0, 10); setPhone(digits); setSearched(false); setOutlet(null); setShowRegForm(false); }}
                  onKeyDown={e => e.key === 'Enter' && handleSearch()}
                  autoFocus
                />
                {/* Live suggestion dropdown — appears while typing, before Search is clicked */}
                {!searched && phone.length >= 4 && (searchResults?.data?.length ?? 0) > 0 && (
                  <div className="absolute z-20 left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden">
                    {searching && (
                      <div className="px-4 py-2 text-xs text-gray-400 flex items-center gap-2">
                        <span className="animate-spin inline-block w-3 h-3 border-2 border-blue-400 border-t-transparent rounded-full" />
                        Searching…
                      </div>
                    )}
                    {searchResults!.data.map(o => (
                      <button
                        key={o.id}
                        onMouseDown={e => { e.preventDefault(); handleSelectOutlet(o); }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-blue-50 transition-colors text-left border-t border-gray-100 first:border-t-0"
                      >
                        <div className="w-7 h-7 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
                          <Store size={13} className="text-blue-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-gray-900 text-sm truncate">{o.name}</div>
                          <div className="text-xs text-gray-500">
                            {/* highlight the matching digits */}
                            {(o.phone ?? '').startsWith(phone)
                              ? <><span className="text-blue-600 font-medium">{phone}</span>{(o.phone ?? '').slice(phone.length)}</>
                              : o.phone
                            }
                            <span className="ml-2 text-gray-400">{o.route?.name}</span>
                          </div>
                        </div>
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 ${
                          o.status === 'ACTIVE' ? 'bg-green-100 text-green-700' :
                          o.status === 'NEW'    ? 'bg-blue-100 text-blue-700' :
                          'bg-gray-100 text-gray-600'
                        }`}>{o.status}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                onClick={handleSearch}
                disabled={phone.length < 4 || searching}
                className="px-5 py-3.5 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              >
                {searching ? '…' : 'Search'}
              </button>
            </div>

            {/* Results list */}
            {searched && !searching && foundOutlets.length > 0 && (
              <div className="mt-4 divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                {foundOutlets.map(o => (
                  <button
                    key={o.id}
                    onClick={() => handleSelectOutlet(o)}
                    className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-blue-50 transition-colors text-left"
                  >
                    <div className="w-9 h-9 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
                      <Store size={16} className="text-blue-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-gray-900 text-sm truncate">{o.name}</div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        <span className="mr-2">{o.outletCode}</span>
                        <span className="mr-2">{o.phone}</span>
                        <span className="text-gray-400">{o.route?.name}</span>
                      </div>
                    </div>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 ${
                      o.status === 'ACTIVE' ? 'bg-green-100 text-green-700' :
                      o.status === 'NEW'    ? 'bg-blue-100 text-blue-700' :
                      'bg-gray-100 text-gray-600'
                    }`}>{o.status}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Not found banner */}
            {notFound && !showRegForm && (
              <div className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-xl">
                <div className="flex items-start gap-3">
                  <PackageSearch size={20} className="text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-amber-800">No outlet found for "{phone}"</p>
                    <p className="text-xs text-amber-700 mt-0.5">This phone number is not registered yet.</p>
                  </div>
                </div>
                <button
                  onClick={() => { setShowRegForm(true); setForm(f => ({ ...f, phone })); }}
                  className="mt-3 w-full py-2.5 px-4 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-semibold text-sm transition-colors active:scale-95"
                >
                  + Register New Outlet
                </button>
              </div>
            )}

            {/* Registration form */}
            {showRegForm && (
              <div className="mt-4 border-t pt-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-2">
                    <Store size={16} className="text-blue-600" /> Register New Outlet
                  </h3>
                  <button onClick={() => setShowRegForm(false)} className="text-gray-400 hover:text-gray-600">
                    <X size={16} />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Shop Name *</label>
                    <input className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                      placeholder="Ahmed Mini Market" value={form.name}
                      onChange={e => {
                        const name = e.target.value;
                        setForm(f => ({ ...f, name, ownerName: ownerNameEdited ? f.ownerName : name }));
                      }} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Owner Name *</label>
                    <input className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                      placeholder="Owner's full name" value={form.ownerName}
                      onChange={e => { setOwnerNameEdited(true); setForm(f => ({ ...f, ownerName: e.target.value })); }} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Phone *</label>
                    <input className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                      placeholder="+251911223344" value={form.phone}
                      onChange={e => setForm({ ...form, phone: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Outlet Type</label>
                    <select className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none bg-white"
                      value={form.outletType} onChange={e => setForm({ ...form, outletType: e.target.value })}>
                      {OUTLET_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-gray-600 mb-1">Landmark</label>
                    <LandmarkPicker
                      value={form.landmark}
                      onChange={v => setForm(f => ({ ...f, landmark: v?.name ?? '' }))}
                      disabled={registerMutation.isPending}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-gray-600 mb-1">Route *</label>
                    <select className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none bg-white"
                      value={form.routeId} onChange={e => setForm({ ...form, routeId: e.target.value })}>
                      <option value="">Select route…</option>
                      {routes?.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                    {routes && routes.length === 0 && (
                      <p className="text-xs text-amber-600 mt-1">No routes assigned to you this week. Contact your manager.</p>
                    )}
                  </div>
                </div>

                {/* GPS + Draggable Map — mandatory */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    📍 GPS Location *
                  </label>

                  {/* Capture button row */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={captureGps}
                      disabled={gpsCapturingResolved}
                      className={`flex-1 py-2.5 px-3 rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-colors ${
                        form.gpsLat && form.gpsLng
                          ? 'bg-green-100 text-green-700 border border-green-300 hover:bg-green-200'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                      }`}
                    >
                      {gpsCapturingResolved
                        ? <><Loader2 size={14} className="animate-spin" /> Searching for GPS fix…</>
                        : form.gpsLat && form.gpsLng
                          ? <><Crosshair size={14} /> Re-capture GPS {gpsState.gpsAccuracy ? `(±${gpsState.gpsAccuracy}m)` : ''}</>
                          : <><Crosshair size={14} /> Capture GPS Location</>
                      }
                    </button>

                    {/* "Use this fix" button — shown while capturing and a live reading exists */}
                    {gpsCapturingResolved && gpsState.liveAccuracy !== null && (
                      <button
                        type="button"
                        onClick={useCurrentGps}
                        className="shrink-0 py-2.5 px-3 rounded-lg text-sm font-medium bg-amber-500 hover:bg-amber-600 text-white transition-colors"
                      >
                        Use ±{gpsState.liveAccuracy}m fix
                      </button>
                    )}
                  </div>

                  {/* Live capture progress */}
                  {gpsCapturingResolved && (
                    <div className="mt-2 p-2.5 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700 flex items-center gap-2">
                      <Loader2 size={12} className="animate-spin shrink-0" />
                      <span>
                        Searching for a high-accuracy fix (target: ±20 m). Move outdoors for best results.
                        {gpsState.liveAccuracy !== null && (
                          <strong className="ml-1">Current: ±{gpsState.liveAccuracy}m</strong>
                        )}
                      </span>
                    </div>
                  )}

                  {/* Error / warning messages */}
                  {gpsError && (
                    <div className="flex items-start gap-2 mt-2 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                      <span className="shrink-0">⚠️</span> {gpsError}
                    </div>
                  )}
                  {gpsState.warning && !gpsError && (
                    <div className="flex items-start gap-2 mt-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
                      <span className="shrink-0">⚠️</span> {gpsState.warning}
                    </div>
                  )}

                  {/* ── Draggable map — shown after GPS is captured ── */}
                  {form.gpsLat && form.gpsLng && (
                    <div className="mt-3 rounded-xl overflow-hidden border border-gray-300 shadow-sm isolate">
                      {/* Instruction banner */}
                      <div className="bg-blue-600 text-white px-3 py-2 text-xs font-medium flex items-center gap-2">
                        <MapPin size={13} />
                        Drag the pin or tap the map to place it exactly on the shop entrance
                      </div>

                      {/* Map */}
                      <MapContainer
                        key={`${form.gpsLat}-${form.gpsLng}`}
                        center={[parseFloat(form.gpsLat), parseFloat(form.gpsLng)]}
                        zoom={19}
                        style={{ height: '260px', width: '100%' }}
                        scrollWheelZoom={false}
                      >
                        <TileLayer
                          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                        />
                        <DraggablePin
                          position={[parseFloat(form.gpsLat), parseFloat(form.gpsLng)]}
                          onChange={(lat, lng) =>
                            setForm(f => ({
                              ...f,
                              gpsLat: lat.toFixed(7),
                              gpsLng: lng.toFixed(7),
                            }))
                          }
                        />
                      </MapContainer>

                      {/* Coordinates footer */}
                      <div className="bg-gray-50 border-t border-gray-200 px-3 py-2 flex items-center justify-between text-xs text-gray-600">
                        <span className="font-mono">
                          {parseFloat(form.gpsLat).toFixed(6)}, {parseFloat(form.gpsLng).toFixed(6)}
                          {gpsState.gpsAccuracy && (
                            <span className={`ml-2 font-semibold ${gpsState.gpsAccuracy > 50 ? 'text-amber-600' : 'text-green-600'}`}>
                              ±{gpsState.gpsAccuracy}m
                            </span>
                          )}
                        </span>
                        <a
                          href={`https://www.google.com/maps?q=${form.gpsLat},${form.gpsLng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-500 underline"
                        >
                          Verify in Google Maps →
                        </a>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  onClick={handleRegister}
                  disabled={registerMutation.isPending}
                  className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold text-sm transition-colors active:scale-95 disabled:opacity-50"
                >
                  {registerMutation.isPending ? 'Registering…' : 'Register Outlet'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── Proximity warning confirmation dialog ───────────────────────── */}
        {proximityWarning && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                  <span className="text-amber-600 text-lg">⚠️</span>
                </div>
                <div>
                  <h3 className="font-semibold text-gray-900 text-sm">Similar Outlet Nearby</h3>
                  <p className="text-xs text-gray-600 mt-1">{proximityWarning.message}</p>
                </div>
              </div>
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-800">
                <strong>{proximityWarning.outletName}</strong> ({proximityWarning.outletCode})<br />
                📍 {proximityWarning.distanceMetres} metres from this location
              </div>
              <p className="text-xs text-gray-500">
                If this is genuinely a different shop, tap <strong>Yes, Different Shop</strong> to continue.
                Otherwise tap <strong>Cancel</strong> and search for the existing outlet.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setProximityWarning(null)}
                  className="flex-1 py-2.5 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleProximityConfirm}
                  disabled={registerMutation.isPending}
                  className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {registerMutation.isPending ? 'Registering…' : 'Yes, Different Shop'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════
            PHASE 2 — OUTLET RESOLVED: action buttons
        ═══════════════════════════════════════════════════════════ */}
        {outlet && (
          <>
            {/* Outlet card */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center shrink-0">
                  <Store size={18} className="text-green-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-bold text-gray-900 text-base truncate">{outlet.name}</h2>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                      outlet.status === 'ACTIVE' ? 'bg-green-100 text-green-700' :
                      outlet.status === 'NEW'    ? 'bg-blue-100 text-blue-700' :
                      'bg-gray-100 text-gray-600'
                    }`}>{outlet.status}</span>
                  </div>
                  <div className="text-xs text-gray-500 mt-1 space-y-0.5">
                    <div>{outlet.outletCode} · {outlet.outletType}</div>
                    <div>Owner: {outlet.ownerName} · Phone: {outlet.phone}</div>
                    {outlet.route && <div>Route: {outlet.route.name}</div>}
                    {outlet.landmark && <div>Landmark: {outlet.landmark}</div>}
                  </div>
                </div>
                <button onClick={handleReset} title="Search again"
                  className="text-gray-400 hover:text-gray-600 p-1 rounded transition-colors shrink-0">
                  <X size={16} />
                </button>
              </div>

              {/* Action buttons */}
              <div className="grid grid-cols-2 gap-3 mt-4">
                <button
                  onClick={() => setPanel(panel === 'shelf' ? 'none' : 'shelf')}
                  className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl font-semibold text-sm transition-all active:scale-95 ${
                    panel === 'shelf'
                      ? 'bg-green-600 text-white shadow-md'
                      : shelfSaved
                        ? 'bg-green-50 border-2 border-green-400 text-green-700'
                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200 border-2 border-transparent'
                  }`}
                >
                  <ClipboardList size={17} />
                  {shelfSaved ? '✓ Shelf Count' : 'Shelf Count'}
                </button>

                <button
                  onClick={() => setPanel(panel === 'order' ? 'none' : 'order')}
                  className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl font-semibold text-sm transition-all active:scale-95 ${
                    panel === 'order'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200 border-2 border-transparent'
                  }`}
                >
                  <ShoppingCart size={17} />
                  {lines.length > 0 ? `Order (${totalBoxes} boxes)` : 'Take Order'}
                </button>
              </div>
            </div>

            {/* ───────────────────────────────────────────────────────
                PANEL: SHELF COUNT
            ─────────────────────────────────────────────────────── */}
            {panel === 'shelf' && (
              <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-green-100 text-green-600 font-bold text-sm flex items-center justify-center">
                    <ClipboardList size={15} />
                  </div>
                    <h2 className="font-semibold text-gray-900">Product Shelf Count</h2>
                  </div>
                  <span className="text-xs text-gray-400">Optional — skip to go straight to order</span>
                </div>

                <div className="p-4 space-y-2 max-h-[420px] overflow-y-auto">
                  {products?.map(product => {
                    const ex = shelfItems.find(s => s.productId === product.id);
                    return (
                      <div key={product.id} className="flex flex-col gap-2 p-3 rounded-lg border border-gray-100 bg-gray-50 hover:border-green-200 transition-colors">
                        <div className="flex items-center gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium text-gray-900 truncate">{product.name}</div>
                            <div className="text-xs text-gray-400">{product.sku} · {product.flavor}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button className="w-7 h-7 rounded-full border border-gray-300 flex items-center justify-center hover:bg-gray-200 text-gray-600 font-bold text-sm"
                              onClick={() => {
                                const cur = ex?.shelfCount ?? 0;
                                if (cur <= 1) { setShelfItems(shelfItems.filter(s => s.productId !== product.id)); return; }
                                setShelfItems(shelfItems.map(s => s.productId === product.id ? { ...s, shelfCount: cur - 1 } : s));
                              }}>−</button>
                            <span className={`w-10 text-center text-sm font-semibold ${ex ? 'text-green-700' : 'text-gray-300'}`}>
                              {ex?.shelfCount ?? 0}
                            </span>
                            <button className="w-7 h-7 rounded-full border border-gray-300 flex items-center justify-center hover:bg-gray-200 text-gray-600 font-bold text-sm"
                              onClick={() => {
                                const cur = ex?.shelfCount ?? 0;
                                setShelfItems(
                                  ex
                                    ? shelfItems.map(s => s.productId === product.id ? { ...s, shelfCount: cur + 1 } : s)
                                    : [...shelfItems, { productId: product.id, product, shelfCount: 1 }]
                                );
                              }}>+</button>
                          </div>
                        </div>
                        {/* Expiry month/year — only shown when a count is entered */}
                        {ex && ex.shelfCount > 0 && (
                          <div className="flex items-center gap-2 pl-1">
                            <label className="text-xs text-gray-500 shrink-0">Expiry (MM/YYYY):</label>
                            <input
                              type="month"
                              value={ex.expiryDate ?? ''}
                              min={new Date().toISOString().slice(0, 7)}
                              onChange={e => setShelfItems(shelfItems.map(s =>
                                s.productId === product.id ? { ...s, expiryDate: e.target.value || undefined } : s
                              ))}
                              className="flex-1 text-xs border border-gray-300 rounded-lg px-2 py-1.5 focus:border-green-500 focus:ring-0 outline-none bg-white"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Shelf summary + actions */}
                <div className="px-4 pb-4 pt-2 border-t border-gray-100">
                  {shelfItems.length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-2">
                      {shelfItems.filter(s => s.shelfCount > 0).map(s => (
                        <span key={s.productId} className="inline-flex items-center gap-1 text-xs bg-green-50 text-green-800 border border-green-200 rounded-full px-2 py-0.5">
                          {s.product?.name}: <strong>{s.shelfCount}</strong>
                          <button onClick={() => setShelfItems(shelfItems.filter(x => x.productId !== s.productId))}
                            className="ml-0.5 text-green-500 hover:text-green-700"><X size={10} /></button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setPanel('order')}
                      className="py-2.5 rounded-lg border-2 border-gray-300 text-gray-600 text-sm font-medium hover:bg-gray-50 transition-colors"
                    >
                      Skip → Order
                    </button>
                    <button
                      onClick={handleSaveShelf}
                      disabled={shelfMutation.isPending}
                      className="py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-semibold transition-colors active:scale-95 disabled:opacity-50"
                    >
                      {shelfMutation.isPending ? 'Saving…' : `Save & Go to Order`}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ───────────────────────────────────────────────────────
                PANEL: ORDER
            ─────────────────────────────────────────────────────── */}
            {panel === 'order' && (
              <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 font-bold text-sm flex items-center justify-center">
                      <ShoppingCart size={15} />
                    </div>
                    <h2 className="font-semibold text-gray-900">Add Products to Order</h2>
                  </div>
                  {lines.length > 0 && (
                    <span className="text-xs font-medium bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">
                      {lines.length} added
                    </span>
                  )}
                </div>

                {/* Unified product list — tap to expand/collapse quantity controls */}
                <div className="p-4 space-y-2 max-h-[420px] overflow-y-auto">
                  {products?.map(p => {
                    const line = lines.find(l => l.productId === p.id);
                    const added = !!line;
                    const expanded = expandedProductId === p.id;
                    return (
                      <div key={p.id}
                        className={`rounded-lg border-2 transition-all ${
                          added
                            ? expanded
                              ? 'border-blue-400 bg-blue-50'
                              : 'border-blue-200 bg-blue-50'
                            : 'border-gray-200 bg-white'
                        }`}>
                        {/* Collapsed row — always visible */}
                        <button
                          onClick={() => toggleProduct(p)}
                          className="w-full flex items-center gap-3 p-3 text-left active:scale-[0.98] transition-transform">
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium text-gray-900 truncate">{p.name}</div>
                            <div className="text-xs text-gray-400 mt-0.5">{p.sku} · {p.flavor}</div>
                          </div>
                          <div className="shrink-0 text-right">
                            {added ? (
                              <>
                                <div className="text-sm font-semibold text-blue-600">
                                  {line.qtyBoxes} box{line.qtyBoxes !== 1 ? 'es' : ''}
                                </div>
                                <div className="text-xs text-blue-400">
                                  ETB {((getTierPrice(p, outlet?.outletType) || 0) * line.qtyBoxes).toFixed(2)}
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="text-sm font-semibold text-blue-600">ETB {getTierPrice(p, outlet?.outletType)}</div>
                                <div className="text-xs text-gray-400">per box</div>
                              </>
                            )}
                          </div>
                          <span className="shrink-0">
                            {added
                              ? <CheckCircle size={18} className="text-blue-400" />
                              : <Plus size={18} className="text-gray-300" />}
                          </span>
                        </button>

                        {/* Expanded controls — shown when tapped */}
                        {expanded && line && (
                          <div className="flex items-center gap-3 px-3 pb-3">
                            {/* − qty + stepper */}
                            <div className="flex items-center gap-1 bg-white border border-gray-200 rounded-lg px-2 py-1">
                              <input
                                type="number"
                                inputMode="numeric"
                                min={1}
                                defaultValue={line.qtyBoxes}
                                key={line.productId}
                                onClick={e => { e.stopPropagation(); (e.target as HTMLInputElement).select(); }}
                                onFocus={e => e.target.select()}
                                onChange={e => {
                                  const val = parseInt(e.target.value, 10);
                                  if (!isNaN(val) && val >= 1) updateQty(line.productId, val);
                                }}
                                onBlur={e => {
                                  const val = parseInt(e.target.value, 10);
                                  updateQty(line.productId, isNaN(val) || val < 1 ? 1 : val);
                                }}
                                className="w-16 text-center text-sm font-bold text-gray-900 border-0 outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                            </div>
                            <span className="text-xs text-gray-400 shrink-0">boxes</span>
                            <div className="flex-1" />
                            <button
                              onClick={e => { e.stopPropagation(); removeProduct(line.productId); }}
                              className="text-red-400 active:text-red-600 p-1.5 rounded shrink-0">
                              <Trash2 size={16} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Summary + notes + submit — only when items are added */}
                {lines.length > 0 && (
                  <div className="border-t border-gray-100 p-4 space-y-3">
                    {/* Summary bar */}
                    <div className="p-4 bg-gradient-to-r from-blue-600 to-blue-700 rounded-xl text-white">
                      <div className="flex justify-between text-sm mb-1">
                        <span className="opacity-80">Total Boxes</span>
                        <span className="font-bold text-lg">{totalBoxes}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="opacity-80">Total Value</span>
                        <span className="font-bold text-lg">ETB {totalValue.toFixed(2)}</span>
                      </div>
                    </div>

                    {/* Notes */}
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Notes (optional)</label>
                      <textarea
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                        rows={2} placeholder="Delivery instructions…"
                        value={notes} onChange={e => setNotes(e.target.value)} />
                    </div>

                    {/* Submit */}
                    <button
                      onClick={handleOrder}
                      disabled={orderMutation.isPending}
                      className={`w-full py-4 rounded-xl font-bold text-white flex items-center justify-center gap-2 text-base transition-all active:scale-95 ${
                        orderMutation.isPending ? 'bg-gray-400 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700 shadow-md'
                      }`}
                    >
                      {orderMutation.isPending
                        ? <><Loader2 size={20} className="animate-spin" /> Submitting…</>
                        : <><ShoppingCart size={20} /> Submit Order — {totalBoxes} boxes</>
                      }
                    </button>
                  </div>
                )}

                {/* No order — require reason before moving on */}
                {lines.length === 0 && (
                  <div className="border-t border-gray-100 p-4 space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">
                        Why Not Ordered? <span className="text-red-500">*</span>
                      </label>
                      <p className="text-xs text-gray-400 mb-2">Required if no products are added</p>
                      <select
                        value={notOrderedReason}
                        onChange={e => { setNotOrderedReason(e.target.value); setNotOrderedOther(''); }}
                        className={`w-full px-3 py-2 text-sm border rounded-lg focus:border-blue-500 focus:ring-0 outline-none bg-white ${
                          !notOrderedReason ? 'border-red-300' : 'border-gray-300'
                        }`}
                      >
                        <option value="">— Select a reason —</option>
                        {NOT_ORDERED_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                      </select>
                      {notOrderedReason === 'Other' && (
                        <input
                          type="text"
                          placeholder="Please specify…"
                          value={notOrderedOther}
                          onChange={e => setNotOrderedOther(e.target.value)}
                          className="mt-2 w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:border-blue-500 focus:ring-0 outline-none"
                        />
                      )}
                    </div>
                    <button
                      onClick={() => {
                        const finalReason = notOrderedReason === 'Other' ? notOrderedOther.trim() : notOrderedReason;
                        if (!finalReason) return setError('Please select a reason for not ordering');
                        // Save reason on the outlet via visit endpoint
                        api.post(`/outlets/${outlet!.id}/visit`, { isProductive: false, notOrderedReason: finalReason }).catch(() => {});
                        handleReset();
                      }}
                      className="w-full py-3 rounded-xl bg-gray-700 hover:bg-gray-800 text-white font-semibold text-sm transition-colors active:scale-95"
                    >
                      Done — No Order
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Outlets grouped by landmark
// ─────────────────────────────────────────────

function RouteOutletsByLandmark({
  outlets,
  onSelect,
}: {
  outlets: Outlet[];
  onSelect: (o: Outlet) => void;
}) {
  const [openLandmark, setOpenLandmark] = useState<string | null>(null);

  // Group outlets by landmark, fall back to 'Other' if none set
  const groups: Record<string, Outlet[]> = {};
  for (const o of outlets) {
    const key = o.landmark || 'Other';
    if (!groups[key]) groups[key] = [];
    groups[key].push(o);
  }
  const landmarks = Object.keys(groups).sort();

  return (
    <div className="max-h-72 overflow-y-auto">
      {landmarks.map(lm => (
        <div key={lm}>
          {/* Landmark header — tap to expand */}
          <button
            onClick={() => setOpenLandmark(openLandmark === lm ? null : lm)}
            className="w-full flex items-center justify-between px-4 py-2.5 bg-gray-50 hover:bg-gray-100 border-b border-gray-100 transition-colors"
          >
            <div className="flex items-center gap-2">
              <MapPin size={13} className="text-teal-600" />
              <span className="text-xs font-semibold text-gray-700">{lm}</span>
              <span className="text-xs text-gray-400">({groups[lm].length})</span>
            </div>
            <svg
              width="13" height="13" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2.5"
              className={`text-gray-400 transition-transform ${openLandmark === lm ? 'rotate-90' : ''}`}
            >
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>

          {/* Outlets under this landmark */}
          {openLandmark === lm && (
            <div className="divide-y divide-gray-50">
              {groups[lm].map(o => (
                <button
                  key={o.id}
                  onClick={() => onSelect(o)}
                  className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-teal-50 transition-colors text-left"
                >
                  <div className="w-7 h-7 rounded-full bg-teal-100 flex items-center justify-center shrink-0">
                    <Store size={13} className="text-teal-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-gray-900 truncate">{o.name}</div>
                    <div className="text-xs text-gray-400">{o.outletCode} · {o.phone}</div>
                  </div>
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 ${
                    o.status === 'ACTIVE' ? 'bg-green-100 text-green-700' :
                    o.status === 'NEW'    ? 'bg-blue-100 text-blue-700' :
                    'bg-gray-100 text-gray-600'
                  }`}>{o.status}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
