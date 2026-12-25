import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import ExcelJS from 'exceljs';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Calendar, TrendingUp, Truck, Package, AlertTriangle, Store, Download, Filter, RefreshCw, MapPin } from 'lucide-react';
import api from '../../api/client';
import { format, startOfMonth, endOfMonth } from 'date-fns';

type ReportTab = 'sales' | 'delivery' | 'sku' | 'routes' | 'monthly' | 'failed' | 'shop-export';

interface Product { id: string; name: string; sku: string; flavor?: string; }
interface SalesPerson { id: string; name: string; employeeCode: string; }

// ─── Shop Export Types & Helpers ─────────────────────────────────────────────

interface ExportRow {
  // Identity
  outletCode: string;
  name: string;
  ownerName: string;
  phone: string;
  outletType: string;
  priceTier: string;
  status: string;
  route: string;
  territory: string;
  landmark: string;
  address: string;
  gpsLat: number | string;
  gpsLng: number | string;
  mapsLink: string;
  // Registration
  registeredBy: string;
  registeredAt: string;
  // Visit summary
  totalVisits: number;
  productiveVisits: number;
  productiveRate: string;
  firstVisitDate: string;
  lastVisitedBy: string;
  avgDaysBetweenVisits: string;
  // Order detail
  totalOrders: number;
  ordersDelivered: number;
  ordersFailed: number;
  ordersPending: number;
  fulfillmentRate: string;
  totalOrderValue: string;
  avgOrderValue: string;
  avgBoxesPerOrder: string;
  productsOrdered: string;
  orderReason: string;
  failureReason: string;
  // Activity health
  lastOrderDate: string;
  lastVisitDate: string;
  daysSinceLastOrder: number | string;
  daysSinceLastVisit: number | string;
  outletAgeDays: number;
}

interface Route { id: string; name: string; }
interface SPUser { id: string; name: string; employeeCode: string; role: string; }

const STATUS_COLORS: Record<string, string> = {
  ACTIVE:    'bg-green-100 text-green-800',
  NEW:       'bg-blue-100 text-blue-800',
  INACTIVE:  'bg-gray-100 text-gray-800',
  SUSPENDED: 'bg-red-100 text-red-800',
};

const FAILURE_LABELS: Record<string, string> = {
  OUTLET_CLOSED:        'Outlet Closed',
  CUSTOMER_UNAVAILABLE: 'Customer Unavailable',
  CUSTOMER_CANCELLED:   'Customer Cancelled',
  INSUFFICIENT_CASH:    'Insufficient Cash',
  WRONG_LOCATION:       'Wrong Location',
  PRODUCT_UNAVAILABLE:  'Product Unavailable',
  PRICE_ISSUE:          'Price Issue',
  CUSTOMER_REFUSED:     'Customer Refused',
  ROUTE_PROBLEM:        'Route Problem',
  OTHER:                'Other',
};

