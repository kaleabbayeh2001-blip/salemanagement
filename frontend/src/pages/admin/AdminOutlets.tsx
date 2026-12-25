import { useState, useEffect, useCallback } from 'react';
import { useGpsCapture } from '../../hooks/useGpsCapture';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, MapPin, Crosshair, ChevronDown, ChevronUp, Trash2, Info, Map, X, AlertTriangle, Upload, Pencil, CheckCircle2 } from 'lucide-react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import api from '../../api/client';
import { Outlet, Route, Product } from '../../types';
import LandmarkPicker from '../../components/shared/LandmarkPicker';
import { useAuthStore } from '../../store/authStore';
import ImportOutletsModal from '../../components/outlets/ImportOutletsModal';

// Fix Leaflet default icon paths
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

const STATUS_PIN_COLORS: Record<string, string> = {
  ACTIVE:    '#16a34a',
  NEW:       '#2563eb',
  INACTIVE:  '#6b7280',
  SUSPENDED: '#dc2626',
};

function outletPin(status: string) {
  const bg = STATUS_PIN_COLORS[status] || '#6b7280';
  return L.divIcon({
    className: '',
    html: `<div style="
      width:26px;height:26px;border-radius:50%;
      background:${bg};border:2.5px solid white;
      box-shadow:0 2px 6px rgba(0,0,0,.35);
      display:flex;align-items:center;justify-content:center;">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="white">
        <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5S10.62 6.5 12 6.5s2.5 1.12 2.5 2.5S13.38 11.5 12 11.5z"/>
      </svg>
    </div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    popupAnchor: [0, -16],
  });
}

interface ShelfItem {
  productId: string;
  product?: Product;
  shelfCount: number;
  expiryDate?: string;
}

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: 'bg-green-100 text-green-800', 
  INACTIVE: 'bg-gray-100 text-gray-800', 
  SUSPENDED: 'bg-red-100 text-red-800', 
  NEW: 'bg-blue-100 text-blue-800',
};

const OUTLET_TYPES = [
  'SUPERMARKET', 'MINIMARKET', 'WHOLESALE', 'RETAIL',
];

export default function AdminOutlets() {
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const canDelete = user?.role === 'SYSTEM_ADMIN' || user?.role === 'GENERAL_MANAGER';
  const canImport = user?.role === 'SYSTEM_ADMIN' || user?.role === 'GENERAL_MANAGER';
  const canEdit   = user?.role === 'SYSTEM_ADMIN' || user?.role === 'GENERAL_MANAGER';

  const prefill      = searchParams.get('prefill') || '';
  const prefillPhone = searchParams.get('prefillPhone') || '';

  const [search, setSearch]           = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [showForm, setShowForm]       = useState(false);
  const [showMap, setShowMap]         = useState(false);
  const [showImport, setShowImport]   = useState(false);
  const [gpsCapturing, setGpsCapturing] = useState(false); // kept for TS — overridden below
  const [ownerNameEdited, setOwnerNameEdited] = useState(false);
  const [formError, setFormError]     = useState('');
  const [showShelfManager, setShowShelfManager] = useState(false);
  const [shelfItems, setShelfItems] = useState<ShelfItem[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');

  // ── Edit outlet state ───────────────────────────────────────────────────
  const [editingOutlet, setEditingOutlet] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    name: '', ownerName: '', phone: '', address: '', landmark: '',
    routeId: '', outletType: 'RETAIL', status: 'NEW',
    gpsLat: '', gpsLng: '',
  });
  const [editError, setEditError] = useState('');
  
  const [form, setForm] = useState({
    name: '', ownerName: '', phone: '', address: '', landmark: '',
    routeId: '', outletType: 'RETAIL', gpsLat: '', gpsLng: '',
  });

  // GPS capture via accuracy-guarded hook
  const { state: gpsState, capture: captureGps } = useGpsCapture(
    useCallback((lat, lng) => {
      setForm(f => ({ ...f, gpsLat: lat.toFixed(7), gpsLng: lng.toFixed(7) }));
    }, []),
  );
  const gpsCapturingResolved = gpsState.capturing;
  const gpsError             = gpsState.error;
  void setGpsCapturing; // suppress unused warning

  useEffect(() => {
    if (prefill)      { setForm(f => ({ ...f, name: prefill }));      setShowForm(true); }
  }, [prefill]);
  useEffect(() => {
    if (prefillPhone) { setForm(f => ({ ...f, phone: prefillPhone })); setShowForm(true); }
  }, [prefillPhone]);

  const { data: outletsData, isLoading } = useQuery<{ data: Outlet[]; total: number }>({
    queryKey: ['outlets', search, routeFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (search)      params.set('search', search);
      if (routeFilter) params.set('routeId', routeFilter);
      params.set('limit', '10000');
      const res = await api.get(`/outlets?${params}`);
      return res.data;
    },
  });

  const { data: routes } = useQuery<Route[]>({
    queryKey: ['routes'],
    queryFn: async () => (await api.get('/routes')).data,
  });

  const { data: products } = useQuery<Product[]>({
    queryKey: ['products-active'],
    queryFn: async () => (await api.get('/products?isActive=true')).data,
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await api.post('/outlets', data);
      // After creating outlet, update shelf items if provided
      if (res.data && shelfItems.length > 0) {
        const shelfPayload = {
          items: shelfItems.map(s => ({
            productId: s.productId,
            shelfCount: s.shelfCount,
            expiryDate: s.expiryDate || undefined,
          })).filter(i => i.shelfCount > 0),
        };
        if (shelfPayload.items.length > 0) {
          await api.put(`/outlets/${res.data.id}/shelf`, shelfPayload);
        }
      }
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['outlets'] });
      setShowForm(false);
      setShelfItems([]);
      setOwnerNameEdited(false);
      setFormError('');
      setForm({ name: '', ownerName: '', phone: '', address: '', landmark: '', routeId: '', outletType: 'RETAIL', gpsLat: '', gpsLng: '' });
      if (prefill || prefillPhone) navigate('/ob/create-order');
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.error || 'Failed to create outlet';
      setFormError(msg);
      // Scroll the error into view
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/outlets/${id}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['outlets'] });
      setConfirmDeleteId(null);
      setDeleteError('');
    },
    onError: (err: any) => {
      setDeleteError(err?.response?.data?.error || 'Failed to delete outlet');
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await api.put(`/outlets/${id}`, data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['outlets'] });
      setEditingOutlet(null);
      setEditError('');
    },
    onError: (err: any) => {
      setEditError(err?.response?.data?.error || 'Failed to update outlet');
    },
  });

  function openEdit(o: any) {
    setEditingOutlet(o);
    setEditError('');
    setEditForm({
      name:       o.name       || '',
      ownerName:  o.ownerName  || '',
      phone:      o.phone      || '',
      address:    o.address    || '',
      landmark:   o.landmark   || '',
      routeId:    o.routeId    || '',
      outletType: o.outletType || 'RETAIL',
      status:     o.status     || 'NEW',
      gpsLat:     o.gpsLat != null ? String(o.gpsLat) : '',
      gpsLng:     o.gpsLng != null ? String(o.gpsLng) : '',
    });
  }

  function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    setEditError('');
    if (!editForm.name || !editForm.ownerName || !editForm.phone || !editForm.routeId) {
      setEditError('Shop name, owner name, phone, and route are required');
      return;
    }
    const payload: any = { ...editForm };
    if (editForm.gpsLat) payload.gpsLat = parseFloat(editForm.gpsLat); else delete payload.gpsLat;
    if (editForm.gpsLng) payload.gpsLng = parseFloat(editForm.gpsLng); else delete payload.gpsLng;
    if (!editForm.landmark) delete payload.landmark;
    updateMutation.mutate({ id: editingOutlet.id, data: payload });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    
    // Validate required fields
    if (!form.name || !form.ownerName || !form.phone || !form.routeId) {
      setFormError('Shop name, owner name, phone, and route are required');
      return;
    }
    if (!form.gpsLat || !form.gpsLng) {
      setFormError('GPS location is required — tap "Capture GPS" to get your current location.');
      return;
    }
    
    const payload: any = { ...form };
    if (form.gpsLat)    payload.gpsLat    = parseFloat(form.gpsLat);    else delete payload.gpsLat;
    if (form.gpsLng)    payload.gpsLng    = parseFloat(form.gpsLng);    else delete payload.gpsLng;
    if (!form.landmark) delete payload.landmark;
    createMutation.mutate(payload);
  }

  return (
    <>
    <div className="bg-gradient-to-b from-gray-50 to-white p-3 sm:p-6 pb-12">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Alert for prefilled search */}
        {(prefill || prefillPhone) && (
          <div className="flex items-start gap-3 p-4 bg-blue-50 border-l-4 border-blue-500 rounded-lg">
            <Info size={18} className="text-blue-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm text-blue-900 font-medium">
                {prefillPhone
                  ? <>No outlet with phone <span className="font-semibold">"{prefillPhone}"</span> found</>
                  : <>Outlet <span className="font-semibold">"{prefill}"</span> not found</>}
              </p>
              <p className="text-xs text-blue-800 mt-1">Register it below to continue with your order</p>
            </div>
            <button 
              className="text-sm text-blue-600 hover:text-blue-800 font-medium shrink-0 whitespace-nowrap" 
              onClick={() => navigate('/ob/create-order')}
            >
              ← Back to Order
            </button>
          </div>
        )}

        {/* Header */}
        <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Outlets Directory</h1>
            <p className="text-sm text-gray-600 mt-1">{outletsData?.total || 0} total outlets in system</p>
          </div>
          <div className="flex gap-2">
            <button
              className={`px-4 py-2.5 rounded-lg font-medium flex items-center gap-2 transition-colors ${
                showMap ? 'bg-green-600 text-white hover:bg-green-700' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
              onClick={() => setShowMap(v => !v)}
            >
              {showMap ? <X size={16} /> : <Map size={16} />}
              {showMap ? 'Close Map' : 'Map View'}
            </button>
            {canImport && (
            <button 
              className="px-4 py-2.5 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700 transition-colors flex items-center gap-2 active:scale-95 shadow-sm"
              onClick={() => setShowImport(true)}
            >
              <Upload size={16} /> Import Excel
            </button>
            )}
            <button 
              className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors flex items-center gap-2 active:scale-95 shadow-sm"
              onClick={() => setShowForm(!showForm)}
            >
              <Plus size={18} /> Add New Outlet
            </button>
          </div>
        </div>

        {/* Outlet Map View */}
        {showMap && (() => {
          const mappable = (outletsData?.data || []).filter(o => o.gpsLat != null && o.gpsLng != null);
          const center: [number, number] = mappable.length > 0
            ? [mappable[0].gpsLat!, mappable[0].gpsLng!]
            : [9.03, 38.74]; // Addis Ababa default
          return (
            <div className="rounded-xl overflow-hidden border border-gray-200 shadow-sm">
              {/* Legend */}
              <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-4 flex-wrap text-xs">
                <span className="font-semibold text-gray-700">
                  {mappable.length} outlet{mappable.length !== 1 ? 's' : ''} with GPS
                  {outletsData && outletsData.data.length - mappable.length > 0 && (
                    <span className="text-gray-400 font-normal ml-1">
                      · {outletsData.data.length - mappable.length} without GPS
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-3 ml-auto">
                  {Object.entries({ ACTIVE: '#16a34a', NEW: '#2563eb', INACTIVE: '#6b7280', SUSPENDED: '#dc2626' }).map(([s, c]) => (
                    <span key={s} className="flex items-center gap-1">
                      <span style={{ background: c }} className="w-3 h-3 rounded-full inline-block" />
                      {s}
                    </span>
                  ))}
                </div>
              </div>
              <MapContainer
                center={center}
                zoom={12}
                style={{ height: '480px', width: '100%' }}
                scrollWheelZoom={true}
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                {mappable.map(o => (
                  <Marker
                    key={o.id}
                    position={[o.gpsLat!, o.gpsLng!]}
                    icon={outletPin(o.status)}
                  >
                    <Popup>
                      <div className="text-sm min-w-[180px]">
                        <p className="font-semibold text-gray-900">{o.name}</p>
                        <p className="text-gray-500 text-xs font-mono">{o.outletCode}</p>
                        <p className="text-gray-600 mt-1">{o.ownerName}</p>
                        {o.phone && <p className="text-gray-600">{o.phone}</p>}
                        {o.route?.name && <p className="text-gray-500 text-xs mt-1">Route: {o.route.name}</p>}
                        <span className={`inline-block mt-2 px-2 py-0.5 rounded text-xs font-medium ${STATUS_COLORS[o.status] || 'bg-gray-100 text-gray-800'}`}>
                          {o.status}
                        </span>
                        <div className="mt-2">
                          <a
                            href={`https://www.google.com/maps?q=${o.gpsLat},${o.gpsLng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:underline text-xs font-medium"
                          >
                            Open in Google Maps →
                          </a>
                        </div>
                      </div>
                    </Popup>
                  </Marker>
                ))}
              </MapContainer>
            </div>
          );
        })()}

        {/* New Outlet Form */}
        {showForm && (
          <div className="card bg-white border border-gray-200 rounded-xl shadow-sm p-6">
            <h2 className="text-xl font-bold text-gray-900 mb-6">Register New Outlet</h2>
            
            {formError && (
              <div className="mb-6 p-4 bg-red-50 border-l-4 border-red-500 rounded-lg text-sm text-red-800">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Basic Info */}
              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-xs">1</span>
                  Basic Information
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">Shop Name *</label>
                    <input 
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all" 
                      required 
                      value={form.name}
                      placeholder="e.g., Ahmed Mini Market"
                      onChange={e => {
                        const name = e.target.value;
                        setForm(f => ({ ...f, name, ownerName: ownerNameEdited ? f.ownerName : name }));
                      }} 
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">Owner Name *</label>
                    <input 
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all" 
                      required 
                      value={form.ownerName}
                      placeholder="Owner's full name"
                      onChange={e => { setOwnerNameEdited(true); setForm(f => ({ ...f, ownerName: e.target.value })); }} 
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">Phone Number *</label>
                    <input 
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all" 
                      required 
                      placeholder="+251911223344"
                      value={form.phone}
                      onChange={e => setForm({ ...form, phone: e.target.value })} 
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">Outlet Type</label>
                    <select 
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all bg-white"
                      value={form.outletType}
                      onChange={e => setForm({ ...form, outletType: e.target.value })}
                    >
                      {OUTLET_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                </div>
              </div>

              {/* Address & Location */}
              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-green-100 text-green-600 flex items-center justify-center text-xs">2</span>
                  Address & Location
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-2">Landmark</label>
                    <LandmarkPicker
                      value={form.landmark}
                      onChange={v => setForm(f => ({ ...f, landmark: v?.name ?? '' }))}
                      disabled={createMutation.isPending}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">Route *</label>
                    <select 
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all bg-white"
                      required 
                      value={form.routeId}
                      onChange={e => setForm({ ...form, routeId: e.target.value })}
                    >
                      <option value="">Select Route</option>
                      {routes?.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </div>
                </div>
              </div>

              {/* GPS Section */}
              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center text-xs">3</span>
                  GPS Location *
                </h3>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input 
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all" 
                    type="number" 
                    step="any" 
                    placeholder="Latitude"
                    value={form.gpsLat}
                    readOnly
                  />
                  <input 
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all" 
                    type="number" 
                    step="any" 
                    placeholder="Longitude"
                    value={form.gpsLng}
                    readOnly
                  />
                  <button 
                    type="button" 
                    className={`px-4 py-2 rounded-lg font-medium flex items-center justify-center gap-2 transition-colors shrink-0 ${
                      form.gpsLat && form.gpsLng
                        ? 'bg-green-100 text-green-700 border border-green-300 hover:bg-green-200'
                        : 'bg-blue-600 text-white hover:bg-blue-700'
                    }`}
                    onClick={captureGps} 
                    disabled={gpsCapturingResolved}
                  >
                    <Crosshair size={16} />
                    {gpsCapturingResolved
                      ? 'Getting fix…'
                      : form.gpsLat && form.gpsLng
                        ? `✓ ${gpsState.gpsAccuracy ? `±${gpsState.gpsAccuracy}m` : 'GPS Captured'}`
                        : 'Capture GPS'}
                  </button>
                </div>
                {gpsCapturingResolved && (
                  <div className="flex items-center gap-2 mt-2 text-sm text-blue-600">
                    <AlertTriangle size={14} className="animate-pulse" />
                    Acquiring GPS fix… move outdoors for best accuracy.
                  </div>
                )}
                {gpsError && (
                  <div className="flex items-start gap-2 mt-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                    <span className="shrink-0 mt-0.5">⚠️</span> {gpsError}
                  </div>
                )}
                {gpsState.warning && !gpsError && (
                  <div className="flex items-start gap-2 mt-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700">
                    <span className="shrink-0 mt-0.5">⚠️</span> {gpsState.warning}
                  </div>
                )}
                {form.gpsLat && form.gpsLng && (
                  <div className="flex items-center gap-2 mt-3 p-3 bg-green-50 rounded-lg border border-green-200 text-sm">
                    <MapPin size={14} className="text-green-600 shrink-0" />
                    <span className="text-green-700">
                      {parseFloat(form.gpsLat).toFixed(5)}, {parseFloat(form.gpsLng).toFixed(5)}
                    </span>
                    {gpsState.gpsAccuracy && (
                      <span className={`font-semibold ${gpsState.gpsAccuracy > 100 ? 'text-amber-600' : 'text-green-600'}`}>
                        ±{gpsState.gpsAccuracy}m
                      </span>
                    )}
                    <a 
                      href={`https://www.google.com/maps?q=${form.gpsLat},${form.gpsLng}`}
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="ml-auto text-blue-600 hover:underline font-medium whitespace-nowrap"
                    >
                      View map →
                    </a>
                  </div>
                )}
              </div>

              {/* Shelf Count Manager */}
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center text-xs">4</span>
                    Product Shelf Count (Optional)
                  </h3>
                  <button
                    type="button"
                    className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-1 ${
                      showShelfManager 
                        ? 'bg-blue-100 text-blue-700' 
                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                    onClick={() => setShowShelfManager(!showShelfManager)}
                  >
                    {showShelfManager ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    {showShelfManager ? 'Hide' : 'Add Shelf Count'}
                  </button>
                </div>

                {showShelfManager && (
                  <div className="space-y-3 bg-gray-50 p-4 rounded-lg max-h-96 overflow-y-auto border border-gray-200">
                    {products?.map(product => {
                      const existing = shelfItems.find(s => s.productId === product.id);
                      return (
                        <div key={product.id} className="flex items-end gap-3 p-3 bg-white rounded-lg border border-gray-200">
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium text-gray-900 truncate">{product.name}</div>
                            <div className="text-xs text-gray-500">{product.sku} · {product.flavor}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <input
                              type="number"
                              min="0"
                              className="w-20 px-2 py-1.5 border border-gray-300 rounded text-sm text-center focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                              placeholder="0"
                              value={existing?.shelfCount || ''}
                              onChange={e => {
                                const count = parseInt(e.target.value) || 0;
                                if (count > 0) {
                                  setShelfItems(
                                    existing
                                      ? shelfItems.map(s => s.productId === product.id ? { ...s, shelfCount: count } : s)
                                      : [...shelfItems, { productId: product.id, product, shelfCount: count }]
                                  );
                                } else if (existing) {
                                  setShelfItems(shelfItems.filter(s => s.productId !== product.id));
                                }
                              }}
                            />
                            {existing && (
                              <button
                                type="button"
                                className="p-1.5 text-red-500 hover:bg-red-50 rounded transition-colors"
                                onClick={() => setShelfItems(shelfItems.filter(s => s.productId !== product.id))}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {shelfItems.length === 0 && (
                      <p className="text-sm text-gray-500 text-center py-4">No shelf counts added yet</p>
                    )}
                  </div>
                )}

                {shelfItems.length > 0 && (
                  <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                    <p className="text-sm text-blue-900 font-medium">
                      {shelfItems.length} product{shelfItems.length !== 1 ? 's' : ''} shelf count will be tracked
                    </p>
                  </div>
                )}
              </div>

              {/* Form Actions */}
              <div className="flex gap-3 pt-4 border-t">
                <button 
                  type="submit" 
                  className="flex-1 px-5 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={createMutation.isPending}
                >
                  {createMutation.isPending ? 'Creating...' : 'Create Outlet'}
                </button>
                <button 
                  type="button" 
                  className="flex-1 px-5 py-3 bg-gray-200 text-gray-700 rounded-lg font-medium hover:bg-gray-300 transition-colors"
                  onClick={() => { 
                    setShowForm(false); 
                    setFormError(''); 
                    setOwnerNameEdited(false);
                    setShelfItems([]);
                    setForm({ name: '', ownerName: '', phone: '', address: '', landmark: '', routeId: '', outletType: 'RETAIL', gpsLat: '', gpsLng: '' }); 
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Search & Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="relative">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input 
              className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
              placeholder="Search by name, phone, or code..."
              value={search}
              onChange={e => setSearch(e.target.value)} 
            />
          </div>
          <select 
            className="px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all bg-white"
            value={routeFilter} 
            onChange={e => setRouteFilter(e.target.value)}
          >
            <option value="">All Routes</option>
            {routes?.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>

        {/* Outlets List */}
        {isLoading ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600" />
          </div>
        ) : outletsData?.data.length === 0 ? (
          <div className="text-center py-16">
            <MapPin size={48} className="mx-auto mb-4 text-gray-300" />
            <p className="text-lg font-medium text-gray-900">No outlets found</p>
            <p className="text-sm text-gray-600 mt-1">Try adjusting your search or add a new outlet</p>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            {/* List Header */}
            <div className="hidden md:grid md:grid-cols-12 gap-4 px-6 py-4 bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-700 uppercase tracking-wider">
              <div className="col-span-2">Outlet Name</div>
              <div className="col-span-2">Owner</div>
              <div className="col-span-2">Phone</div>
              <div className="col-span-2">Route</div>
              <div className="col-span-1">Type</div>
              <div className="col-span-1">Status</div>
              <div className="col-span-2">Actions</div>
            </div>

            {/* List Items */}
            <div className="divide-y divide-gray-200">
              {outletsData?.data.map((o, idx) => (
                <div key={o.id} className="hover:bg-gray-50 transition-colors">
                  {/* Desktop View */}
                  <div className="hidden md:grid md:grid-cols-12 gap-4 px-6 py-4 items-center">
                    <div className="col-span-2 min-w-0">
                      <p className="font-medium text-gray-900 truncate">{o.name}</p>
                      <p className="text-xs text-gray-500 font-mono">{o.outletCode}</p>
                    </div>
                    <div className="col-span-2 truncate text-sm text-gray-700">{o.ownerName}</div>
                    <div className="col-span-2 text-sm text-gray-700">{o.phone || '—'}</div>
                    <div className="col-span-2 text-sm text-gray-700 truncate">{o.route?.name || '—'}</div>
                    <div className="col-span-1 text-sm text-gray-700">{o.outletType}</div>
                    <div className="col-span-1">
                      <span className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap ${STATUS_COLORS[o.status] || 'bg-gray-100 text-gray-800'}`}>
                        {o.status}
                      </span>
                    </div>
                    <div className="col-span-2 flex items-center gap-2">
                      {o.gpsLat && o.gpsLng && (
                        <a 
                          href={`https://www.google.com/maps?q=${o.gpsLat},${o.gpsLng}`}
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:underline font-medium text-sm"
                          title="View on map"
                        >
                          Map
                        </a>
                      )}
                      {canEdit && (
                        <button
                          className="p-1.5 text-blue-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                          title="Edit outlet"
                          onClick={() => openEdit(o)}
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                      {canDelete && (
                        confirmDeleteId === o.id ? (
                          <div className="flex flex-col gap-1 w-full">
                            <p className="text-xs text-red-700 font-medium leading-tight">Delete "{o.name}"?</p>
                            {deleteError && confirmDeleteId === o.id && (
                              <p className="text-xs text-red-600">{deleteError}</p>
                            )}
                            <div className="flex gap-1">
                              <button
                                className="px-2 py-1 bg-red-600 text-white text-xs rounded hover:bg-red-700 disabled:opacity-50"
                                disabled={deleteMutation.isPending}
                                onClick={() => deleteMutation.mutate(o.id)}
                              >
                                {deleteMutation.isPending ? 'Deleting…' : 'Yes, delete'}
                              </button>
                              <button
                                className="px-2 py-1 bg-gray-200 text-gray-700 text-xs rounded hover:bg-gray-300"
                                onClick={() => { setConfirmDeleteId(null); setDeleteError(''); }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            className="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                            title="Delete outlet"
                            onClick={() => { setConfirmDeleteId(o.id); setDeleteError(''); }}
                          >
                            <Trash2 size={15} />
                          </button>
                        )
                      )}
                      {o.isVerified && (
                        <CheckCircle2 size={17} className="text-green-500 shrink-0" aria-label="Verified" />
                      )}
                    </div>
                  </div>

                  {/* Mobile View */}
                  <div className="md:hidden p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-semibold text-gray-900">{o.name}</h3>
                        </div>
                        <p className="text-xs text-gray-500 font-mono mt-0.5">{o.outletCode}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {canEdit && (
                          <button
                            className="p-1.5 text-blue-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                            onClick={() => openEdit(o)}
                          >
                            <Pencil size={15} />
                          </button>
                        )}
                        <span className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap ${STATUS_COLORS[o.status] || 'bg-gray-100 text-gray-800'}`}>
                          {o.status}
                        </span>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-2 text-sm text-gray-600">
                      <div>
                        <p className="text-xs font-medium text-gray-500">Owner</p>
                        <p className="truncate">{o.ownerName}</p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500">Phone</p>
                        <p>{o.phone || '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500">Route</p>
                        <p className="truncate">{o.route?.name || '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500">Type</p>
                        <p>{o.outletType}</p>
                      </div>
                    </div>
                    {o.landmark && (
                      <div>
                        <p className="text-xs font-medium text-gray-500">Landmark</p>
                        <p className="text-sm text-gray-600">{o.landmark}</p>
                      </div>
                    )}
                    {o.gpsLat && o.gpsLng && (
                      <a 
                        href={`https://www.google.com/maps?q=${o.gpsLat},${o.gpsLng}`}
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="inline-block text-blue-600 hover:underline font-medium text-sm"
                        title="View on map"
                      >
                        View on Map
                      </a>
                    )}
                    {canDelete && (
                      confirmDeleteId === o.id ? (
                        <div className="mt-2 p-3 bg-red-50 border border-red-200 rounded-lg space-y-2">
                          <div className="flex items-center gap-2 text-red-700">
                            <AlertTriangle size={14} className="shrink-0" />
                            <p className="text-sm font-medium">Delete "{o.name}"?</p>
                          </div>
                          {deleteError && <p className="text-xs text-red-600">{deleteError}</p>}
                          <p className="text-xs text-red-600">This action cannot be undone.</p>
                          <div className="flex gap-2">
                            <button
                              className="flex-1 py-2 bg-red-600 text-white text-sm font-medium rounded-lg hover:bg-red-700 disabled:opacity-50"
                              disabled={deleteMutation.isPending}
                              onClick={() => deleteMutation.mutate(o.id)}
                            >
                              {deleteMutation.isPending ? 'Deleting…' : 'Yes, delete'}
                            </button>
                            <button
                              className="flex-1 py-2 bg-gray-200 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-300"
                              onClick={() => { setConfirmDeleteId(null); setDeleteError(''); }}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          className="flex items-center gap-1.5 text-red-500 hover:text-red-700 text-sm font-medium mt-1"
                          onClick={() => { setConfirmDeleteId(o.id); setDeleteError(''); }}
                        >
                          <Trash2 size={14} /> Delete Outlet
                        </button>
                      )
                    )}
                    {o.isVerified && (
                      <CheckCircle2 size={16} className="text-green-500 shrink-0" aria-label="Verified" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>

    {/* Edit Outlet Modal — SYSTEM_ADMIN and GENERAL_MANAGER only */}
    {editingOutlet && canEdit && (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
            <div>
              <h2 className="text-lg font-bold text-gray-900">Edit Outlet</h2>
              <p className="text-xs text-gray-500 font-mono mt-0.5">{editingOutlet.outletCode}</p>
            </div>
            <button
              className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
              onClick={() => { setEditingOutlet(null); setEditError(''); }}
            >
              <X size={18} />
            </button>
          </div>

          <form onSubmit={handleEditSubmit} className="p-6 space-y-4">
            {editError && (
              <div className="p-3 bg-red-50 border-l-4 border-red-500 rounded-lg text-sm text-red-800">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Shop Name *</label>
                <input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm"
                  required
                  value={editForm.name}
                  onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Owner Name *</label>
                <input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm"
                  required
                  value={editForm.ownerName}
                  onChange={e => setEditForm(f => ({ ...f, ownerName: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Phone *</label>
                <input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm"
                  required
                  value={editForm.phone}
                  onChange={e => setEditForm(f => ({ ...f, phone: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Outlet Type</label>
                <select
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm bg-white"
                  value={editForm.outletType}
                  onChange={e => setEditForm(f => ({ ...f, outletType: e.target.value }))}
                >
                  {OUTLET_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Status</label>
                <select
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm bg-white"
                  value={editForm.status}
                  onChange={e => setEditForm(f => ({ ...f, status: e.target.value }))}
                >
                  {(['ACTIVE', 'NEW', 'INACTIVE', 'SUSPENDED'] as const).map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Route *</label>
                <select
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm bg-white"
                  required
                  value={editForm.routeId}
                  onChange={e => setEditForm(f => ({ ...f, routeId: e.target.value }))}
                >
                  <option value="">Select Route</option>
                  {routes?.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Address</label>
                <input
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm"
                  value={editForm.address}
                  onChange={e => setEditForm(f => ({ ...f, address: e.target.value }))}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Landmark</label>
                <LandmarkPicker
                  value={editForm.landmark}
                  onChange={v => setEditForm(f => ({ ...f, landmark: v?.name ?? '' }))}
                  disabled={updateMutation.isPending}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">GPS Location</label>
                {editingOutlet?.gpsLat && editingOutlet?.gpsLng ? (
                  <a
                    href={`https://www.google.com/maps?q=${editingOutlet.gpsLat},${editingOutlet.gpsLng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-blue-600 hover:underline text-sm font-medium"
                  >
                    <MapPin size={14} />
                    View on Google Maps
                  </a>
                ) : (
                  <p className="text-sm text-gray-400 italic">No GPS recorded for this outlet</p>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-2 border-t border-gray-100">
              {/* Verify — saves all edits and forces status to ACTIVE */}
              <button
                type="button"
                className="w-full py-2.5 bg-green-600 text-white rounded-lg font-medium text-sm hover:bg-green-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                disabled={updateMutation.isPending}
                onClick={() => {
                  if (!editForm.name || !editForm.ownerName || !editForm.phone || !editForm.routeId) {
                    setEditError('Shop name, owner name, phone, and route are required');
                    return;
                  }
                  setEditError('');
                  const payload: any = { ...editForm, status: 'ACTIVE', isVerified: true };
                  if (editForm.gpsLat) payload.gpsLat = parseFloat(editForm.gpsLat); else delete payload.gpsLat;
                  if (editForm.gpsLng) payload.gpsLng = parseFloat(editForm.gpsLng); else delete payload.gpsLng;
                  if (!editForm.landmark) delete payload.landmark;
                  updateMutation.mutate({ id: editingOutlet.id, data: payload });
                }}
              >
                <CheckCircle2 size={16} />
                Verify Outlet
              </button>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-blue-600 text-white rounded-lg font-medium text-sm hover:bg-blue-700 transition-colors disabled:opacity-50"
                  disabled={updateMutation.isPending}
                >
                  {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  className="flex-1 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium text-sm hover:bg-gray-200 transition-colors"
                  onClick={() => { setEditingOutlet(null); setEditError(''); }}
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    )}

    {/* Import Excel Modal — GM and SYSTEM_ADMIN only */}
    {showImport && canImport && (
      <ImportOutletsModal
        routes={routes || []}
        onClose={() => setShowImport(false)}
        onImported={() => {
          qc.invalidateQueries({ queryKey: ['outlets'] });
          setShowImport(false);
        }}
      />
    )}
    </>
  );
}
