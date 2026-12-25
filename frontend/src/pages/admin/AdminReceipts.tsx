import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, subDays } from 'date-fns';
import { Printer } from 'lucide-react';
import api from '../../api/client';
import GINReceipt from '../../components/shared/GINReceipt';
import StockReturnReceipt from '../../components/shared/StockReturnReceipt';
import CashReceiptPrint from '../../components/shared/CashReceiptPrint';
import { CashRecord, User } from '../../types';

type ActiveTab = 'gin' | 'returns' | 'cash';

export default function AdminReceipts() {
  const today = format(new Date(), 'yyyy-MM-dd');
  const thirtyDaysAgo = format(subDays(new Date(), 30), 'yyyy-MM-dd');

  const [activeTab, setActiveTab] = useState<ActiveTab>('gin');
  const [startDate, setStartDate] = useState<string>(thirtyDaysAgo);
  const [endDate, setEndDate] = useState<string>(today);
  const [salespersonId, setSalespersonId] = useState<string>('');

  const [printGinId, setPrintGinId] = useState<string | null>(null);
  const [printReturnId, setPrintReturnId] = useState<string | null>(null);
  const [printCashId, setPrintCashId] = useState<string | null>(null);

  // Salesperson list for filter dropdown
  const { data: salespersons = [] } = useQuery<User[]>({
    queryKey: ['users-sp'],
    queryFn: () => api.get('/users?role=SALES_PERSON&isActive=true').then(r => r.data),
  });

  // GINs
  const { data: gins = [], isFetching: fetchingGins } = useQuery<any[]>({
    queryKey: ['gins-admin', startDate, endDate, salespersonId],
    queryFn: () => api.get('/inventory/goods-issues').then(r => r.data),
  });

  // Stock returns
  const { data: returns = [], isFetching: fetchingReturns } = useQuery<any[]>({
    queryKey: ['returns-admin', startDate, endDate, salespersonId],
    queryFn: () => api.get('/inventory/stock-returns').then(r => r.data),
  });

  // Cash records
  const { data: cashRecords = [], isFetching: fetchingCash } = useQuery<CashRecord[]>({
    queryKey: ['cash-admin', startDate, endDate, salespersonId],
    queryFn: () =>
      api
        .get(
          `/cash?${salespersonId ? `salespersonId=${salespersonId}&` : ''}startDate=${startDate}&endDate=${endDate}&limit=200`
        )
        .then(r => r.data?.data ?? []),
  });

  // Client-side filtering helpers
  function inRange(dateStr: string | undefined): boolean {
    if (!dateStr) return false;
    const d = dateStr.slice(0, 10);
    return d >= startDate && d <= endDate;
  }

  const filteredGins = gins.filter(gin => {
    const matchDate = inRange(gin.date);
    const matchSp = salespersonId === '' || gin.salespersonId === salespersonId;
    return matchDate && matchSp;
  });

  const filteredReturns = returns.filter(ret => {
    const matchDate = inRange(ret.createdAt);
    const matchSp = salespersonId === '' || ret.salespersonId === salespersonId;
    return matchDate && matchSp;
  });

  // Cash records are already filtered server-side by date/salesperson
  const filteredCash = cashRecords;

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div>
        <h1>Receipts &amp; Records</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          GIN, Stock Returns and Cash records — printable view
        </p>
      </div>

      {/* Filter bar */}
      <div className="card flex flex-wrap items-end gap-4">
        <div>
          <label className="label">From</label>
          <input
            type="date"
            className="input"
            value={startDate}
            max={endDate}
            onChange={e => setStartDate(e.target.value)}
          />
        </div>
        <div>
          <label className="label">To</label>
          <input
            type="date"
            className="input"
            value={endDate}
            min={startDate}
            max={today}
            onChange={e => setEndDate(e.target.value)}
          />
        </div>
        <div>
          <label className="label">Salesperson</label>
          <select
            className="input"
            value={salespersonId}
            onChange={e => setSalespersonId(e.target.value)}
          >
            <option value="">All</option>
            {salespersons.map(u => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.employeeCode})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabs */}
      <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden text-sm shadow-sm">
        <button
          type="button"
          className={`px-4 py-2 font-medium transition-colors ${activeTab === 'gin' ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
          onClick={() => setActiveTab('gin')}
        >
          GIN Records
        </button>
        <button
          type="button"
          className={`px-4 py-2 font-medium transition-colors border-l border-gray-200 ${activeTab === 'returns' ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
          onClick={() => setActiveTab('returns')}
        >
          Stock Returns
        </button>
        <button
          type="button"
          className={`px-4 py-2 font-medium transition-colors border-l border-gray-200 ${activeTab === 'cash' ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
          onClick={() => setActiveTab('cash')}
        >
          Cash Records
        </button>
      </div>

      {/* ── GIN Records Tab ── */}
      {activeTab === 'gin' && (
        <div className="card">
          <h2 className="text-base font-semibold mb-4">GIN Records</h2>
          {fetchingGins && filteredGins.length === 0 ? (
            <div className="flex justify-center py-8">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary-600" />
            </div>
          ) : filteredGins.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-8">No GIN records found for the selected filters.</p>
          ) : (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>GIN Number</th>
                    <th>Date</th>
                    <th>Salesperson</th>
                    <th>Route</th>
                    <th>Boxes</th>
                    <th>Status</th>
                    <th>Print</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGins.map((gin: any) => (
                    <tr key={gin.id}>
                      <td className="font-medium">{gin.ginNumber}</td>
                      <td className="text-sm text-gray-500">
                        {gin.date ? format(new Date(gin.date), 'dd MMM yyyy') : '—'}
                      </td>
                      <td>
                        <div>{gin.salesperson?.name ?? '—'}</div>
                        <div className="text-xs text-gray-400">{gin.salesperson?.employeeCode}</div>
                      </td>
                      <td>{gin.route?.name ?? '—'}</td>
                      <td>
                        {gin.items?.reduce((s: number, i: any) => s + (i.qtyBoxes ?? 0), 0) ?? '—'}
                      </td>
                      <td>
                        <span className={`badge ${gin.status === 'APPROVED' ? 'badge-green' : 'badge-yellow'}`}>
                          {gin.status}
                        </span>
                      </td>
                      <td>
                        {gin.status === 'APPROVED' ? (
                          <button
                            className="btn btn-secondary btn-sm flex items-center gap-1"
                            onClick={() => setPrintGinId(gin.id)}
                          >
                            <Printer size={13} /> Print
                          </button>
                        ) : (
                          <span className="text-xs text-gray-300">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── Stock Returns Tab ── */}
      {activeTab === 'returns' && (
        <div className="card">
          <h2 className="text-base font-semibold mb-4">Stock Returns</h2>
          {fetchingReturns && filteredReturns.length === 0 ? (
            <div className="flex justify-center py-8">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary-600" />
            </div>
          ) : filteredReturns.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-8">No stock return records found for the selected filters.</p>
          ) : (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Return Number</th>
                    <th>Date</th>
                    <th>Salesperson</th>
                    <th>Items</th>
                    <th>Status</th>
                    <th>Print</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReturns.map((ret: any) => (
                    <tr key={ret.id}>
                      <td className="font-medium">{ret.returnNumber}</td>
                      <td className="text-sm text-gray-500">
                        {ret.createdAt ? format(new Date(ret.createdAt), 'dd MMM yyyy') : '—'}
                      </td>
                      <td>
                        <div>{ret.salesperson?.name ?? '—'}</div>
                        <div className="text-xs text-gray-400">{ret.salesperson?.employeeCode}</div>
                      </td>
                      <td>{ret.items?.length ?? '—'}</td>
                      <td>
                        <span className={`badge ${ret.status === 'CONFIRMED' ? 'badge-green' : 'badge-yellow'}`}>
                          {ret.status}
                        </span>
                      </td>
                      <td>
                        {ret.status === 'CONFIRMED' ? (
                          <button
                            className="btn btn-secondary btn-sm flex items-center gap-1"
                            onClick={() => setPrintReturnId(ret.id)}
                          >
                            <Printer size={13} /> Print
                          </button>
                        ) : (
                          <span className="text-xs text-gray-300">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── Cash Records Tab ── */}
      {activeTab === 'cash' && (
        <div className="card">
          <h2 className="text-base font-semibold mb-4">Cash Records</h2>
          {fetchingCash && filteredCash.length === 0 ? (
            <div className="flex justify-center py-8">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary-600" />
            </div>
          ) : filteredCash.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-8">No cash records found for the selected filters.</p>
          ) : (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Salesperson</th>
                    <th>Date</th>
                    <th>Collected ETB</th>
                    <th>Deposited ETB</th>
                    <th>Variance</th>
                    <th>Status</th>
                    <th>Print</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCash.map((r: CashRecord) => {
                    const isReconciled = !!r.reconciledAt;
                    return (
                      <tr key={r.id}>
                        <td>
                          <div>{r.salesperson?.name ?? '—'}</div>
                          <div className="text-xs text-gray-400">{r.salesperson?.employeeCode}</div>
                        </td>
                        <td className="text-sm text-gray-500">
                          {format(new Date(r.recordDate), 'dd MMM yyyy')}
                        </td>
                        <td className="text-green-700 font-semibold">
                          ETB {r.cashCollected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </td>
                        <td className="text-blue-700 font-semibold">
                          {r.cashDeposited > 0
                            ? `ETB ${r.cashDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                            : <span className="text-gray-300">—</span>}
                        </td>
                        <td className={r.variance > 0 ? 'text-red-600 font-semibold' : 'text-green-600'}>
                          {r.variance > 0
                            ? `ETB ${r.variance.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                            : '✓ 0.00'}
                        </td>
                        <td>
                          <span className={`badge ${isReconciled ? 'badge-green' : 'badge-yellow'}`}>
                            {isReconciled ? 'Reconciled' : 'Pending'}
                          </span>
                        </td>
                        <td>
                          {isReconciled ? (
                            <button
                              className="btn btn-secondary btn-sm flex items-center gap-1"
                              onClick={() => setPrintCashId(r.id)}
                            >
                              <Printer size={13} /> Print
                            </button>
                          ) : (
                            <span className="text-xs text-gray-300">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Print overlays */}
      {printGinId && <GINReceipt id={printGinId} onClose={() => setPrintGinId(null)} />}
      {printReturnId && <StockReturnReceipt id={printReturnId} onClose={() => setPrintReturnId(null)} />}
      {printCashId && <CashReceiptPrint id={printCashId} onClose={() => setPrintCashId(null)} />}
    </div>
  );
}