function today(): string { return new Date().toISOString().slice(0, 10); }
function monthStart(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export default function ReportsPage() {
  const [tab, setTab] = useState<ReportTab>('sales');
  const [startDate, setStartDate] = useState(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [endDate, setEndDate] = useState(format(endOfMonth(new Date()), 'yyyy-MM-dd'));

  // ── Sales tab filters ────────────────────────────────────────────────────
  const [salesSpId, setSalesSpId]               = useState('');
  const [salesProductId, setSalesProductId]     = useState('');
  const [salesOutletId, setSalesOutletId]       = useState('');
  const [outletSearch, setOutletSearch]         = useState('');
  const [outletSearchInput, setOutletSearchInput] = useState('');

  // ── Shop Export state ────────────────────────────────────────────────────
  const [seFromDate, setSeFromDate]           = useState(monthStart());
  const [seToDate, setSeToDate]               = useState(today());
  const [seRouteId, setSeRouteId]             = useState('');
  const [seSpId, setSeSpId]                   = useState('');
  const [seOutletType, setSeOutletType]       = useState('');
  const [seStatus, setSeStatus]               = useState('');
  const [seExporting, setSeExporting]         = useState(false);
  const [sePreviewEnabled, setSePreviewEnabled] = useState(false);

  const { data: salesReport } = useQuery({
    queryKey: ['report-sales', startDate, endDate, salesSpId, salesProductId, salesOutletId],
    queryFn: async () => {
      const params = new URLSearchParams({ startDate, endDate });
      if (salesSpId)      params.set('salespersonId', salesSpId);
      if (salesProductId) params.set('productId', salesProductId);
      if (salesOutletId)  params.set('outletId', salesOutletId);
      return (await api.get(`/reports/daily-sales?${params}`)).data;
    },
    enabled: tab === 'sales',
  });

  const { data: salesPersonsData } = useQuery<{ data: SalesPerson[] }>({
    queryKey: ['users-salespeople'],
    queryFn: () => api.get('/users', { params: { role: 'SALES_PERSON', isActive: true, limit: 200 } }).then(r => r.data),
    enabled: tab === 'sales',
  });

  const { data: productsData } = useQuery<{ data: Product[] } | Product[]>({
    queryKey: ['products-list'],
    queryFn: () => api.get('/products', { params: { limit: 500 } }).then(r => r.data),
    enabled: tab === 'sales',
  });

  const { data: outletSearchData } = useQuery<{ data: { id: string; name: string; outletCode: string }[] }>({
    queryKey: ['outlets-search', outletSearch],
    queryFn: () => api.get('/outlets', { params: { search: outletSearch, limit: 20 } }).then(r => r.data),
    enabled: tab === 'sales' && outletSearch.length >= 2,
  });

  const salesPersons: SalesPerson[] = (salesPersonsData as any)?.data ?? (Array.isArray(salesPersonsData) ? salesPersonsData : []);
  const products: Product[] = (productsData as any)?.data ?? (Array.isArray(productsData) ? productsData : []);
  const outletSuggestions = outletSearchData?.data ?? [];

  const { data: deliveryReport } = useQuery({
    queryKey: ['report-delivery', startDate, endDate],
    queryFn: async () => (await api.get(`/reports/delivery?startDate=${startDate}&endDate=${endDate}`)).data,
    enabled: tab === 'delivery',
  });

  const { data: skuReport } = useQuery({
    queryKey: ['report-sku', startDate, endDate],
    queryFn: async () => (await api.get(`/reports/sku-performance?startDate=${startDate}&endDate=${endDate}`)).data,
    enabled: tab === 'sku',
  });

  const { data: routeReport } = useQuery({
    queryKey: ['report-routes', startDate, endDate],
    queryFn: async () => (await api.get(`/reports/route-performance?startDate=${startDate}&endDate=${endDate}`)).data,
    enabled: tab === 'routes',
  });

  const { data: monthlyReport } = useQuery({
    queryKey: ['report-monthly'],
    queryFn: async () => (await api.get(`/reports/monthly-sales?year=${new Date().getFullYear()}`)).data,
    enabled: tab === 'monthly',
  });

  const { data: failedReport } = useQuery({
    queryKey: ['report-failed', startDate, endDate],
    queryFn: async () => (await api.get(`/reports/failed-deliveries?startDate=${startDate}&endDate=${endDate}`)).data,
    enabled: tab === 'failed',
  });

  // ── Shop Export queries ───────────────────────────────────────────────────
  const { data: routesData } = useQuery<{ data: Route[] }>({
    queryKey: ['routes-list'],
    queryFn:  () => api.get('/routes').then(r => r.data),
    enabled: tab === 'shop-export',
  });

  const { data: usersData } = useQuery<{ data: SPUser[] }>({
    queryKey: ['users-sp-ob'],
    queryFn:  () => api.get('/users', { params: { role: 'SALES_PERSON', isActive: true, limit: 200 } }).then(r => r.data),
    enabled: tab === 'shop-export',
  });

  const seRoutes  = routesData?.data  ?? (Array.isArray(routesData)  ? (routesData  as unknown as Route[])  : []);
  const seUsers   = usersData?.data   ?? (Array.isArray(usersData)   ? (usersData   as unknown as SPUser[]) : []);

  const seExportParams = {
    ...(seFromDate   && { fromDate:    seFromDate }),
    ...(seToDate     && { toDate:      seToDate }),
    ...(seRouteId    && { routeId:     seRouteId }),
    ...(seSpId       && { spId:        seSpId }),
    ...(seOutletType && { outletType:  seOutletType }),
    ...(seStatus     && { status:      seStatus }),
  };

  const { data: sePreviewData, isFetching: seIsFetching, refetch: seRefetch } =
    useQuery<{ data: ExportRow[]; total: number }>({
      queryKey: ['shop-export-preview', seFromDate, seToDate, seRouteId, seSpId, seOutletType, seStatus],
      queryFn:  () => api.get('/outlets/export', { params: seExportParams }).then(r => r.data),
      enabled:  sePreviewEnabled && tab === 'shop-export',
    });

  const seRows: ExportRow[] = sePreviewData?.data ?? [];

  async function handleShopExport() {
    setSeExporting(true);
    try {
      const res = await api.get('/outlets/export', { params: seExportParams });
      const exportRows: ExportRow[] = res.data?.data ?? [];
      if (exportRows.length === 0) { alert('No data found for the selected filters.'); return; }

      const wb = new ExcelJS.Workbook();
      wb.creator = 'Stika DMS';
      wb.created = new Date();

      // ── Shared style helpers ──────────────────────────────────────────
      type ARGB = string;
      const STATUS_FILLS: Record<string, ARGB> = {
        ACTIVE: 'FFD1FAE5', NEW: 'FFDBEAFE', INACTIVE: 'FFF3F4F6', SUSPENDED: 'FFFEE2E2',
      };
      const STATUS_FONTS: Record<string, ARGB> = {
        ACTIVE: 'FF065F46', NEW: 'FF1E3A8A', INACTIVE: 'FF374151', SUSPENDED: 'FF991B1B',
      };
      const TIER_FILLS: Record<string, ARGB> = { WHOLESALE: 'FFF3E8FF', RETAIL: 'FFDBEAFE' };
      const TIER_FONTS: Record<string, ARGB> = { WHOLESALE: 'FF6B21A8', RETAIL: 'FF1E3A8A' };

      function applyHeader(row: ExcelJS.Row, bgArgb: ARGB) {
        row.height = 26;
        row.eachCell(cell => {
          cell.font      = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
          cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
          cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: false };
          cell.border    = { bottom: { style: 'medium', color: { argb: 'FFCCCCCC' } } };
        });
      }

      function applyRow(row: ExcelJS.Row, idx: number) {
        row.height = 17;
        const bg = idx % 2 === 0 ? 'FFF0F4F8' : 'FFFFFFFF';
        row.eachCell({ includeEmpty: true }, cell => {
          cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
          cell.font      = { size: 9 };
          cell.alignment = { vertical: 'middle' };
          cell.border    = { bottom: { style: 'hair', color: { argb: 'FFE5E7EB' } } };
        });
      }

      function badge(cell: ExcelJS.Cell, bg: ARGB, fg: ARGB) {
        cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.font      = { size: 9, bold: true, color: { argb: fg } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }

      function freeze(ws: ExcelJS.Worksheet, cols: number) {
        ws.views        = [{ state: 'frozen', xSplit: 0, ySplit: 1, activeCell: 'A2' }];
        ws.autoFilter   = { from: { row: 1, column: 1 }, to: { row: 1, column: cols } };
      }

      // ── Sheet 1: Directory ────────────────────────────────────────────
      const ws1 = wb.addWorksheet('1. Directory');
      ws1.columns = [
        { header: 'Outlet Code',    key: 'outletCode',   width: 14 },
        { header: 'Shop Name',      key: 'name',         width: 28 },
        { header: 'Owner Name',     key: 'ownerName',    width: 20 },
        { header: 'Phone',          key: 'phone',        width: 14 },
        { header: 'Outlet Type',    key: 'outletType',   width: 14 },
        { header: 'Price Tier',     key: 'priceTier',    width: 12 },
        { header: 'Status',         key: 'status',       width: 12 },
        { header: 'Route',          key: 'route',        width: 18 },
        { header: 'Territory',      key: 'territory',    width: 16 },
        { header: 'Landmark',       key: 'landmark',     width: 18 },
        { header: 'Address',        key: 'address',      width: 26 },
        { header: 'GPS Lat',        key: 'gpsLat',       width: 12 },
        { header: 'GPS Lng',        key: 'gpsLng',       width: 12 },
        { header: 'Google Maps',    key: 'mapsLink',     width: 16 },
        { header: 'Registered By',  key: 'registeredBy', width: 32 },
        { header: 'Reg. Date',      key: 'registeredAt', width: 14 },
        { header: 'Age (Days)',     key: 'ageDays',      width: 12 },
      ];
      applyHeader(ws1.getRow(1), 'FF1E3A5F');
      exportRows.forEach((r, i) => {
        const row = ws1.addRow({
          outletCode: r.outletCode, name: r.name, ownerName: r.ownerName, phone: r.phone,
          outletType: r.outletType, priceTier: r.priceTier, status: r.status,
          route: r.route, territory: r.territory, landmark: r.landmark, address: r.address,
          gpsLat: r.gpsLat, gpsLng: r.gpsLng,
          mapsLink: r.mapsLink ? { text: '📍 Map', hyperlink: r.mapsLink } : '—',
          registeredBy: r.registeredBy, registeredAt: r.registeredAt, ageDays: r.outletAgeDays,
        });
        applyRow(row, i);
        if (STATUS_FILLS[r.status])   badge(row.getCell('status'),    STATUS_FILLS[r.status],  STATUS_FONTS[r.status]);
        if (TIER_FILLS[r.priceTier])  badge(row.getCell('priceTier'), TIER_FILLS[r.priceTier], TIER_FONTS[r.priceTier]);
        if (r.mapsLink) {
          const c = row.getCell('mapsLink');
          c.font = { size: 9, color: { argb: 'FF0D6EFD' }, underline: true };
        }
      });
      freeze(ws1, 17);

      // ── Sheet 2: Visit Activity ───────────────────────────────────────
      const ws2 = wb.addWorksheet('2. Visit Activity');
      ws2.columns = [
        { header: 'Outlet Code',           key: 'outletCode',           width: 14 },
        { header: 'Shop Name',             key: 'name',                 width: 28 },
        { header: 'Route',                 key: 'route',                width: 18 },
        { header: 'Total Visits',          key: 'totalVisits',          width: 14 },
        { header: 'Productive Visits',     key: 'productiveVisits',     width: 18 },
        { header: 'Productive Rate (%)',   key: 'productiveRate',       width: 18 },
        { header: 'First Visit',           key: 'firstVisitDate',       width: 14 },
        { header: 'Last Visit',            key: 'lastVisitDate',        width: 14 },
        { header: 'Last Visited By',       key: 'lastVisitedBy',        width: 28 },
        { header: 'Avg Days/Visit',        key: 'avgDays',              width: 16 },
        { header: 'Days Since Last Visit', key: 'daysSinceLastVisit',   width: 20 },
      ];
      applyHeader(ws2.getRow(1), 'FF145A32');
      exportRows.forEach((r, i) => {
        const row = ws2.addRow({
          outletCode: r.outletCode, name: r.name, route: r.route,
          totalVisits: r.totalVisits, productiveVisits: r.productiveVisits,
          productiveRate: r.productiveRate,
          firstVisitDate: r.firstVisitDate, lastVisitDate: r.lastVisitDate,
          lastVisitedBy: r.lastVisitedBy, avgDays: r.avgDaysBetweenVisits,
          daysSinceLastVisit: r.daysSinceLastVisit,
        });
        applyRow(row, i);
        const pr = parseFloat(r.productiveRate);
        badge(row.getCell('productiveRate'), pr >= 50 ? 'FFD1FAE5' : 'FFFEF3C7', pr >= 50 ? 'FF065F46' : 'FF92400E');
        const dslv = Number(r.daysSinceLastVisit);
        if (!isNaN(dslv) && r.daysSinceLastVisit !== '')
          badge(row.getCell('daysSinceLastVisit'), dslv > 14 ? 'FFFEE2E2' : 'FFD1FAE5', dslv > 14 ? 'FF991B1B' : 'FF065F46');
      });
      freeze(ws2, 11);

      // ── Sheet 3: Orders & Sales ───────────────────────────────────────
      const ws3 = wb.addWorksheet('3. Orders & Sales');
      ws3.columns = [
        { header: 'Outlet Code',           key: 'outletCode',       width: 14 },
        { header: 'Shop Name',             key: 'name',             width: 28 },
        { header: 'Route',                 key: 'route',            width: 18 },
        { header: 'Outlet Type',           key: 'outletType',       width: 14 },
        { header: 'Price Tier',            key: 'priceTier',        width: 12 },
        { header: 'Total Orders',          key: 'totalOrders',      width: 14 },
        { header: 'Delivered',             key: 'delivered',        width: 12 },
        { header: 'Failed',                key: 'failed',           width: 10 },
        { header: 'Pending',               key: 'pending',          width: 10 },
        { header: 'Fulfillment (%)',        key: 'fulfillment',      width: 16 },
        { header: 'Total Value (ETB)',      key: 'totalValue',       width: 18 },
        { header: 'Avg Value (ETB)',        key: 'avgValue',         width: 16 },
        { header: 'Avg Boxes/Order',        key: 'avgBoxes',         width: 16 },
        { header: 'Products Ordered',       key: 'products',         width: 52 },
        { header: 'No-Order Reason',        key: 'orderReason',      width: 34 },
        { header: 'Failure Reason',         key: 'failureReason',    width: 28 },
        { header: 'Last Order Date',        key: 'lastOrderDate',    width: 16 },
        { header: 'Days Since Last Order',  key: 'daysSinceOrder',   width: 20 },
      ];
      applyHeader(ws3.getRow(1), 'FF7B341E');
      exportRows.forEach((r, i) => {
        const row = ws3.addRow({
          outletCode: r.outletCode, name: r.name, route: r.route,
          outletType: r.outletType, priceTier: r.priceTier,
          totalOrders: r.totalOrders, delivered: r.ordersDelivered,
          failed: r.ordersFailed, pending: r.ordersPending,
          fulfillment: r.fulfillmentRate,
          totalValue: r.totalOrderValue, avgValue: r.avgOrderValue, avgBoxes: r.avgBoxesPerOrder,
          products: r.productsOrdered, orderReason: r.orderReason,
          failureReason: r.failureReason ? (FAILURE_LABELS[r.failureReason] ?? r.failureReason) : '',
          lastOrderDate: r.lastOrderDate, daysSinceOrder: r.daysSinceLastOrder,
        });
        applyRow(row, i);
        if (TIER_FILLS[r.priceTier]) badge(row.getCell('priceTier'), TIER_FILLS[r.priceTier], TIER_FONTS[r.priceTier]);
        badge(row.getCell('delivered'), 'FFD1FAE5', 'FF065F46');
        if (r.ordersFailed > 0)  badge(row.getCell('failed'),  'FFFEE2E2', 'FF991B1B');
        if (r.ordersPending > 0) badge(row.getCell('pending'), 'FFFEF3C7', 'FF92400E');
        const fr = parseFloat(r.fulfillmentRate);
        badge(row.getCell('fulfillment'), fr >= 80 ? 'FFD1FAE5' : 'FFFEE2E2', fr >= 80 ? 'FF065F46' : 'FF991B1B');
        const dslo = Number(r.daysSinceLastOrder);
        if (!isNaN(dslo) && r.daysSinceLastOrder !== '')
          badge(row.getCell('daysSinceOrder'), dslo > 30 ? 'FFFEE2E2' : 'FFD1FAE5', dslo > 30 ? 'FF991B1B' : 'FF065F46');
      });
      freeze(ws3, 18);

      // ── Sheet 4: Health Flags ─────────────────────────────────────────
      const ws4 = wb.addWorksheet('4. Health Flags');
      ws4.columns = [
        { header: 'Outlet Code',           key: 'outletCode',   width: 14 },
        { header: 'Shop Name',             key: 'name',         width: 28 },
        { header: 'Route',                 key: 'route',        width: 18 },
        { header: 'Status',                key: 'status',       width: 12 },
        { header: 'Age (Days)',            key: 'ageDays',      width: 14 },
        { header: 'Last Order Date',       key: 'lastOrder',    width: 16 },
        { header: 'Days Since Order',      key: 'dslo',         width: 18 },
        { header: 'Last Visit Date',       key: 'lastVisit',    width: 16 },
        { header: 'Days Since Visit',      key: 'dslv',         width: 18 },
        { header: 'Total Orders',          key: 'totalOrders',  width: 14 },
        { header: 'Fulfillment (%)',        key: 'fulfillment',  width: 16 },
        { header: 'Total Visits',          key: 'totalVisits',  width: 14 },
        { header: 'Productive Rate (%)',   key: 'prodRate',     width: 18 },
      ];
      applyHeader(ws4.getRow(1), 'FF4A235A');
      exportRows.forEach((r, i) => {
        const row = ws4.addRow({
          outletCode: r.outletCode, name: r.name, route: r.route, status: r.status,
          ageDays: r.outletAgeDays,
          lastOrder: r.lastOrderDate, dslo: r.daysSinceLastOrder,
          lastVisit: r.lastVisitDate, dslv: r.daysSinceLastVisit,
          totalOrders: r.totalOrders, fulfillment: r.fulfillmentRate,
          totalVisits: r.totalVisits, prodRate: r.productiveRate,
        });
        applyRow(row, i);
        if (STATUS_FILLS[r.status]) badge(row.getCell('status'), STATUS_FILLS[r.status], STATUS_FONTS[r.status]);
        const dslo = Number(r.daysSinceLastOrder);
        if (!isNaN(dslo) && r.daysSinceLastOrder !== '')
          badge(row.getCell('dslo'), dslo > 30 ? 'FFFEE2E2' : 'FFD1FAE5', dslo > 30 ? 'FF991B1B' : 'FF065F46');
        const dslv = Number(r.daysSinceLastVisit);
        if (!isNaN(dslv) && r.daysSinceLastVisit !== '')
          badge(row.getCell('dslv'), dslv > 14 ? 'FFFEE2E2' : 'FFD1FAE5', dslv > 14 ? 'FF991B1B' : 'FF065F46');
        const fr = parseFloat(r.fulfillmentRate);
        badge(row.getCell('fulfillment'), fr >= 80 ? 'FFD1FAE5' : 'FFFEE2E2', fr >= 80 ? 'FF065F46' : 'FF991B1B');
        const pr = parseFloat(r.productiveRate);
        badge(row.getCell('prodRate'), pr >= 50 ? 'FFD1FAE5' : 'FFFEF3C7', pr >= 50 ? 'FF065F46' : 'FF92400E');
      });
      freeze(ws4, 13);

      // ── Sheets 5 & 6: Attendance ──────────────────────────────────────
      // Use the same registration date range for attendance so the GM gets
      // attendance for every day covered by the shop export in one file.
      const attStartDate = seFromDate || new Date().toISOString().slice(0, 10);
      const attEndDate   = seToDate   || new Date().toISOString().slice(0, 10);
      let attDays: { date: string; records: any[] }[] = [];
      let attError = '';
      try {
        const attRes = await api.get('/attendance', {
          params: { startDate: attStartDate, endDate: attEndDate, role: 'ALL' },
        });
        // Response is AttendanceDayResult[] when range params are used
        attDays = Array.isArray(attRes.data) ? attRes.data : [];
      } catch (err: any) {
        attError = err?.response?.data?.error || err?.message || 'Failed to load attendance';
      }

      // Flatten all records across all days for sheet 5 (summary per person per day)
      const allSummaryRows: any[] = [];
      const allTimelineRows: any[] = [];

      for (const day of attDays) {
        for (const rec of day.records) {
          const ci  = rec.attendanceIn  ? new Date(rec.attendanceIn)  : null;
          const co  = rec.attendanceOut ? new Date(rec.attendanceOut) : null;
          const hrs = ci && co ? ((co.getTime() - ci.getTime()) / 3600000).toFixed(2) : '';
          const pv  = rec.visitGaps ? rec.visitGaps.filter((v: any) => v.isProductive).length : 0;
          allSummaryRows.push({
            code: rec.employeeCode, name: rec.name, role: rec.role,
            date: day.date,
            checkIn:  ci ? ci.toLocaleTimeString() : '—',
            checkOut: co ? co.toLocaleTimeString() : '—',
            hours: hrs, visits: rec.totalVisits, productive: pv, cash: rec.dailyCash ?? '',
          });

          if (rec.visitGaps?.length) {
            rec.visitGaps.forEach((gap: any, idx: number) => {
              const arrivedAt = gap.arrivedAt ? new Date(gap.arrivedAt) : null;
              const gapMin    = gap.gapFromPreviousMs != null ? (gap.gapFromPreviousMs / 60000).toFixed(1) : '';
              const skus      = gap.skus ? gap.skus.map((s: any) => `${s.productName} (${s.sku}) x${s.qtyBoxes}`).join(', ') : '';
              allTimelineRows.push({
                code: rec.employeeCode, name: rec.name, role: rec.role,
                date: day.date,
                stop: idx + 1, outletCode: gap.outletCode, outletName: gap.outletName,
                arrivedAt: arrivedAt ? arrivedAt.toLocaleTimeString() : '',
                gapMin, productive: gap.isProductive != null ? (gap.isProductive ? 'Yes' : 'No') : '', skus,
              });
            });
          }
        }
      }

      // Sheet 5 — Attendance Summary
      const ws5 = wb.addWorksheet('5. Attendance Summary');
      if (attError || allSummaryRows.length === 0) {
        ws5.columns = [{ header: 'Note', key: 'note', width: 70 }];
        applyHeader(ws5.getRow(1), 'FF6B7280');
        ws5.addRow({
          note: attError
            ? `Could not load attendance for ${attStartDate} → ${attEndDate}: ${attError}`
            : `No attendance records found for ${attStartDate} → ${attEndDate}. Field staff may not have any visits recorded yet.`,
        });
      } else {
        ws5.columns = [
          { header: 'Employee Code',        key: 'code',       width: 16 },
          { header: 'Name',                 key: 'name',       width: 24 },
          { header: 'Role',                 key: 'role',       width: 16 },
          { header: 'Date',                 key: 'date',       width: 12 },
          { header: 'Check-In',             key: 'checkIn',    width: 12 },
          { header: 'Check-Out',            key: 'checkOut',   width: 12 },
          { header: 'Working Hours',        key: 'hours',      width: 16 },
          { header: 'Total Visits',         key: 'visits',     width: 14 },
          { header: 'Productive Visits',    key: 'productive', width: 18 },
          { header: 'Cash Collected (ETB)', key: 'cash',       width: 20 },
        ];
        applyHeader(ws5.getRow(1), 'FF1A3A5C');
        allSummaryRows.forEach((r: any, i: number) => {
          const row = ws5.addRow(r);
          applyRow(row, i);
          const h = parseFloat(r.hours);
          if (!isNaN(h)) badge(row.getCell('hours'),
            h >= 8 ? 'FFD1FAE5' : h >= 4 ? 'FFFEF3C7' : 'FFFEE2E2',
            h >= 8 ? 'FF065F46' : h >= 4 ? 'FF92400E' : 'FF991B1B');
          if (r.cash) {
            row.getCell('cash').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };
            row.getCell('cash').font = { size: 9, bold: true, color: { argb: 'FF0369A1' } };
          }
        });
        freeze(ws5, 10);
      }

      // Sheet 6 — Visit Timeline
      const ws6 = wb.addWorksheet('6. Visit Timeline');
      if (allTimelineRows.length === 0) {
        ws6.columns = [{ header: 'Note', key: 'note', width: 70 }];
        applyHeader(ws6.getRow(1), 'FF6B7280');
        ws6.addRow({
          note: attError
            ? `Could not load visit timeline for ${attStartDate} → ${attEndDate}: ${attError}`
            : `No visit timeline entries for ${attStartDate} → ${attEndDate}.`,
        });
      } else {
        ws6.columns = [
          { header: 'Employee Code', key: 'code',       width: 16 },
          { header: 'Name',          key: 'name',       width: 24 },
          { header: 'Role',          key: 'role',       width: 16 },
          { header: 'Date',          key: 'date',       width: 12 },
          { header: 'Stop #',        key: 'stop',       width:  8 },
          { header: 'Outlet Code',   key: 'outletCode', width: 14 },
          { header: 'Outlet Name',   key: 'outletName', width: 28 },
          { header: 'Arrived At',    key: 'arrivedAt',  width: 12 },
          { header: 'Gap (min)',     key: 'gapMin',     width: 12 },
          { header: 'Productive',    key: 'productive', width: 12 },
          { header: 'SKUs Sold',     key: 'skus',       width: 52 },
        ];
        applyHeader(ws6.getRow(1), 'FF1A3A5C');
        allTimelineRows.forEach((r: any, i: number) => {
          const row = ws6.addRow(r);
          applyRow(row, i);
          if (r.productive === 'Yes') badge(row.getCell('productive'), 'FFD1FAE5', 'FF065F46');
          else if (r.productive === 'No') badge(row.getCell('productive'), 'FFFEE2E2', 'FF991B1B');
          const gm = parseFloat(r.gapMin);
          if (!isNaN(gm) && gm > 60) badge(row.getCell('gapMin'), 'FFFEF3C7', 'FF92400E');
        });
        freeze(ws6, 11);
      }

      // ── Write & download ──────────────────────────────────────────────
      const buffer = await wb.xlsx.writeBuffer();
      const blob   = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url    = URL.createObjectURL(blob);
      const a      = document.createElement('a');
      a.href       = url;
      a.download   = `Registered_Shops_${seFromDate || 'all'}_to_${seToDate || 'all'}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setSeExporting(false);
    }
  }

  const tabs: { id: ReportTab; label: string; icon: React.ReactNode }[] = [
    { id: 'sales', label: 'Sales', icon: <TrendingUp size={14} /> },
    { id: 'delivery', label: 'Delivery', icon: <Truck size={14} /> },
    { id: 'sku', label: 'SKU', icon: <Package size={14} /> },
    { id: 'routes', label: 'Routes', icon: <TrendingUp size={14} /> },
    { id: 'monthly', label: 'Monthly', icon: <Calendar size={14} /> },
    { id: 'failed', label: 'Failed', icon: <AlertTriangle size={14} /> },
    { id: 'shop-export', label: 'Shop Export', icon: <Store size={14} /> },
  ];

  return (
    <div className="p-3 sm:p-6 space-y-4 sm:space-y-5 max-w-6xl mx-auto">
      {/* Header */}
      <div>
        <h1>Reports</h1>
        <p className="text-sm text-gray-500 mt-0.5">Analytics and operational reports</p>
      </div>

      {/* Date Range — stacks on mobile, row on sm+ */}
      <div className="grid grid-cols-2 sm:flex sm:flex-row gap-2 sm:gap-3 sm:items-center">
        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
          <label className="text-xs sm:text-sm text-gray-600 whitespace-nowrap">From:</label>
          <input type="date" className="input w-full sm:w-auto text-sm" value={startDate} onChange={e => setStartDate(e.target.value)} />
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
          <label className="text-xs sm:text-sm text-gray-600 whitespace-nowrap">To:</label>
          <input type="date" className="input w-full sm:w-auto text-sm" value={endDate} onChange={e => setEndDate(e.target.value)} />
        </div>
      </div>

      {/* Tabs — horizontally scrollable on mobile */}
      <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
        <div className="flex gap-1 border-b border-gray-200 min-w-max sm:min-w-0 sm:flex-wrap">
          {tabs.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors -mb-px whitespace-nowrap
                ${tab === t.id ? 'border-primary-600 text-primary-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Sales Report */}
      {tab === 'sales' && salesReport && (
        <div className="space-y-4">
          {/* Filter bar */}
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Filter size={16} className="text-gray-500" />
              <span className="text-sm font-semibold text-gray-700">Filters</span>
              {(salesSpId || salesProductId || salesOutletId) && (
                <button
                  onClick={() => { setSalesSpId(''); setSalesProductId(''); setSalesOutletId(''); setOutletSearchInput(''); setOutletSearch(''); }}
                  className="ml-auto text-xs text-gray-400 hover:text-gray-600 underline"
                >
                  Clear filters
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Sales Person</label>
                <select
                  value={salesSpId}
                  onChange={e => setSalesSpId(e.target.value)}
                  className="input w-full text-sm"
                >
                  <option value="">All Sales Persons</option>
                  {salesPersons.map(sp => (
                    <option key={sp.id} value={sp.id}>{sp.name} ({sp.employeeCode})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Product</label>
                <select
                  value={salesProductId}
                  onChange={e => setSalesProductId(e.target.value)}
                  className="input w-full text-sm"
                >
                  <option value="">All Products</option>
                  {products.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name}{p.flavor ? ` — ${p.flavor}` : ''} ({p.sku})
                    </option>
                  ))}
                </select>
              </div>
              <div className="relative">
                <label className="block text-xs font-medium text-gray-600 mb-1">Outlet (Shop)</label>
                {salesOutletId ? (
                  <div className="input w-full text-sm flex items-center justify-between gap-2">
                    <span className="truncate text-gray-800">{outletSearchInput}</span>
                    <button
                      onClick={() => { setSalesOutletId(''); setOutletSearchInput(''); setOutletSearch(''); }}
                      className="shrink-0 text-gray-400 hover:text-gray-600 font-bold leading-none"
                      title="Clear outlet"
                    >×</button>
                  </div>
                ) : (
                  <>
                    <input
                      type="text"
                      placeholder="Type name or code…"
                      value={outletSearchInput}
                      onChange={e => { setOutletSearchInput(e.target.value); setOutletSearch(e.target.value); }}
                      className="input w-full text-sm"
                    />
                    {outletSuggestions.length > 0 && outletSearchInput.length >= 2 && (
                      <ul className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto text-sm">
                        {outletSuggestions.map(o => (
                          <li
                            key={o.id}
                            onClick={() => { setSalesOutletId(o.id); setOutletSearchInput(`${o.name} (${o.outletCode})`); setOutletSearch(''); }}
                            className="px-3 py-2 hover:bg-gray-50 cursor-pointer flex items-center justify-between gap-2"
                          >
                            <span className="font-medium truncate">{o.name}</span>
                            <span className="text-gray-400 font-mono text-xs shrink-0">{o.outletCode}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-3">
            {[
              { label: 'Total Orders', value: salesReport.summary.totalOrders },
              { label: 'Total Boxes', value: salesReport.summary.totalBoxes },
              { label: 'Sales Value', value: `ETB ${salesReport.summary.totalValue.toLocaleString()}` },
              { label: 'Delivered', value: salesReport.summary.delivered, color: 'text-green-600' },
              { label: 'Failed', value: salesReport.summary.failed, color: 'text-red-600' },
            ].map(s => (
              <div key={s.label} className="card text-center p-3">
                <div className={`text-lg sm:text-xl font-bold ${(s as any).color || 'text-gray-900'}`}>{s.value}</div>
                <div className="text-xs text-gray-500 mt-0.5">{s.label}</div>
              </div>
            ))}
          </div>

          <div className="card">
            <h3 className="font-semibold mb-4">Orders by Day</h3>
            {salesReport.orders.length === 0 ? (
              <div className="text-center py-8 text-gray-400">No orders in this period</div>
            ) : (
              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Order #</th>
                      <th>Outlet</th>
                      <th className="hidden sm:table-cell">Order Booker</th>
                      <th className="hidden sm:table-cell">Sales Person</th>
                      <th className="hidden sm:table-cell">Route</th>
                      <th>Boxes</th>
                      <th>Value</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesReport.orders.slice(0, 50).map((o: any) => (
                      <tr key={o.id}>
                        <td className="whitespace-nowrap">{new Date(o.orderDate).toLocaleDateString()}</td>
                        <td className="font-mono text-xs">{o.orderNumber}</td>
                        <td className="max-w-[120px] truncate">{o.outlet?.name}</td>
                        <td className="hidden sm:table-cell">{o.orderBooker?.name}</td>
                        <td className="hidden sm:table-cell">{o.salesperson?.name ?? '—'}</td>
                        <td className="hidden sm:table-cell">{o.route?.name}</td>
                        <td className="text-center font-medium">{o.totalBoxes}</td>
                        <td className="whitespace-nowrap">ETB {o.totalValue.toFixed(0)}</td>
                        <td><span className="badge badge-blue text-xs">{o.status.replace(/_/g,' ')}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delivery Report */}
      {tab === 'delivery' && deliveryReport && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
            {[
              { label: 'Total', value: deliveryReport.summary.total },
              { label: 'Delivered', value: deliveryReport.summary.delivered, color: 'text-green-600' },
              { label: 'Failed', value: deliveryReport.summary.failed, color: 'text-red-600' },
              {
                label: 'Fulfillment Rate',
                value: `${deliveryReport.summary.fulfillmentRate}%`,
                color: parseFloat(deliveryReport.summary.fulfillmentRate) >= 95 ? 'text-green-600' : 'text-orange-600',
              },
            ].map(s => (
              <div key={s.label} className="card text-center p-3">
                <div className={`text-lg sm:text-xl font-bold ${s.color || 'text-gray-900'}`}>{s.value}</div>
                <div className="text-xs text-gray-500 mt-0.5">{s.label}</div>
              </div>
            ))}
          </div>
          <div className="card">
            <div className="flex flex-col sm:flex-row sm:justify-between gap-2 sm:items-center">
              <div className="text-sm">Boxes Ordered: <strong>{deliveryReport.summary.boxesOrdered}</strong></div>
              <div className="text-sm">Boxes Delivered: <strong className="text-green-600">{deliveryReport.summary.boxesDelivered}</strong></div>
            </div>
          </div>
        </div>
      )}

      {/* SKU Performance */}
      {tab === 'sku' && skuReport && (
        <div className="space-y-4">
          {/* Stock status legend */}
          {skuReport.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {[
                { status: 'CRITICAL', label: 'Critical — less than 7 days of stock',  bg: 'bg-red-100 text-red-700' },
                { status: 'LOW',      label: 'Low — 7 to 14 days of stock',           bg: 'bg-orange-100 text-orange-700' },
                { status: 'OK',       label: 'OK — 14 to 30 days of stock',           bg: 'bg-green-100 text-green-700' },
                { status: 'OVERSTOCK',label: 'Overstock — 30+ days or no recent sales', bg: 'bg-blue-100 text-blue-700' },
              ].map(item => (
                <span key={item.status} className={`px-2 py-1 rounded-full font-medium ${item.bg}`}>
                  {item.label}
                </span>
              ))}
            </div>
          )}

          <div className="card">
            <h3 className="font-semibold mb-4">SKU Performance — Sales vs Current Stock</h3>
            {skuReport.length > 0 ? (
              <>
                {/* Chart: sold boxes vs current stock, top 10 */}
                <ResponsiveContainer width="100%" height={340}>
                  <BarChart data={skuReport.slice(0, 10)} layout="vertical" margin={{ left: 0, right: 16, top: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 10 }} />
                    <YAxis
                      type="category"
                      dataKey="product.name"
                      tick={{ fontSize: 10 }}
                      width={90}
                      tickFormatter={(v: string) => v?.length > 12 ? `${v.slice(0, 12)}…` : v}
                    />
                    <Tooltip
                      formatter={(value: any, name: string) => [value, name]}
                      labelFormatter={(label: string) => `Product: ${label}`}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="totalBoxes"   fill="#3b82f6" name="Sold (period)"        radius={[0, 4, 4, 0]} />
                    <Bar dataKey="currentStock" fill="#10b981" name="Stock (live)"         radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>

                {/* Table */}
                <div className="table-container mt-4">
                  <table>
                    <thead>
                      <tr>
                        <th>SKU</th>
                        <th>Product</th>
                        <th className="hidden sm:table-cell">Flavor</th>
                        <th className="text-right">Sold</th>
                        <th className="text-right hidden sm:table-cell">Revenue</th>
                        <th className="text-right">Stock (live)</th>
                        <th className="text-right hidden sm:table-cell">Days Left</th>
                        <th className="text-right hidden sm:table-cell">Restock</th>
                        <th className="text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {skuReport.map((r: any) => {
                        const statusStyles: Record<string, string> = {
                          CRITICAL:  'bg-red-100 text-red-700',
                          LOW:       'bg-orange-100 text-orange-700',
                          OK:        'bg-green-100 text-green-700',
                          OVERSTOCK: 'bg-blue-100 text-blue-700',
                        };
                        return (
                          <tr key={r.product?.id} className={r.stockStatus === 'CRITICAL' ? 'bg-red-50' : r.stockStatus === 'LOW' ? 'bg-orange-50' : ''}>
                            <td className="font-mono text-xs">{r.product?.sku}</td>
                            <td className="font-medium">{r.product?.name}</td>
                            <td className="hidden sm:table-cell text-gray-500">{r.product?.flavor}</td>
                            <td className="text-right font-bold text-blue-700">{r.totalBoxes}</td>
                            <td className="text-right hidden sm:table-cell whitespace-nowrap">ETB {r.totalValue.toLocaleString()}</td>
                            <td className="text-right font-bold text-emerald-700">{r.currentStock}</td>
                            <td className="text-right hidden sm:table-cell">
                              {r.daysOfStock === null ? '—' : `${r.daysOfStock}d`}
                            </td>
                            <td className="text-right hidden sm:table-cell font-medium text-orange-700">
                              {r.suggestedRestock > 0 ? `+${r.suggestedRestock}` : '—'}
                            </td>
                            <td className="text-center">
                              <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${statusStyles[r.stockStatus]}`}>
                                {r.stockStatus}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <p className="text-xs text-gray-400 mt-3">
                  Stock is a live snapshot. Days Left = current stock ÷ daily sales rate over the selected period.
                  Status: Critical &lt;7d · Low 7–14d · OK 14–30d · Overstock 30d+.
                  Restock suggestion = 2× period sales − current stock.
                </p>
              </>
            ) : (
              <div className="text-center py-8 text-gray-400">No sales data in this period</div>
            )}
          </div>
        </div>
      )}

      {/* Route Performance */}
      {tab === 'routes' && routeReport && (
        <>
          {/* Card list on mobile, table on sm+ */}
          <div className="sm:hidden space-y-3">
            {routeReport.map((r: any) => (
              <div key={r.id} className="card p-3 space-y-2">
                <div className="flex justify-between items-start">
                  <div className="font-medium text-sm">{r.name}</div>
                  <span className={`text-sm font-bold ${parseFloat(r.fulfillmentRate) >= 95 ? 'text-green-600' : 'text-orange-600'}`}>
                    {r.fulfillmentRate}%
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2 text-xs text-center">
                  <div><div className="font-semibold">{r.totalOrders}</div><div className="text-gray-500">Orders</div></div>
                  <div><div className="font-semibold text-green-600">{r.delivered}</div><div className="text-gray-500">Delivered</div></div>
                  <div><div className="font-semibold text-red-600">{r.failed}</div><div className="text-gray-500">Failed</div></div>
                  <div><div className="font-semibold text-blue-600">{r.outletVisits}</div><div className="text-gray-500">Visits</div></div>
                </div>
                <div className="flex justify-between text-xs text-gray-600 pt-1 border-t border-gray-100">
                  <span>Boxes: <strong>{r.totalBoxes}</strong></span>
                  <span>Revenue: <strong>ETB {r.totalValue.toLocaleString()}</strong></span>
                </div>
              </div>
            ))}
          </div>
          <div className="hidden sm:block table-container">
            <table>
              <thead>
                <tr>
                  <th>Route</th>
                  <th>Outlet Visits</th>
                  <th>Orders</th>
                  <th>Delivered</th>
                  <th>Failed</th>
                  <th>Boxes</th>
                  <th>Revenue</th>
                  <th>Fulfillment</th>
                </tr>
              </thead>
              <tbody>
                {routeReport.map((r: any) => (
                  <tr key={r.id}>
                    <td className="font-medium">{r.name}</td>
                    <td className="text-blue-600 font-medium">{r.outletVisits}</td>
                    <td>{r.totalOrders}</td>
                    <td className="text-green-600 font-medium">{r.delivered}</td>
                    <td className="text-red-600">{r.failed}</td>
                    <td>{r.totalBoxes}</td>
                    <td>ETB {r.totalValue.toLocaleString()}</td>
                    <td>
                      <span className={`font-bold ${parseFloat(r.fulfillmentRate) >= 95 ? 'text-green-600' : 'text-orange-600'}`}>
                        {r.fulfillmentRate}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Monthly Trend */}
      {tab === 'monthly' && monthlyReport && (
        <div className="card">
          <h3 className="font-semibold mb-4">Monthly Sales {new Date().getFullYear()}</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={monthlyReport} margin={{ left: 0, right: 0, top: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 11 }}
                tickFormatter={m => ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m-1]}
              />
              <YAxis yAxisId="boxes" orientation="left" tick={{ fontSize: 10 }} width={36} />
              <YAxis
                yAxisId="value"
                orientation="right"
                tick={{ fontSize: 10 }}
                width={40}
                tickFormatter={v => `${(v/1000).toFixed(0)}K`}
              />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar yAxisId="boxes" dataKey="boxes" name="Boxes" fill="#3b82f6" radius={[4,4,0,0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Failed Deliveries */}
      {tab === 'failed' && failedReport && (
        <div className="space-y-4">
          {/* Fixed: was grid-cols-3 with no breakpoint */}
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="card text-center p-3">
              <div className="text-lg sm:text-xl font-bold text-red-600">{failedReport.total}</div>
              <div className="text-xs text-gray-500">Total Failed</div>
            </div>
            <div className="card text-center p-3">
              <div className="text-lg sm:text-xl font-bold text-green-600">{failedReport.followedUp}</div>
              <div className="text-xs text-gray-500">Followed Up</div>
            </div>
            <div className="card text-center p-3">
              <div className="text-lg sm:text-xl font-bold text-orange-600">{failedReport.notFollowedUp}</div>
              <div className="text-xs text-gray-500">Not Followed</div>
            </div>
          </div>

          {Object.keys(failedReport.byReason).length > 0 && (
            <div className="card">
              <h3 className="font-semibold mb-3">Failure Reasons</h3>
              {Object.entries(failedReport.byReason).map(([reason, count]: any) => (
                <div key={reason} className="flex items-center justify-between py-2 border-b border-gray-100 last:border-0">
                  <span className="text-sm capitalize">{reason.replace(/_/g, ' ')}</span>
                  <span className="font-bold text-red-600 ml-4 shrink-0">{count}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Shop Export */}
      {tab === 'shop-export' && (
        <div className="space-y-4">
          {/* Header row */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-teal-100 flex items-center justify-center">
                <Store size={16} className="text-teal-700" />
              </div>
              <p className="text-sm text-gray-500">Registered shops with GPS, products ordered, and failure reasons</p>
            </div>
            <button
              onClick={handleShopExport}
              disabled={seExporting}
              className="flex items-center gap-2 px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-semibold
                         hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {seExporting ? <RefreshCw size={16} className="animate-spin" /> : <Download size={16} />}
              {seExporting ? 'Exporting…' : 'Export to Excel'}
            </button>
          </div>

          {/* Filters */}
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Filter size={16} className="text-gray-500" />
              <span className="text-sm font-semibold text-gray-700">Filters</span>
            </div>

            {/* Row 1 — Registration date range + outlet type + status */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Registration From</label>
                <input type="date" value={seFromDate} onChange={e => setSeFromDate(e.target.value)}
                  className="input w-full text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Registration To</label>
                <input type="date" value={seToDate} onChange={e => setSeToDate(e.target.value)}
                  className="input w-full text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Outlet Type</label>
                <select value={seOutletType} onChange={e => setSeOutletType(e.target.value)} className="input w-full text-sm">
                  <option value="">All Types</option>
                  <option value="RETAIL">Retail</option>
                  <option value="WHOLESALE">Wholesale</option>
                  <option value="MINIMARKET">Mini Market</option>
                  <option value="SUPERMARKET">Supermarket</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
                <select value={seStatus} onChange={e => setSeStatus(e.target.value)} className="input w-full text-sm">
                  <option value="">All Statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="NEW">New</option>
                  <option value="INACTIVE">Inactive</option>
                  <option value="SUSPENDED">Suspended</option>
                </select>
              </div>
            </div>

            {/* Row 2 — Route + Registered By */}
            <div className="grid grid-cols-2 md:grid-cols-2 gap-3 mt-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Route</label>
                <select value={seRouteId} onChange={e => setSeRouteId(e.target.value)} className="input w-full text-sm">
                  <option value="">All Routes</option>
                  {seRoutes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Registered By (SP)</label>
                <select value={seSpId} onChange={e => setSeSpId(e.target.value)} className="input w-full text-sm">
                  <option value="">All Sales Persons</option>
                  {seUsers.map(u => <option key={u.id} value={u.id}>{u.name} ({u.employeeCode})</option>)}
                </select>
              </div>
            </div>

            <div className="flex gap-2 mt-3">
              <button
                onClick={() => { setSePreviewEnabled(true); seRefetch(); }}
                className="flex items-center gap-2 px-3 py-1.5 border border-teal-600 text-teal-700 rounded-lg text-sm font-medium hover:bg-teal-50 transition-colors"
              >
                <RefreshCw size={14} className={seIsFetching ? 'animate-spin' : ''} />
                Preview
              </button>
              <button
                onClick={() => {
                  setSeFromDate(monthStart()); setSeToDate(today());
                  setSeRouteId(''); setSeSpId('');
                  setSeOutletType(''); setSeStatus('');
                  setSePreviewEnabled(false);
                }}
                className="px-3 py-1.5 border border-gray-300 text-gray-600 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors"
              >
                Reset
              </button>
              {sePreviewData && (
                <span className="ml-auto self-center text-sm text-gray-500">{sePreviewData.total} shops found</span>
              )}
            </div>
          </div>

          {/* Preview table */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            {!sePreviewEnabled ? (
              <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                <Store size={40} className="mb-3 opacity-30" />
                <p className="text-sm">Set filters and click <span className="text-teal-700 font-semibold">Preview</span>, or click <span className="text-teal-700 font-semibold">Export to Excel</span> to download directly.</p>
              </div>
            ) : seIsFetching ? (
              <div className="flex items-center justify-center py-16 text-gray-500 text-sm">
                <RefreshCw size={18} className="animate-spin mr-2" /> Loading preview…
              </div>
            ) : seRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                <Store size={40} className="mb-3 opacity-30" />
                <p className="text-sm">No shops found for the selected filters.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      <th className="px-4 py-3 text-left whitespace-nowrap">Code</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Shop Name</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Owner</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Phone</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Type</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Price Tier</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Route</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Location</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Registered By</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Reg. Date</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Visits</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Productive</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Prod. Rate</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Last Visited By</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Avg Days/Visit</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Orders</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Delivered</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Failed</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Pending</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Fulfillment</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Total Value</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Days/Last Order</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Days/Last Visit</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Products Ordered</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">No-Order Reason</th>
                      <th className="px-4 py-3 text-left whitespace-nowrap">Failure Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {seRows.map(row => (
                      <tr key={row.outletCode} className="hover:bg-gray-50 transition-colors">
                        <td className="px-4 py-3 font-mono text-xs text-gray-700 whitespace-nowrap">{row.outletCode}</td>
                        <td className="px-4 py-3 font-medium text-gray-900 whitespace-nowrap">{row.name}</td>
                        <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{row.ownerName}</td>
                        <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{row.phone}</td>
                        <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{row.outletType}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${row.priceTier === 'WHOLESALE' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>
                            {row.priceTier}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[row.status] ?? 'bg-gray-100 text-gray-700'}`}>
                            {row.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{row.route}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {row.mapsLink ? (
                            <a href={row.mapsLink} target="_blank" rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-teal-700 hover:text-teal-900 text-xs font-medium">
                              <MapPin size={12} />
                              {row.gpsLat}, {row.gpsLng}
                            </a>
                          ) : (
                            <span className="text-gray-400 italic text-xs">No GPS</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-gray-600 max-w-[160px] truncate whitespace-nowrap" title={row.registeredBy}>
                          {row.registeredBy || <span className="text-gray-400 italic">unknown</span>}
                        </td>
                        <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{row.registeredAt}</td>
                        {/* Visit summary */}
                        <td className="px-4 py-3 text-right font-semibold text-gray-700">{row.totalVisits}</td>
                        <td className="px-4 py-3 text-right font-semibold text-green-700">{row.productiveVisits}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <span className={`text-xs font-semibold ${parseFloat(row.productiveRate) >= 50 ? 'text-green-700' : 'text-orange-600'}`}>
                            {row.productiveRate}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-gray-600 max-w-[160px] truncate whitespace-nowrap" title={row.lastVisitedBy}>
                          {row.lastVisitedBy || <span className="text-gray-400 italic">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right text-gray-600 whitespace-nowrap">
                          {row.avgDaysBetweenVisits === 'N/A' ? <span className="text-gray-400 italic text-xs">N/A</span> : `${row.avgDaysBetweenVisits}d`}
                        </td>
                        {/* Order detail */}
                        <td className="px-4 py-3 text-right font-semibold text-gray-700">{row.totalOrders}</td>
                        <td className="px-4 py-3 text-right font-semibold text-green-700">{row.ordersDelivered}</td>
                        <td className="px-4 py-3 text-right font-semibold text-red-600">{row.ordersFailed}</td>
                        <td className="px-4 py-3 text-right font-semibold text-orange-600">{row.ordersPending}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <span className={`text-xs font-semibold ${parseFloat(row.fulfillmentRate) >= 80 ? 'text-green-700' : 'text-orange-600'}`}>
                            {row.fulfillmentRate}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap text-gray-700">
                          ETB {parseFloat(row.totalOrderValue).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {row.daysSinceLastOrder !== '' ? (
                            <span className={`text-xs font-semibold ${Number(row.daysSinceLastOrder) > 30 ? 'text-red-600' : 'text-gray-700'}`}>
                              {row.daysSinceLastOrder}d
                            </span>
                          ) : <span className="text-gray-400 italic text-xs">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {row.daysSinceLastVisit !== '' ? (
                            <span className={`text-xs font-semibold ${Number(row.daysSinceLastVisit) > 14 ? 'text-red-600' : 'text-gray-700'}`}>
                              {row.daysSinceLastVisit}d
                            </span>
                          ) : <span className="text-gray-400 italic text-xs">—</span>}
                        </td>
                        {/* Products / reasons */}
                        <td className="px-4 py-3 text-gray-600 max-w-[220px] truncate" title={row.productsOrdered}>
                          {row.productsOrdered || <span className="text-gray-400 italic">—</span>}
                        </td>
                        <td className="px-4 py-3 text-gray-600 max-w-[160px] truncate" title={row.orderReason}>
                          {row.orderReason || <span className="text-gray-400 italic">—</span>}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {row.failureReason ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700">
                              {FAILURE_LABELS[row.failureReason] ?? row.failureReason}
                            </span>
                          ) : (
                            <span className="text-gray-400 italic text-xs">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
