import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Search, Store, ChevronRight, Package, Truck,
  Calendar, Filter, X, ChevronDown, ChevronUp, ClipboardCheck, LayoutList,
  TrendingUp, BarChart2,
} from 'lucide-react';
import api from '../../api/client';
import { Outlet, Order, Route } from '../../types';

// ─── Status colour maps ──────────────────────────────────────────────────────
const ORDER_STATUS_COLORS: Record<string, string> = {
  DRAFT:              'bg-gray-100 text-gray-700',
  PENDING_APPROVAL:   'bg-yellow-100 text-yellow-800',
  APPROVED:           'bg-blue-100 text-blue-800',
  IN_PROGRESS:        'bg-indigo-100 text-indigo-800',
  READY_FOR_DELIVERY: 'bg-purple-100 text-purple-800',
  OUT_FOR_DELIVERY:   'bg-orange-100 text-orange-800',
  DELIVERED:          'bg-green-100 text-green-800',
  PARTIALLY_DELIVERED:'bg-teal-100 text-teal-800',
  FAILED:             'bg-red-100 text-red-800',
  CANCELLED:          'bg-gray-100 text-gray-500',
};

const DELIVERY_STATUS_COLORS: Record<string, string> = {
  PENDING:             'bg-yellow-100 text-yellow-800',
  IN_TRANSIT:          'bg-orange-100 text-orange-800',
  DELIVERED:           'bg-green-100 text-green-800',
  PARTIALLY_DELIVERED: 'bg-teal-100 text-teal-800',
  FAILED:              'bg-red-100 text-red-800',
};

function fmtStatus(s: string) {
  return s.replace(/_/g, ' ');
}

function fmtDate(d?: string | null) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ─── Types ────────────────────────────────────────────────────────────────────
interface PaginatedOrders {
  data: Order[];
  total: number;
  page: number;
  limit: number;
}

