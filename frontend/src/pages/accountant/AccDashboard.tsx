import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../../store/authStore';
import {
  DollarSign, AlertTriangle, CheckCircle, RefreshCw,
  FileText, X, Landmark, Wallet, Truck, Activity, Shuffle,
  TrendingDown, Clock, Calendar,
} from 'lucide-react';
import api from '../../api/client';
import { BankDeposit, CashRecord, LiveSpStatus } from '../../types';
import { format, startOfMonth, endOfMonth } from 'date-fns';

const POLL_INTERVAL = 30_000;

export default function AccDashboard() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const isAccountant = user?.role === 'ACCOUNTANT';
  const today = format(new Date(), 'yyyy-MM-dd');
  const monthStart = format(startOfMonth(new Date()), 'yyyy-MM-dd');
  const monthEnd = format(endOfMonth(new Date()), 'yyyy-MM-dd');

  const { data: cashSummary, isFetching: fetchingCash, dataUpdatedAt: cashUpdatedAt } = useQuery({
    queryKey: ['cash-summary-today'],
    queryFn: async () => {
      const res = await api.get(`/cash/summary?startDate=${today}&endDate=${today}`);
      return res.data;
    },
    refetchInterval: POLL_INTERVAL,
    staleTime: 0,
  });

  const { data: cashRecordsToday, isFetching: fetchingRecords } = useQuery<{ data: CashRecord[] }>({
    queryKey: ['cash-records', 'today'],
    queryFn: async () => {
      const res = await api.get(`/cash?date=${today}`);
      return res.data;
    },
    refetchInterval: POLL_INTERVAL,
    staleTime: 0,
  });

  // Records table query — follows the accountant's selected filter so deposits
  // submitted on previous days (that still need reconciling) are reachable.
  const [cashView, setCashView] = useState<'today' | 'unreconciled' | 'date'>('today');
  const [pickedDate, setPickedDate] = useState(today);
  const cashTableQuery =
    cashView === 'today'         ? `date=${today}`
    : cashView === 'unreconciled' ? `status=unreconciled&limit=100`
    : `date=${pickedDate}`;

  const { data: cashTableData, isFetching: fetchingTable } = useQuery<{ data: CashRecord[] }>({
    queryKey: ['cash-records', 'table', cashView, cashView === 'date' ? pickedDate : null],
    queryFn: async () => {
      const res = await api.get(`/cash?${cashTableQuery}`);
      return res.data;
    },
    refetchInterval: POLL_INTERVAL,
    staleTime: 0,
  });

  const { data: deliveryReport, isFetching: fetchingDeliveries } = useQuery({
    queryKey: ['delivery-report-today'],
    queryFn: async () => {
      const res = await api.get(`/reports/delivery?startDate=${today}&endDate=${today}`);
      return res.data;
    },
    refetchInterval: POLL_INTERVAL,
    staleTime: 0,
  });

  const { data: monthlyReport } = useQuery({
    queryKey: ['monthly-report'],
    queryFn: async () => {
      const res = await api.get(`/reports/daily-sales?startDate=${monthStart}&endDate=${monthEnd}`);
      return res.data;
    },
    refetchInterval: 5 * 60_000,
    staleTime: 0,
  });

  // Live SP status — polled every 30s
  const { data: liveSpData } = useQuery<LiveSpStatus[]>({
    queryKey: ['live-sp-status'],
    queryFn: async () => (await api.get('/reports/live-sp-status')).data,
    refetchInterval: POLL_INTERVAL,
    staleTime: 0,
  });

  const isLiveFetching = fetchingCash || fetchingRecords || fetchingDeliveries;

  function refreshAll() {
    qc.refetchQueries({ queryKey: ['cash-summary-today'] });
    qc.refetchQueries({ queryKey: ['cash-records'] });
    qc.refetchQueries({ queryKey: ['delivery-report-today'] });
    qc.refetchQueries({ queryKey: ['live-sp-status'] });
  }

  // `records` = today's snapshot — feeds the summary cards & discrepancy panel.
  // `tableRecords` = the filtered table view (today / unreconciled / picked date).
  const records = cashRecordsToday?.data ?? [];
  const tableRecords = cashTableData?.data ?? [];

  // ── Summary calculations ────────────────────────────────────────────────
  // Total cash collected across all today's records
  const totalCollected = records.length > 0
    ? records.reduce((sum, r) => sum + r.cashCollected, 0)
    : (cashSummary?._sum?.cashCollected || 0);

  // Total cash deposited across all today's records
  const totalDeposited = records.length > 0
    ? records.reduce((sum, r) => sum + r.cashDeposited, 0)
    : (cashSummary?._sum?.cashDeposited || 0);

  // Outstanding cash = collected but not yet deposited at all (cashDeposited === 0)
  const totalOutstanding = records.reduce(
    (sum, r) => sum + (r.cashDeposited === 0 ? r.cashCollected : 0), 0
  );

  // Cash variance = records that HAVE a deposit but the deposit < collected
  // i.e. deposit was submitted but didn't match the full collected amount
  const totalVariance = records.reduce(
    (sum, r) => sum + (r.cashDeposited > 0 && r.variance > 0 ? r.variance : 0), 0
  );

  // Discrepancy records: deposited > 0 but variance !== 0 and not yet reconciled
  const discrepancyRecords = records.filter(
    (r) => r.cashDeposited > 0 && Math.abs(r.variance) >= 0.01 && !r.reconciledAt
  );

  // Unreconciled count + totals follow the selected TABLE view (not necessarily today).
  const unreconciledCount = tableRecords.filter((r) => !r.reconciledAt).length;
  const tableTotalCollected = tableRecords.reduce((sum, r) => sum + r.cashCollected, 0);
  const tableTotalDeposited = tableRecords.reduce((sum, r) => sum + r.cashDeposited, 0);
  const tableTotalVariance = tableRecords.reduce(
    (sum, r) => sum + (r.cashDeposited > 0 && r.variance > 0 ? r.variance : 0), 0
  );

  const lastUpdated = cashUpdatedAt
    ? format(new Date(cashUpdatedAt), 'HH:mm:ss')
    : '—';

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-5xl mx-auto">

      {/* ── Header ──────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1>Finance Dashboard</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {format(new Date(), 'EEEE, dd MMMM yyyy')}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-xs text-gray-400">
            {isLiveFetching ? (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
                </span>
                <span>Updating…</span>
              </>
            ) : (
              <>
                <span className="h-2 w-2 rounded-full bg-green-500 inline-block" />
                <span>Live · {lastUpdated}</span>
              </>
            )}
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={refreshAll}
            disabled={isLiveFetching}
            title="Refresh now"
          >
            <RefreshCw size={13} className={isLiveFetching ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* ── Cash Summary Cards ───────────────────────────────────────── */}
      <div>
        <h2 className="text-base font-semibold text-gray-700 mb-3">Today's Cash Overview</h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">

          {/* 1 — Total Collected */}
          <div className="card border border-green-200 bg-green-50">
            <div className="flex items-center gap-2 mb-1">
              <DollarSign size={15} className="text-green-600" />
              <span className="text-xs font-medium text-green-700">Collected</span>
            </div>
            <div className="text-2xl font-bold text-green-700">
              ETB {totalCollected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </div>
          </div>

          {/* 2 — Total Deposited */}
          <div className="card border border-blue-200 bg-blue-50">
            <div className="flex items-center gap-2 mb-1">
              <Landmark size={15} className="text-blue-600" />
              <span className="text-xs font-medium text-blue-700">Deposited</span>
            </div>
            <div className="text-2xl font-bold text-blue-700">
              ETB {totalDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </div>
          </div>

          {/* 3 — Outstanding (not yet deposited) */}
          <div className={`card border ${totalOutstanding > 0 ? 'border-orange-200 bg-orange-50' : 'border-green-200 bg-green-50'}`}>
            <div className="flex items-center gap-2 mb-1">
              <Clock size={15} className={totalOutstanding > 0 ? 'text-orange-500' : 'text-green-500'} />
              <span className={`text-xs font-medium ${totalOutstanding > 0 ? 'text-orange-700' : 'text-green-700'}`}>
                Outstanding
              </span>
            </div>
            <div className={`text-2xl font-bold ${totalOutstanding > 0 ? 'text-orange-700' : 'text-green-700'}`}>
              ETB {totalOutstanding.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </div>
          </div>

          {/* 4 — Cash Variance (deposited but mismatched) */}
          <div className={`card border ${totalVariance > 0 ? 'border-red-300 bg-red-50' : 'border-green-200 bg-green-50'}`}>
            <div className="flex items-center gap-2 mb-1">
              <TrendingDown size={15} className={totalVariance > 0 ? 'text-red-500' : 'text-green-500'} />
              <span className={`text-xs font-medium ${totalVariance > 0 ? 'text-red-700' : 'text-green-700'}`}>
                Variance
              </span>
            </div>
            <div className={`text-2xl font-bold ${totalVariance > 0 ? 'text-red-700' : 'text-green-700'}`}>
              {totalVariance > 0
                ? `ETB ${totalVariance.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                : '✓ ETB 0.00'}
            </div>
            {totalVariance > 0 && (
              <div className="text-xs mt-0.5 text-red-600">
                {discrepancyRecords.length} record{discrepancyRecords.length !== 1 ? 's' : ''}
              </div>
            )}
          </div>

        </div>

        {/* Variance formula note removed for cleaner UI */}
      </div>

      {/* ── Discrepancy Alert Panel ──────────────────────────────────── */}
      {discrepancyRecords.length > 0 && (
        <div className="border border-red-300 bg-red-50 rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} className="text-red-600 shrink-0" />
            <h2 className="text-sm font-semibold text-red-700">
              Cash Discrepancies Require Investigation ({discrepancyRecords.length})
            </h2>
          </div>
          <div className="space-y-2">
            {discrepancyRecords.map((r) => (
              <div
                key={r.id}
                className="bg-white border border-red-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-gray-800 text-sm">{r.salesperson?.name ?? '—'}</div>
                  <div className="text-xs text-gray-500 flex items-center gap-3">
                    <span>{r.salesperson?.employeeCode}</span>
                    <span>·</span>
                    <span>{format(new Date(r.recordDate), 'dd MMM yyyy, HH:mm')}</span>
                  </div>
                </div>
                <div className="flex items-center gap-4 text-sm">
                  <div className="text-center">
                    <div className="text-xs text-gray-400 mb-0.5">Collected</div>
                    <div className="font-semibold text-green-700">
                      ETB {r.cashCollected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="text-gray-300">→</div>
                  <div className="text-center">
                    <div className="text-xs text-gray-400 mb-0.5">Deposited</div>
                    <div className="font-semibold text-blue-700">
                      ETB {r.cashDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="text-gray-300">=</div>
                  <div className="text-center">
                    <div className="text-xs text-gray-400 mb-0.5">Variance</div>
                    <div className="font-bold text-red-700 text-base">
                      ETB {r.variance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </div>
                <span className="badge badge-yellow text-xs">Pending Review</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Live SP Status Panel ──────────────────────────────────── */}
      {liveSpData && liveSpData.length > 0 && (
        <div>
          <h2 className="text-base font-semibold text-gray-700 mb-3 flex items-center gap-2">
            <Activity size={16} className="text-green-500" />
            Live Sales Person Status
          </h2>
          <div className="grid grid-cols-1 gap-4">
            {liveSpData.map((sp) => (
              <div key={sp.salesperson.id} className="card border border-gray-200">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <div className="font-semibold">{sp.salesperson.name}</div>
                    <div className="text-xs text-gray-400">{sp.salesperson.employeeCode}</div>
                  </div>
                  <span className={`text-xs font-semibold px-2 py-1 rounded-full ${
                    sp.cash.status === 'RECONCILED' ? 'bg-green-100 text-green-700' :
                    sp.cash.status === 'BALANCED'   ? 'bg-blue-100 text-blue-700' :
                    sp.cash.status === 'VARIANCE'   ? 'bg-red-100 text-red-700' :
                                                      'bg-orange-100 text-orange-700'
                  }`}>
                    {sp.cash.status.replace('_', ' ')}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  {/* Deliveries */}
                  <div className="bg-blue-50 rounded-lg p-2">
                    <div className="flex items-center justify-center gap-1 mb-1">
                      <Truck size={13} className="text-blue-500" />
                      <span className="text-xs text-blue-600 font-medium">Deliveries</span>
                    </div>
                    <div className="text-lg font-bold text-blue-700">
                      {sp.deliveries.delivered + sp.deliveries.partial}/{sp.deliveries.total}
                    </div>
                    <div className="text-xs text-blue-500">{sp.deliveries.fulfillmentRate}% rate</div>
                    {sp.deliveries.failed > 0 && (
                      <div className="text-xs text-red-500">{sp.deliveries.failed} failed</div>
                    )}
                  </div>
                  {/* Cash Collected */}
                  <div className="bg-green-50 rounded-lg p-2">
                    <div className="flex items-center justify-center gap-1 mb-1">
                      <DollarSign size={13} className="text-green-600" />
                      <span className="text-xs text-green-700 font-medium">Collected</span>
                    </div>
                    <div className="text-lg font-bold text-green-700">
                      {sp.cash.collected.toLocaleString()}
                    </div>
                    <div className="text-xs text-green-600">ETB</div>
                  </div>
                  {/* Deposited */}
                  <div className="bg-blue-50 rounded-lg p-2">
                    <div className="flex items-center justify-center gap-1 mb-1">
                      <Landmark size={13} className="text-blue-600" />
                      <span className="text-xs text-blue-700 font-medium">Deposited</span>
                    </div>
                    <div className="text-lg font-bold text-blue-700">
                      {sp.cash.deposited.toLocaleString()}
                    </div>
                    <div className="text-xs text-blue-600">ETB</div>
                  </div>
                  {/* Variance */}
                  <div className={`rounded-lg p-2 ${sp.cash.variance !== 0 ? 'bg-red-50' : 'bg-gray-50'}`}>
                    <div className="flex items-center justify-center gap-1 mb-1">
                      <AlertTriangle size={13} className={sp.cash.variance !== 0 ? 'text-red-500' : 'text-gray-400'} />
                      <span className={`text-xs font-medium ${sp.cash.variance !== 0 ? 'text-red-600' : 'text-gray-500'}`}>
                        Variance
                      </span>
                    </div>
                    <div className={`text-lg font-bold ${sp.cash.variance !== 0 ? 'text-red-600' : 'text-gray-500'}`}>
                      {sp.cash.variance === 0 ? '✓ 0' : sp.cash.variance.toLocaleString()}
                    </div>
                    <div className="text-xs text-gray-400">ETB</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Today's Delivery Summary ─────────────────────────────── */}
      {deliveryReport && (
        <div>
          <h2 className="text-base font-semibold text-gray-700 mb-3">Today's Deliveries</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="card">
              <div className="text-xl font-bold">{deliveryReport.summary.total}</div>
              <div className="text-xs text-gray-500">Total</div>
            </div>
            <div className="card">
              <div className="text-xl font-bold text-green-600">{deliveryReport.summary.delivered}</div>
              <div className="text-xs text-gray-500">Delivered</div>
            </div>
            <div className="card">
              <div className="text-xl font-bold text-red-600">{deliveryReport.summary.failed}</div>
              <div className="text-xs text-gray-500">Failed</div>
            </div>
            <div className="card">
              <div className="text-xl font-bold text-blue-600">{deliveryReport.summary.fulfillmentRate}%</div>
              <div className="text-xs text-gray-500">Fulfillment Rate</div>
            </div>
          </div>
        </div>
      )}

      {/* ── Cash Records Table ───────────────────────────────────────── */}
      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-base font-semibold">
            {cashView === 'today' ? "Today's Cash Records — Per Sales Person"
              : cashView === 'unreconciled' ? 'Unreconciled Cash Records (all dates)'
              : `Cash Records · ${format(new Date(pickedDate), 'dd MMM yyyy')}`}
          </h2>
          {unreconciledCount > 0 && (
            <span className="badge badge-yellow flex items-center gap-1">
              <AlertTriangle size={12} />
              {unreconciledCount} unreconciled
            </span>
          )}
        </div>

        {/* View filter — lets the accountant reach deposits submitted on past days */}
        <div className="flex items-center gap-2 flex-wrap mb-4">
          <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden text-sm shadow-sm">
            <button type="button"
              className={`px-3 py-1.5 font-medium transition-colors ${cashView === 'today' ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
              onClick={() => setCashView('today')}>
              Today
            </button>
            <button type="button"
              className={`px-3 py-1.5 font-medium transition-colors border-l border-gray-200 ${cashView === 'unreconciled' ? 'bg-blue-500 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
              onClick={() => setCashView('unreconciled')}>
              Unreconciled (all dates)
            </button>
            <button type="button"
              className={`px-3 py-1.5 font-medium transition-colors border-l border-gray-200 ${cashView === 'date' ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
              onClick={() => setCashView('date')}>
              <span className="inline-flex items-center gap-1"><Calendar size={13} /> Pick Date</span>
            </button>
          </div>
          {cashView === 'date' && (
            <input type="date" className="input max-w-[180px]" value={pickedDate} max={today}
              onChange={e => setPickedDate(e.target.value)} />
          )}
          {cashView === 'unreconciled' && (
            <span className="text-xs text-gray-400">All dates</span>
          )}
        </div>

        {fetchingTable && tableRecords.length === 0 ? (
          <div className="flex justify-center py-6">
            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary-600" />
          </div>
        ) : tableRecords.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-6">
            {cashView === 'unreconciled'
              ? 'No unreconciled deposits.'
              : cashView === 'date'
              ? `No records for ${format(new Date(pickedDate), 'dd MMM yyyy')}.`
              : 'No cash records yet for today.'}
          </p>
        ) : (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Sales Person</th>
                  <th>Date / Time</th>
                  <th>Collected</th>
                  <th>Deposited</th>
                  <th>Method</th>
                  <th>Reference / Received By</th>
                  <th>Variance</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {tableRecords.map((r: CashRecord) => {
                  const isSplit       = r.depositMethod === 'SPLIT';
                  // True variance: deposit submitted but amount differs from collected
                  const hasVariance   = r.cashDeposited > 0 && Math.abs(r.variance) >= 0.01;
                  // Outstanding: no deposit submitted yet
                  const isPending     = r.cashDeposited === 0;
                  const isReconciled  = !!r.reconciledAt;

                  return (
                    <tr
                      key={r.id}
                      className={hasVariance && !isReconciled ? 'bg-red-50' : undefined}
                    >
                      <td className="font-medium">
                        <div>{r.salesperson?.name ?? '—'}</div>
                        <div className="text-xs text-gray-400">{r.salesperson?.employeeCode}</div>
                      </td>
                      <td className="text-xs text-gray-500 whitespace-nowrap">
                        {format(new Date(r.recordDate), 'dd MMM yyyy')}
                        <div className="text-gray-400">{format(new Date(r.recordDate), 'HH:mm')}</div>
                      </td>
                      <td className="text-green-700 font-semibold">
                        ETB {r.cashCollected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="text-blue-700 font-semibold">
                        {r.cashDeposited > 0 ? (
                          isSplit ? (
                            <div className="space-y-0.5 text-xs">
                              {/* Per-bank rows */}
                              {(r.bankDeposits && r.bankDeposits.length > 0) ? (
                                r.bankDeposits.map((bd: BankDeposit) => (
                                  <div key={bd.id} className="flex items-center gap-1 text-blue-700">
                                    <Landmark size={10} />
                                    <span className="font-medium">{bd.bankName}</span>
                                    <span className="ml-auto">
                                      ETB {bd.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                ))
                              ) : (
                                <div className="flex items-center gap-1 text-blue-700">
                                  <Landmark size={10} /> ETB {(r.bankDeposited ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                </div>
                              )}
                              <div className="flex items-center gap-1 text-green-700">
                                <Wallet size={10} /> ETB {(r.cashHandedOver ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                              </div>
                              <div className="font-bold text-gray-700 border-t border-gray-200 pt-0.5">
                                = ETB {r.cashDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                              </div>
                            </div>
                          ) : r.bankDeposits && r.bankDeposits.length > 1 ? (
                            // Multi-bank, non-split (all bank)
                            <div className="space-y-0.5 text-xs">
                              {r.bankDeposits.map((bd: BankDeposit) => (
                                <div key={bd.id} className="flex items-center gap-1 text-blue-700">
                                  <Landmark size={10} />
                                  <span className="font-medium">{bd.bankName}</span>
                                  <span className="ml-auto">
                                    ETB {bd.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                  </span>
                                </div>
                              ))}
                              <div className="font-bold text-gray-700 border-t border-gray-200 pt-0.5">
                                = ETB {r.cashDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                              </div>
                            </div>
                          ) : (
                            `ETB ${r.cashDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                          )
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </td>
                      <td>
                        {r.depositMethod === 'BANK' && (
                          <span className="flex items-center gap-1 text-xs text-blue-700">
                            <Landmark size={11} /> Bank
                          </span>
                        )}
                        {r.depositMethod === 'CASH' && (
                          <span className="flex items-center gap-1 text-xs text-green-700">
                            <Wallet size={11} /> Cash
                          </span>
                        )}
                        {r.depositMethod === 'SPLIT' && (
                          <span className="flex items-center gap-1 text-xs text-purple-700">
                            <Shuffle size={11} /> Split
                          </span>
                        )}
                        {!r.depositMethod && <span className="text-gray-300 text-xs">—</span>}
                      </td>
                      <td>
                        <div className="space-y-0.5 text-xs">
                          {/* Per-bank refs */}
                          {r.bankDeposits && r.bankDeposits.length > 0 ? (
                            r.bankDeposits.map((bd: BankDeposit) => (
                              <div key={bd.id} className="flex items-center gap-1 text-blue-700 font-mono">
                                <Landmark size={10} />
                                <span className="font-sans font-medium text-blue-800 mr-0.5">{bd.bankName}:</span>
                                {bd.depositRef}
                              </div>
                            ))
                          ) : r.depositRef ? (
                            <div className="flex items-center gap-1 text-blue-700 font-mono">
                              <FileText size={10} /> {r.depositRef}
                            </div>
                          ) : null}
                          {r.receivedBy && (
                            <div className="text-gray-700">{r.receivedBy}</div>
                          )}
                          {!r.depositRef && !(r.bankDeposits && r.bankDeposits.length > 0) && !r.receivedBy && (
                            <span className="text-gray-300">—</span>
                          )}
                        </div>
                      </td>

                      {/* Variance cell — only meaningful when a deposit exists */}
                      <td>
                        {isPending ? (
                          // No deposit yet — show outstanding amount, not a variance
                          <span className="text-xs text-orange-500 font-medium flex items-center gap-1">
                            <Clock size={11} />
                            ETB {r.cashCollected.toLocaleString(undefined, { minimumFractionDigits: 2 })} outstanding
                          </span>
                        ) : hasVariance ? (
                          <span className="font-bold text-red-600 flex items-center gap-1">
                            <AlertTriangle size={12} />
                            ETB {r.variance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-green-600 font-medium">✓ 0.00</span>
                        )}
                      </td>

                      <td>
                        {isReconciled ? (
                          <span className="badge badge-green flex items-center gap-1 w-fit">
                            <CheckCircle size={11} /> Reconciled
                          </span>
                        ) : r.cashDeposited > 0 ? (
                          hasVariance ? (
                            <span className="badge badge-red flex items-center gap-1 w-fit">
                              <AlertTriangle size={11} /> Variance
                            </span>
                          ) : (
                            <span className="badge badge-blue">Deposit Submitted</span>
                          )
                        ) : (
                          <span className="badge badge-yellow">Pending Deposit</span>
                        )}
                      </td>

                      <td>
                        {!isReconciled && r.cashDeposited > 0 && isAccountant && (
                          <ReconcileButton
                            id={r.id}
                            salespersonName={r.salesperson?.name ?? 'this rep'}
                            collected={r.cashCollected}
                            deposited={r.cashDeposited}
                            bankDeposited={r.bankDeposited ?? 0}
                            cashHandedOver={r.cashHandedOver ?? 0}
                            depositMethod={r.depositMethod}
                            variance={r.variance}
                            depositRef={r.depositRef}
                            receivedBy={r.receivedBy}
                            bankDeposits={r.bankDeposits}
                          />
                        )}
                        {!isReconciled && r.cashDeposited === 0 && (
                          <span className="text-xs text-gray-400 italic">Awaiting deposit</span>
                        )}
                        {isReconciled && (
                          <span className="text-xs text-gray-400 italic">Reconciled</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              {/* Totals footer row */}
              {tableRecords.length > 1 && (
                <tfoot>
                  <tr className="bg-gray-50 font-semibold text-sm border-t-2 border-gray-200">
                    <td colSpan={2} className="text-gray-600 py-2 px-3">Totals</td>
                    <td className="text-green-700 py-2 px-3">
                      ETB {tableTotalCollected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </td>
                    <td className="text-blue-700 py-2 px-3">
                      ETB {tableTotalDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </td>
                    <td colSpan={2} />
                    <td className={tableTotalVariance > 0 ? 'text-red-700 py-2 px-3' : 'text-green-600 py-2 px-3'}>
                      {tableTotalVariance > 0
                        ? `ETB ${tableTotalVariance.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                        : '✓ 0.00'}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>

      {/* ── Month to Date ──────────────────────────────────────────── */}
      {monthlyReport && (
        <div className="card">
          <h2 className="text-base font-semibold mb-3">Month to Date</h2>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="text-center p-3 bg-blue-50 rounded-lg">
              <div className="text-xl font-bold text-blue-600">{monthlyReport.summary.totalOrders}</div>
              <div className="text-xs text-gray-500">Total Orders</div>
            </div>
            <div className="text-center p-3 bg-green-50 rounded-lg">
              <div className="text-xl font-bold text-green-600">{monthlyReport.summary.totalBoxes}</div>
              <div className="text-xs text-gray-500">Boxes Sold</div>
            </div>
            <div className="text-center p-3 bg-purple-50 rounded-lg">
              <div className="text-xl font-bold text-purple-600">
                ETB {monthlyReport.summary.totalValue.toLocaleString()}
              </div>
              <div className="text-xs text-gray-500">Sales Value</div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

// ── Reconcile Button with confirm dialog ─────────────────────────────────────

function ReconcileButton({
  id,
  salespersonName,
  collected,
  deposited,
  bankDeposited,
  cashHandedOver,
  depositMethod,
  variance,
  depositRef,
  receivedBy,
  bankDeposits,
}: {
  id: string;
  salespersonName: string;
  collected: number;
  deposited: number;
  bankDeposited: number;
  cashHandedOver: number;
  depositMethod?: string;
  variance: number;
  depositRef?: string;
  receivedBy?: string;
  bankDeposits?: BankDeposit[];
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      api.put(`/cash/${id}/reconcile`, notes.trim() ? { notes: notes.trim() } : {}),
    onSuccess: () => {
      qc.refetchQueries({ queryKey: ['cash-records'] });
      qc.refetchQueries({ queryKey: ['cash-summary-today'] });
      setOpen(false);
      setNotes('');
    },
  });

  const hasVariance = Math.abs(variance) >= 0.01;

  if (!open) {
    return (
      <button
        className={`btn btn-sm ${hasVariance ? 'btn-secondary' : 'btn-primary'}`}
        onClick={() => setOpen(true)}
      >
        {hasVariance && <AlertTriangle size={12} />}
        Confirm & Reconcile
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-5 space-y-4">

        {/* Dialog header */}
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-semibold">Confirm Reconciliation — {salespersonName}</h3>
          <button
            onClick={() => { setOpen(false); setNotes(''); }}
            className="p-1 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600"
          >
            <X size={16} />
          </button>
        </div>

        {/* Amounts */}
        <div className="space-y-2">
          <div className="bg-green-50 border border-green-200 rounded-lg p-3 flex justify-between items-center">
            <span className="text-xs text-green-700 font-medium">Cash Collected</span>
            <span className="text-lg font-bold text-green-800">
              ETB {collected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </span>
          </div>

          {/* Deposit breakdown */}
          {depositMethod === 'SPLIT' ? (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 space-y-1.5">
              <div className="text-xs text-blue-700 font-medium mb-1">Deposit Breakdown</div>
              {/* Per-bank rows */}
              {bankDeposits && bankDeposits.length > 0 ? (
                bankDeposits.map((bd) => (
                  <div key={bd.id} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-1 text-blue-700">
                      <Landmark size={12} />
                      <span className="font-medium">{bd.bankName}</span>
                      <span className="font-mono text-xs text-blue-500 ml-1">({bd.depositRef})</span>
                    </span>
                    <span className="font-semibold text-blue-800">
                      ETB {bd.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                ))
              ) : (
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-1 text-blue-700">
                    <Landmark size={12} /> Bank
                    {depositRef && <span className="font-mono text-xs text-blue-500 ml-1">({depositRef})</span>}
                  </span>
                  <span className="font-semibold text-blue-800">
                    ETB {bankDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-1 text-green-700">
                  <Wallet size={12} /> Cash
                  {receivedBy && <span className="text-xs text-green-600 ml-1">({receivedBy})</span>}
                </span>
                <span className="font-semibold text-green-800">
                  ETB {cashHandedOver.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="border-t border-blue-200 pt-1.5 flex justify-between font-bold text-gray-800">
                <span className="flex items-center gap-1"><Shuffle size={12} /> Total Deposited</span>
                <span>ETB {deposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
            </div>
          ) : bankDeposits && bankDeposits.length > 1 ? (
            // Multi-bank BANK-only deposit
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 space-y-1.5">
              <div className="text-xs text-blue-700 font-medium mb-1">Bank Deposits</div>
              {bankDeposits.map((bd) => (
                <div key={bd.id} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-1 text-blue-700">
                    <Landmark size={12} />
                    <span className="font-medium">{bd.bankName}</span>
                    <span className="font-mono text-xs text-blue-500 ml-1">({bd.depositRef})</span>
                  </span>
                  <span className="font-semibold text-blue-800">
                    ETB {bd.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
              ))}
              <div className="border-t border-blue-200 pt-1.5 flex justify-between font-bold text-blue-800">
                <span>Total</span>
                <span>ETB {deposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
            </div>
          ) : (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 flex justify-between items-center">
              <span className="text-xs text-blue-700 font-medium flex items-center gap-1">
                {depositMethod === 'BANK' ? <Landmark size={12} /> : <Wallet size={12} />}
                {depositMethod === 'BANK'
                  ? `Bank Deposit${bankDeposits && bankDeposits[0]?.bankName ? ` · ${bankDeposits[0].bankName}` : ''}${depositRef ? ` · ${depositRef}` : ''}`
                  : `Cash to Finance${receivedBy ? ` · ${receivedBy}` : ''}`}
              </span>
              <span className="text-lg font-bold text-blue-800">
                ETB {deposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
            </div>
          )}

          {/* Variance line */}
          <div className={`border rounded-lg p-3 flex justify-between items-center ${
            hasVariance ? 'bg-red-50 border-red-300' : 'bg-gray-50 border-gray-200'
          }`}>
            <span className={`text-xs font-medium flex items-center gap-1 ${hasVariance ? 'text-red-700' : 'text-gray-600'}`}>
              {hasVariance && <AlertTriangle size={12} />}
              {hasVariance ? 'Cash Variance (shortfall)' : 'Variance'}
            </span>
            <span className={`text-lg font-bold ${hasVariance ? 'text-red-700' : 'text-gray-500'}`}>
              {hasVariance ? `ETB ${variance.toLocaleString(undefined, { minimumFractionDigits: 2 })}` : '✓ ETB 0.00'}
            </span>
          </div>

          {hasVariance && (
            <p className="text-xs text-red-600 px-1">
              ⚠ Shortfall of ETB {variance.toLocaleString(undefined, { minimumFractionDigits: 2 })} — confirm after investigating.
            </p>
          )}
        </div>

        {/* Accountant notes */}
        <div>
          <label className="label">
            Accountant Notes <span className="text-gray-400 font-normal">(optional)</span>
          </label>
          <textarea
            className="input resize-none"
            rows={2}
            placeholder="e.g. Verified against bank statement, variance approved..."
            value={notes}
            onChange={e => setNotes(e.target.value)}
            autoFocus
          />
        </div>

        {mutation.isError && (
          <div className="p-2 bg-red-50 border border-red-200 rounded text-red-600 text-xs">
            {(mutation.error as any)?.response?.data?.error || 'Failed to reconcile. Try again.'}
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <button
            className="btn-primary flex-1 justify-center"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
          >
            <CheckCircle size={14} />
            {mutation.isPending ? 'Confirming…' : 'Confirm & Reconcile'}
          </button>
          <button
            className="btn btn-secondary px-4"
            onClick={() => { setOpen(false); setNotes(''); }}
            disabled={mutation.isPending}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