// ─── Component ───────────────────────────────────────────────────────────────
export default function AdminCustomerOrders() {
  const [activeTab, setActiveTab] = useState<'orders' | 'today'>('orders');

  // customer list filters
  const [search, setSearch]         = useState('');
  const [routeFilter, setRouteFilter] = useState('');

  // order list filters
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFrom, setDateFrom]         = useState('');
  const [dateTo, setDateTo]             = useState('');
  const [ordersPage, setOrdersPage]     = useState(1);

  const [selectedOutlet, setSelectedOutlet] = useState<Outlet | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  // ── Fetch customer list ──────────────────────────────────────────────────
  const { data: outletsData, isLoading: loadingOutlets } = useQuery<{ data: Outlet[]; total: number }>({
    queryKey: ['outlets', search, routeFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (search)      params.set('search', search);
      if (routeFilter) params.set('routeId', routeFilter);
      params.set('limit', '100');
      return (await api.get(`/outlets?${params}`)).data;
    },
  });

  // ── Fetch routes for filter dropdown ────────────────────────────────────
  const { data: routes } = useQuery<Route[]>({
    queryKey: ['routes'],
    queryFn: async () => (await api.get('/routes')).data,
  });

  // ── Fetch orders for selected customer ──────────────────────────────────
  const { data: ordersData, isLoading: loadingOrders } = useQuery<PaginatedOrders>({
    queryKey: ['customer-orders', selectedOutlet?.id, statusFilter, dateFrom, dateTo, ordersPage],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set('outletId', selectedOutlet!.id);
      params.set('page', String(ordersPage));
      params.set('limit', '15');
      if (statusFilter) params.set('status', statusFilter);
      if (dateFrom)     params.set('dateFrom', dateFrom);
      if (dateTo)       params.set('dateTo', dateTo);
      return (await api.get(`/orders?${params}`)).data;
    },
    enabled: !!selectedOutlet,
  });

  // ── Helpers ──────────────────────────────────────────────────────────────
  function selectOutlet(outlet: Outlet) {
    setSelectedOutlet(outlet);
    setOrdersPage(1);
    setStatusFilter('');
    setDateFrom('');
    setDateTo('');
    setExpandedOrderId(null);
  }

  function clearFilters() {
    setStatusFilter('');
    setDateFrom('');
    setDateTo('');
    setOrdersPage(1);
  }

  const totalPages = ordersData ? Math.ceil(ordersData.total / 15) : 1;
  const hasActiveFilters = !!(statusFilter || dateFrom || dateTo);

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="bg-gradient-to-b from-gray-50 to-white p-3 sm:p-6 pb-12">
      <div className="max-w-7xl mx-auto space-y-6">

        {/* Page header */}
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Customer Orders</h1>
          <p className="text-sm text-gray-500 mt-1">
            View ordered and delivered products by customer
          </p>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1 w-fit">
          <button
            onClick={() => setActiveTab('orders')}
            className={`flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeTab === 'orders'
                ? 'bg-white text-teal-700 shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <ClipboardCheck size={15} /> Customer Orders
          </button>
          <button
            onClick={() => setActiveTab('today')}
            className={`flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeTab === 'today'
                ? 'bg-white text-teal-700 shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <TrendingUp size={15} /> Today's Sales
          </button>
        </div>

        {/* Tab content */}
        {activeTab === 'today' ? (
          <TodaySalesTab />
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* ─── LEFT PANEL: Customer list ─────────────────────────────── */}
          <div className="lg:col-span-1 flex flex-col gap-4">

            {/* Search & route filter */}
            <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3 shadow-sm">
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search by name, code, phone…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none"
                />
              </div>
              <select
                value={routeFilter}
                onChange={e => setRouteFilter(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none"
              >
                <option value="">All Routes</option>
                {routes?.map(r => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <p className="text-xs text-gray-400">
                {outletsData?.total ?? 0} customer{outletsData?.total !== 1 ? 's' : ''}
              </p>
            </div>

            {/* Customer list */}
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
              {loadingOutlets ? (
                <div className="flex justify-center py-12">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600" />
                </div>
              ) : !outletsData?.data?.length ? (
                <div className="text-center py-12">
                  <Store size={36} className="mx-auto text-gray-300 mb-2" />
                  <p className="text-sm text-gray-500">No customers found</p>
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 max-h-[60vh] overflow-y-auto">
                  {outletsData.data.map(outlet => (
                    <li key={outlet.id}>
                      <button
                        onClick={() => selectOutlet(outlet)}
                        className={`w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-teal-50 transition-colors ${
                          selectedOutlet?.id === outlet.id ? 'bg-teal-50 border-l-4 border-teal-600' : ''
                        }`}
                      >
                        <div className="w-9 h-9 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center shrink-0 font-bold text-sm">
                          {outlet.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-gray-900 truncate">{outlet.name}</p>
                          <p className="text-xs text-gray-500 truncate">
                            {outlet.outletCode} · {(outlet as any).route?.name ?? 'No route'}
                          </p>
                        </div>
                        <ChevronRight size={16} className="text-gray-400 shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* ─── RIGHT PANEL: Orders & Deliveries ─────────────────────── */}
          <div className="lg:col-span-2 flex flex-col gap-4">

            {!selectedOutlet ? (
              /* Empty state */
              <div className="bg-white border border-gray-200 rounded-xl flex flex-col items-center justify-center py-24 shadow-sm">
                <ClipboardCheck size={48} className="text-gray-200 mb-4" />
                <p className="text-lg font-semibold text-gray-400">Select a customer</p>
                <p className="text-sm text-gray-400 mt-1">Choose a customer from the list to view their orders</p>
              </div>
            ) : (
              <>
                {/* Customer header */}
                <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-4">
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 rounded-full bg-teal-600 text-white flex items-center justify-center shrink-0 font-bold text-lg">
                      {selectedOutlet.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h2 className="text-xl font-bold text-gray-900">{selectedOutlet.name}</h2>
                      <p className="text-sm text-gray-500">
                        {selectedOutlet.outletCode} · {selectedOutlet.ownerName} · {selectedOutlet.phone}
                      </p>
                      {selectedOutlet.address && (
                        <p className="text-xs text-gray-400 mt-1">{selectedOutlet.address}</p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-2xl font-bold text-teal-700">{ordersData?.total ?? '—'}</p>
                      <p className="text-xs text-gray-500">total orders</p>
                    </div>
                  </div>

                  {/* Shelf Count */}
                  <div className="pt-3 border-t border-gray-100">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1">
                      <LayoutList size={13} /> Shelf Count
                    </p>
                    {!selectedOutlet.shelfItems?.length ? (
                      <p className="text-xs text-gray-400 italic">0 Shelf Count</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {selectedOutlet.shelfItems.map((si: any) => (
                          <div
                            key={si.id}
                            className="flex items-center gap-2 px-3 py-1.5 bg-orange-50 border border-orange-200 rounded-lg"
                          >
                            <span className="text-xs text-gray-700 font-medium">
                              {si.product?.name ?? si.product?.sku ?? '—'}
                            </span>
                            <span className="text-xs font-bold text-orange-700 bg-orange-100 px-2 py-0.5 rounded-full">
                              {si.shelfCount}
                            </span>
                            {si.expiryDate && (
                              <span className="text-xs text-gray-400">
                                exp {new Date(si.expiryDate).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Why Not Ordered — stored on the outlet itself */}
                    {(selectedOutlet as any).notOrderedReason && (
                      <div className="mt-2 flex items-center gap-2 px-3 py-2 bg-red-50 border border-red-200 rounded-lg">
                        <span className="text-xs font-semibold text-red-600 uppercase tracking-wide">Why Not Ordered:</span>
                        <span className="text-xs font-medium text-red-800">{(selectedOutlet as any).notOrderedReason}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Filters bar */}
                <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex items-center gap-2 text-sm text-gray-600">
                      <Filter size={15} /> <span className="font-medium">Filters</span>
                    </div>

                    {/* Today quick-filter */}
                    <button
                      onClick={() => {
                        const today = new Date().toISOString().slice(0, 10);
                        const isActive = dateFrom === today && dateTo === today;
                        if (isActive) {
                          setDateFrom('');
                          setDateTo('');
                        } else {
                          setDateFrom(today);
                          setDateTo(today);
                        }
                        setOrdersPage(1);
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg border transition-colors font-medium ${
                        dateFrom === new Date().toISOString().slice(0, 10) &&
                        dateTo   === new Date().toISOString().slice(0, 10)
                          ? 'bg-teal-600 text-white border-teal-600'
                          : 'bg-white text-teal-700 border-teal-300 hover:bg-teal-50'
                      }`}
                    >
                      <Calendar size={14} /> Today
                    </button>

                    {/* Status */}
                    <select
                      value={statusFilter}
                      onChange={e => { setStatusFilter(e.target.value); setOrdersPage(1); }}
                      className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                    >
                      <option value="">All Statuses</option>
                      {Object.keys(ORDER_STATUS_COLORS).map(s => (
                        <option key={s} value={s}>{fmtStatus(s)}</option>
                      ))}
                    </select>

                    {/* Date from */}
                    <div className="flex items-center gap-1 text-sm">
                      <Calendar size={14} className="text-gray-400" />
                      <input
                        type="date"
                        value={dateFrom}
                        onChange={e => { setDateFrom(e.target.value); setOrdersPage(1); }}
                        className="px-3 py-1.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none text-sm"
                      />
                    </div>
                    <span className="text-xs text-gray-400">to</span>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={e => { setDateTo(e.target.value); setOrdersPage(1); }}
                      className="px-3 py-1.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none text-sm"
                    />

                    {hasActiveFilters && (
                      <button
                        onClick={clearFilters}
                        className="flex items-center gap-1 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <X size={14} /> Clear
                      </button>
                    )}
                  </div>
                </div>

                {/* Orders list */}
                {loadingOrders ? (
                  <div className="bg-white border border-gray-200 rounded-xl flex justify-center py-16 shadow-sm">
                    <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-teal-600" />
                  </div>
                ) : !ordersData?.data?.length ? (
                  <div className="bg-white border border-gray-200 rounded-xl flex flex-col items-center py-16 shadow-sm">
                    <Package size={40} className="text-gray-200 mb-3" />
                    <p className="text-gray-500 font-medium">No orders found</p>
                    {hasActiveFilters && (
                      <button onClick={clearFilters} className="mt-2 text-sm text-teal-600 hover:underline">
                        Clear filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {ordersData.data.map(order => (
                      <OrderCard
                        key={order.id}
                        order={order}
                        isExpanded={expandedOrderId === order.id}
                        onToggle={() => setExpandedOrderId(
                          expandedOrderId === order.id ? null : order.id
                        )}
                      />
                    ))}

                    {/* Pagination */}
                    {totalPages > 1 && (
                      <div className="flex items-center justify-between bg-white border border-gray-200 rounded-xl px-5 py-3 shadow-sm">
                        <button
                          disabled={ordersPage === 1}
                          onClick={() => setOrdersPage(p => p - 1)}
                          className="px-4 py-1.5 text-sm border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50"
                        >
                          Previous
                        </button>
                        <span className="text-sm text-gray-500">
                          Page {ordersPage} of {totalPages} · {ordersData.total} orders
                        </span>
                        <button
                          disabled={ordersPage === totalPages}
                          onClick={() => setOrdersPage(p => p + 1)}
                          className="px-4 py-1.5 text-sm border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50"
                        >
                          Next
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        )} {/* end tab content */}
      </div>
    </div>
  );
}

// ─── Today's Sales Tab ────────────────────────────────────────────────────────
function TodaySalesTab() {
  const [dateMode, setDateMode]     = useState<'today' | 'week' | 'custom'>('today');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo]     = useState('');
  const [spFilter, setSpFilter]     = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const today = new Date().toISOString().slice(0, 10);

  // Compute date range
  let dateFrom = today;
  let dateTo   = today;
  if (dateMode === 'week') {
    const now = new Date();
    const start = new Date(now);
    start.setDate(now.getDate() - now.getDay());
    dateFrom = start.toISOString().slice(0, 10);
    dateTo   = today;
  } else if (dateMode === 'custom') {
    dateFrom = customFrom || today;
    dateTo   = customTo   || today;
  }

  const enabled = dateMode !== 'custom' || !!(customFrom && customTo);

  // Fetch all deliveries for the range (status=DELIVERED + PARTIALLY_DELIVERED)
  const { data: deliveredData, isLoading: loadingDelivered } = useQuery<{ data: any[]; total: number }>({
    queryKey: ['sales-delivered', dateFrom, dateTo, spFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set('status', 'DELIVERED');
      params.set('dateFrom', dateFrom);
      params.set('dateTo', dateTo);
      params.set('limit', '500');
      if (spFilter) params.set('salespersonId', spFilter);
      return (await api.get(`/deliveries?${params}`)).data;
    },
    enabled,
  });

  const { data: partialData } = useQuery<{ data: any[]; total: number }>({
    queryKey: ['sales-partial', dateFrom, dateTo, spFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set('status', 'PARTIALLY_DELIVERED');
      params.set('dateFrom', dateFrom);
      params.set('dateTo', dateTo);
      params.set('limit', '500');
      if (spFilter) params.set('salespersonId', spFilter);
      return (await api.get(`/deliveries?${params}`)).data;
    },
    enabled,
  });

  // Fetch salespersons for filter dropdown
  const { data: usersData } = useQuery<any[]>({
    queryKey: ['users-sp'],
    queryFn: async () => (await api.get('/users?role=SALES_PERSON&isActive=true&limit=100')).data,
  });

  const allDeliveries = [
    ...(deliveredData?.data ?? []),
    ...(partialData?.data   ?? []),
  ].sort((a, b) => new Date(b.deliveredAt ?? b.scheduledDate).getTime() - new Date(a.deliveredAt ?? a.scheduledDate).getTime());

  // Summary numbers
  const totalBoxes = allDeliveries.reduce((s, d) => {
    const boxes = d.items?.reduce((si: number, i: any) => si + (i.deliveredBoxes ?? 0), 0)
      ?? d.order?.totalBoxes ?? 0;
    return s + boxes;
  }, 0);

  const totalValue = allDeliveries.reduce((s, d) => s + Number(d.order?.totalValue ?? 0), 0);

  const uniqueSPs = new Set(allDeliveries.map(d => d.salesperson?.name ?? '—')).size;

  const isLoading = loadingDelivered;

  return (
    <div className="space-y-4">

      {/* Date range selector */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 text-sm text-gray-600 mr-1">
            <Calendar size={15} /> <span className="font-medium">Period</span>
          </div>
          {(['today', 'week', 'custom'] as const).map(mode => (
            <button
              key={mode}
              onClick={() => setDateMode(mode)}
              className={`px-3 py-1.5 text-sm rounded-lg border font-medium transition-colors ${
                dateMode === mode
                  ? 'bg-teal-600 text-white border-teal-600'
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
              }`}
            >
              {mode === 'today' ? 'Today' : mode === 'week' ? 'This Week' : 'Custom'}
            </button>
          ))}
          {dateMode === 'custom' && (
            <div className="flex items-center gap-2 flex-wrap">
              <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)}
                className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none" />
              <span className="text-xs text-gray-400">to</span>
              <input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)}
                className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none" />
            </div>
          )}
          {dateMode !== 'custom' && (
            <span className="text-xs text-gray-400 ml-1">
              {dateMode === 'today'
                ? new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
                : `${new Date(dateFrom).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} – ${new Date(dateTo).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`
              }
            </span>
          )}
        </div>

        {/* Salesperson filter */}
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-gray-100">
          <div className="flex items-center gap-2 text-sm text-gray-600">
            <Filter size={15} /> <span className="font-medium">Salesperson</span>
          </div>
          <select
            value={spFilter}
            onChange={e => setSpFilter(e.target.value)}
            className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
          >
            <option value="">All Salespersons</option>
            {usersData?.map((u: any) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
          {spFilter && (
            <button onClick={() => setSpFilter('')}
              className="flex items-center gap-1 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors">
              <X size={14} /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[
          { label: 'Deliveries', value: allDeliveries.length },
          { label: 'Salespersons', value: uniqueSPs },
          { label: 'Total Boxes', value: totalBoxes.toLocaleString() },
          { label: 'Total Value', value: `ETB ${totalValue.toLocaleString()}` },
        ].map(c => (
          <div key={c.label} className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
            <p className="text-xs text-gray-500 uppercase tracking-wide">{c.label}</p>
            <p className="text-2xl font-bold text-teal-700 mt-1">{c.value}</p>
          </div>
        ))}
      </div>

      {/* Deliveries list */}
      {isLoading ? (
        <div className="bg-white border border-gray-200 rounded-xl flex justify-center py-16 shadow-sm">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-teal-600" />
        </div>
      ) : !allDeliveries.length ? (
        <div className="bg-white border border-gray-200 rounded-xl flex flex-col items-center py-16 shadow-sm">
          <BarChart2 size={40} className="text-gray-200 mb-3" />
          <p className="text-gray-500 font-medium">No delivered orders found</p>
          <p className="text-xs text-gray-400 mt-1">Try a different date range</p>
        </div>
      ) : (
        <div className="space-y-3">
          {allDeliveries.map((delivery: any) => {
            const order    = delivery.order;
            const outlet   = order?.outlet;
            const sp       = delivery.salesperson;
            const isExp    = expandedId === delivery.id;
            const deliveredBoxes = delivery.items?.reduce((s: number, i: any) => s + (i.deliveredBoxes ?? 0), 0)
              ?? order?.totalBoxes ?? 0;
            const deliveryValue = Number(order?.totalValue ?? 0);
            const pct = totalValue > 0 ? (deliveryValue / totalValue) * 100 : 0;

            return (
              <div key={delivery.id} className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
                {/* Row header */}
                <button
                  onClick={() => setExpandedId(isExp ? null : delivery.id)}
                  className="w-full text-left px-5 py-4 hover:bg-gray-50 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-gray-900 text-sm">
                          {outlet?.name ?? '—'}
                        </span>
                        <span className="text-xs text-gray-400">{outlet?.outletCode}</span>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium flex items-center gap-1 ${
                          DELIVERY_STATUS_COLORS[delivery.status] ?? 'bg-gray-100 text-gray-600'
                        }`}>
                          <Truck size={11} /> {fmtStatus(delivery.status)}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 mt-1.5 text-xs text-gray-500 flex-wrap">
                        <span className="flex items-center gap-1">
                          <Truck size={11} /> SP: <span className="font-medium text-gray-700">{sp?.name ?? '—'}</span>
                        </span>
                        {delivery.deliveredAt && (
                          <span className="flex items-center gap-1 text-green-600">
                            <Calendar size={11} /> {fmtDate(delivery.deliveredAt)}
                          </span>
                        )}
                        <span>{order?.orderNumber}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right hidden sm:block">
                        <p className="text-sm font-bold text-gray-900">
                          {deliveredBoxes} <span className="font-normal text-gray-500 text-xs">boxes</span>
                        </p>
                        {order?.totalValue != null && (
                          <p className="text-xs text-gray-500">ETB {Number(order.totalValue).toLocaleString()}</p>
                        )}
                      </div>
                      {/* Contribution bar */}
                      <div className="hidden sm:flex flex-col items-end gap-1 w-20">
                        <span className="text-xs font-bold text-teal-700">{pct.toFixed(1)}%</span>
                        <div className="w-full bg-gray-100 rounded-full h-1.5">
                          <div className="bg-teal-500 h-1.5 rounded-full" style={{ width: `${Math.min(pct, 100)}%` }} />
                        </div>
                      </div>
                      {isExp ? <ChevronUp size={18} className="text-gray-400" /> : <ChevronDown size={18} className="text-gray-400" />}
                    </div>
                  </div>
                </button>

                {/* Expanded detail */}
                {isExp && (
                  <div className="border-t border-gray-100 px-5 py-4 bg-gray-50 space-y-4">
                    {/* Delivered items table */}
                    <div>
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1">
                        <Package size={13} /> Delivered Products
                      </p>
                      {!delivery.items?.length ? (
                        <p className="text-xs text-gray-400 italic">No item detail recorded</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="text-xs text-gray-500 border-b border-gray-200">
                                <th className="text-left pb-2 font-medium">Product</th>
                                <th className="text-right pb-2 font-medium">Ordered</th>
                                <th className="text-right pb-2 font-medium">Delivered</th>
                                <th className="text-right pb-2 font-medium">Variance</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                              {delivery.items.map((di: any) => {
                                const variance = di.variance ?? (di.deliveredBoxes - di.originalBoxes);
                                return (
                                  <tr key={di.id}>
                                    <td className="py-2 text-gray-800">
                                      {di.orderItem?.product?.name ?? di.orderItem?.product?.sku ?? '—'}
                                      {di.orderItem?.product?.flavor && (
                                        <span className="ml-1 text-xs text-gray-400">({di.orderItem.product.flavor})</span>
                                      )}
                                    </td>
                                    <td className="py-2 text-right text-gray-500">{di.originalBoxes}</td>
                                    <td className="py-2 text-right font-semibold text-gray-800">{di.deliveredBoxes}</td>
                                    <td className={`py-2 text-right font-medium ${
                                      variance < 0 ? 'text-red-600' : variance > 0 ? 'text-green-600' : 'text-gray-400'
                                    }`}>
                                      {variance > 0 ? `+${variance}` : variance}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Failure reason if any */}
                    {delivery.failureReason && (
                      <div className="p-3 bg-red-50 border border-red-100 rounded-lg text-xs text-red-700">
                        <span className="font-semibold">Failure reason:</span> {fmtStatus(delivery.failureReason)}
                        {delivery.failureNotes && <span> — {delivery.failureNotes}</span>}
                      </div>
                    )}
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

// ─── Order Card (expandable) ──────────────────────────────────────────────────
function OrderCard({ order, isExpanded, onToggle }: {
  order: Order;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const delivery = (order as any).delivery;

  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
      {/* Header row */}
      <button
        onClick={onToggle}
        className="w-full text-left px-5 py-4 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-gray-900 text-sm">{order.orderNumber}</span>
              <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${ORDER_STATUS_COLORS[order.status] ?? 'bg-gray-100 text-gray-600'}`}>
                {fmtStatus(order.status)}
              </span>
              {delivery && (
                <span className={`px-2 py-0.5 rounded-full text-xs font-medium flex items-center gap-1 ${DELIVERY_STATUS_COLORS[delivery.status] ?? 'bg-gray-100 text-gray-600'}`}>
                  <Truck size={11} />
                  {fmtStatus(delivery.status)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-4 mt-1.5 text-xs text-gray-500 flex-wrap">
              <span className="flex items-center gap-1">
                <Calendar size={11} />
                Ordered: {fmtDate(order.orderDate)}
              </span>
              {delivery?.deliveredAt && (
                <span className="flex items-center gap-1 text-green-600">
                  <Truck size={11} />
                  Delivered: {fmtDate(delivery.deliveredAt)}
                </span>
              )}
              {order.orderBooker && (
                <span>OB: {(order as any).orderBooker?.name ?? '—'}</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right hidden sm:block">
              <p className="text-sm font-bold text-gray-900">
                {order.totalBoxes ?? 0} <span className="font-normal text-gray-500 text-xs">boxes</span>
              </p>
              {order.totalValue != null && (
                <p className="text-xs text-gray-500">
                  ETB {Number(order.totalValue).toLocaleString()}
                </p>
              )}
            </div>
            {isExpanded
              ? <ChevronUp size={18} className="text-gray-400" />
              : <ChevronDown size={18} className="text-gray-400" />
            }
          </div>
        </div>
      </button>

      {/* Expanded: product lines */}
      {isExpanded && (
        <div className="border-t border-gray-100 px-5 py-4 space-y-4 bg-gray-50">

          {/* Ordered products */}
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1">
              <Package size={13} /> Ordered Products
            </p>
            {!(order as any).items?.length ? (
              <p className="text-xs text-gray-400 italic">No items</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-gray-500 border-b border-gray-200">
                      <th className="text-left pb-2 font-medium">Product</th>
                      <th className="text-right pb-2 font-medium">Ordered Boxes</th>
                      <th className="text-right pb-2 font-medium">Unit Price</th>
                      <th className="text-right pb-2 font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {(order as any).items.map((item: any) => (
                      <tr key={item.id}>
                        <td className="py-2 text-gray-800">
                          {item.product?.name ?? item.product?.sku ?? '—'}
                          {item.product?.flavor && (
                            <span className="ml-1 text-xs text-gray-400">({item.product.flavor})</span>
                          )}
                        </td>
                        <td className="py-2 text-right text-gray-700">{item.qtyBoxes}</td>
                        <td className="py-2 text-right text-gray-500">
                          {item.unitPrice != null ? `ETB ${Number(item.unitPrice).toLocaleString()}` : '—'}
                        </td>
                        <td className="py-2 text-right font-medium text-gray-800">
                          {item.totalPrice != null ? `ETB ${Number(item.totalPrice).toLocaleString()}` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Delivered products (if delivery exists) */}
          {delivery && (
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1">
                <Truck size={13} /> Delivered Products
              </p>
              {!delivery.items?.length ? (
                <p className="text-xs text-gray-400 italic">No delivery items recorded</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-gray-500 border-b border-gray-200">
                        <th className="text-left pb-2 font-medium">Product</th>
                        <th className="text-right pb-2 font-medium">Ordered</th>
                        <th className="text-right pb-2 font-medium">Delivered</th>
                        <th className="text-right pb-2 font-medium">Variance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {delivery.items.map((di: any) => {
                        const variance = di.variance ?? (di.deliveredBoxes - di.originalBoxes);
                        return (
                          <tr key={di.id}>
                            <td className="py-2 text-gray-800">
                              {di.orderItem?.product?.name ?? di.orderItem?.product?.sku ?? '—'}
                              {di.orderItem?.product?.flavor && (
                                <span className="ml-1 text-xs text-gray-400">
                                  ({di.orderItem.product.flavor})
                                </span>
                              )}
                            </td>
                            <td className="py-2 text-right text-gray-500">{di.originalBoxes}</td>
                            <td className="py-2 text-right font-semibold text-gray-800">{di.deliveredBoxes}</td>
                            <td className={`py-2 text-right font-medium ${
                              variance < 0 ? 'text-red-600' : variance > 0 ? 'text-green-600' : 'text-gray-400'
                            }`}>
                              {variance > 0 ? `+${variance}` : variance}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Failure info */}
              {delivery.failureReason && (
                <div className="mt-3 p-3 bg-red-50 border border-red-100 rounded-lg text-xs text-red-700">
                  <span className="font-semibold">Failure reason:</span> {fmtStatus(delivery.failureReason)}
                  {delivery.failureNotes && <span> — {delivery.failureNotes}</span>}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
