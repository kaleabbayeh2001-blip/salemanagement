import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, Package, ArrowLeftRight, ClipboardList } from 'lucide-react';
import { format } from 'date-fns';
import api from '../../api/client';
import PrintLayout from '../../components/shared/PrintLayout';

const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2 });

interface SpProduct {
  productId: string; productName: string; sku: string;
  issuedBoxes: number; soldBoxes: number; returnedBoxes: number;
  remaining: number;
  retailBoxes: number; retailValue: number;
  wholesaleBoxes: number; wholesaleValue: number;
  lineValue: number;
}
interface SpRow {
  salespersonId: string; salespersonName: string; employeeCode: string;
  products: SpProduct[];
  totalIssued: number; totalSold: number; totalReturned: number;
  totalRemaining: number; totalValue: number;
  cash: { collected: number; deposited: number; variance: number };
}
interface SpData { date: string; salespersons: SpRow[]; grandTotal: any; }
interface StoreData { date: string; goodsIssues: any[]; stockReturns: any[]; }
interface ObData { date: string; storekeepersReport: any; accountantReport: any; obReports: any[]; }
interface SPUser { id: string; name: string; employeeCode: string; }

export default function AdminDailyReport() {
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [selectedSpId, setSelectedSpId] = useState<string>('');
  const [showPrint, setShowPrint] = useState(false);

  const { data: spData, isLoading: spLoading } = useQuery<SpData>({
    queryKey: ['sp-daily', date],
    queryFn: async () => (await api.get(`/reports/sp-daily?date=${date}`)).data,
  });

  const { data: storeData, isLoading: storeLoading } = useQuery<StoreData>({
    queryKey: ['storekeeper-daily', date],
    queryFn: async () => (await api.get(`/reports/storekeeper-daily?date=${date}`)).data,
  });

  const { data: obData, isLoading: obLoading } = useQuery<ObData>({
    queryKey: ['admin-daily', date],
    queryFn: async () => (await api.get(`/reports/admin-daily?date=${date}`)).data,
  });

  const { data: spUsers } = useQuery<SPUser[]>({
    queryKey: ['sp-users'],
    queryFn: async () => (await api.get('/users?role=SALES_PERSON&isActive=true')).data,
  });

  const isLoading = spLoading || storeLoading || obLoading;

  // Filtered slices
  const filteredGoodsIssues = storeData
    ? selectedSpId
      ? storeData.goodsIssues.filter((gi: any) => gi.salespersonId === selectedSpId)
      : storeData.goodsIssues
    : [];

  const filteredStockReturns = storeData
    ? selectedSpId
      ? storeData.stockReturns.filter((sr: any) => sr.salespersonId === selectedSpId)
      : storeData.stockReturns
    : [];

  const filteredSPs = spData
    ? selectedSpId
      ? spData.salespersons.filter(sp => sp.salespersonId === selectedSpId)
      : spData.salespersons
    : [];

  const selectedSpName = selectedSpId
    ? (spUsers?.find(u => u.id === selectedSpId)?.name ?? '')
    : '';

  const filteredSubtotal = {
    totalIssued:    filteredSPs.reduce((s, sp) => s + sp.totalIssued, 0),
    totalSold:      filteredSPs.reduce((s, sp) => s + sp.totalSold, 0),
    totalReturned:  filteredSPs.reduce((s, sp) => s + sp.totalReturned, 0),
    totalRemaining: filteredSPs.reduce((s, sp) => s + sp.totalRemaining, 0),
    totalValue:     filteredSPs.reduce((s, sp) => s + sp.totalValue, 0),
    cashCollected:  filteredSPs.reduce((s, sp) => s + sp.cash.collected, 0),
    cashDeposited:  filteredSPs.reduce((s, sp) => s + sp.cash.deposited, 0),
    cashVariance:   filteredSPs.reduce((s, sp) => s + sp.cash.variance, 0),
  };

  const grandTotal = selectedSpId ? filteredSubtotal : spData?.grandTotal;

  const th = (right = false): React.CSSProperties => ({
    textAlign: right ? 'right' : 'left', padding: '4px 6px',
    borderBottom: '1px solid #ccc', background: '#f3f4f6', fontSize: 11,
  });
  const td = (right = false): React.CSSProperties => ({
    padding: '3px 6px', textAlign: right ? 'right' : 'left',
    borderBottom: '1px solid #eee', fontSize: 11,
  });

  const reportContent = (isPrint = false) => {
    const sectionTitle = (title: string) => isPrint
      ? <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 10, marginTop: 20, borderBottom: '2px solid #333', paddingBottom: 4 }}>{title}</div>
      : <h2 className="text-base font-semibold text-gray-800 mt-2 mb-3 flex items-center gap-2">{title}</h2>;

    return (
      <div style={isPrint ? { fontFamily: 'Arial, sans-serif', fontSize: 12 } : undefined} className={isPrint ? undefined : 'space-y-4'}>
        {isPrint && (
          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <div style={{ fontWeight: 700, fontSize: 20 }}>Four P Trading PLC</div>
            <div style={{ fontWeight: 600, fontSize: 15, marginTop: 4 }}>Daily Operations Report</div>
            <div style={{ color: '#555', marginTop: 4 }}>
              Date: {format(new Date(date + 'T00:00:00'), 'dd MMMM yyyy')}
              {selectedSpName && ` — ${selectedSpName}`}
            </div>
            <div style={{ borderBottom: '3px solid #000', marginTop: 12 }} />
          </div>
        )}

        {/* ── SECTION 1: Storekeeper — GINs & Returns ── */}
        <div className={isPrint ? undefined : 'card'}>
          {!isPrint && <h2 className="text-base font-semibold mb-3 flex items-center gap-2"><Package size={16} className="text-blue-500" />Storekeeper — Goods Issued & Returns</h2>}
          {isPrint && sectionTitle('STOREKEEPER — Goods Issued & Returns')}

          {filteredGoodsIssues.length === 0 ? (
            <p className={isPrint ? undefined : 'text-sm text-gray-400 py-2'} style={isPrint ? { color: '#888' } : undefined}>No goods issued.</p>
          ) : filteredGoodsIssues.map((gin: any) => (
            <div key={gin.ginNumber} style={isPrint ? { marginBottom: 12, pageBreakInside: 'avoid' } : undefined}
              className={isPrint ? undefined : 'mb-3 p-3 bg-gray-50 rounded-lg border border-gray-100'}>
              <div className={isPrint ? undefined : 'text-sm font-semibold mb-1'} style={isPrint ? { fontWeight: 600, marginBottom: 4 } : undefined}>
                {gin.ginNumber} — SP: {gin.salesperson?.name} · Route: {gin.route?.name} · {format(new Date(gin.date), 'HH:mm')}
              </div>
              <table className={isPrint ? undefined : 'w-full text-xs'} style={isPrint ? { width: '100%', borderCollapse: 'collapse' } : undefined}>
                <thead><tr>
                  <th className={isPrint ? undefined : 'text-left px-2 py-1 text-gray-500'} style={th()}>Product</th>
                  <th className={isPrint ? undefined : 'text-left px-2 py-1 text-gray-500'} style={th()}>Batch</th>
                  <th className={isPrint ? undefined : 'text-right px-2 py-1 text-gray-500'} style={th(true)}>Qty (Boxes)</th>
                </tr></thead>
                <tbody>
                  {gin.items.map((item: any, i: number) => (
                    <tr key={i} className={isPrint ? undefined : 'border-t border-gray-100'} style={td()}>
                      <td className={isPrint ? undefined : 'px-2 py-1'} style={td()}>{item.productName}</td>
                      <td className={isPrint ? undefined : 'px-2 py-1 text-gray-400'} style={td()}>{item.batchNumber}</td>
                      <td className={isPrint ? undefined : 'px-2 py-1 text-right font-semibold'} style={td(true)}>{item.qtyBoxes}</td>
                    </tr>
                  ))}
                  <tr className={isPrint ? undefined : 'border-t-2 border-gray-200 font-bold'} style={{ borderTop: '1px solid #999', fontWeight: 700 }}>
                    <td colSpan={2} className={isPrint ? undefined : 'px-2 py-1'} style={td()}>Total</td>
                    <td className={isPrint ? undefined : 'px-2 py-1 text-right'} style={td(true)}>{gin.totalBoxes}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ))}

          <div className={isPrint ? undefined : 'mt-3'}>
            {!isPrint && <h3 className="text-sm font-semibold mb-2 flex items-center gap-1 text-orange-600"><ArrowLeftRight size={14} />Returns Confirmed</h3>}
            {isPrint && <div style={{ fontWeight: 600, marginTop: 10, marginBottom: 6 }}>Returns Confirmed</div>}
            {filteredStockReturns.length === 0 ? (
              <p className={isPrint ? undefined : 'text-sm text-gray-400'} style={isPrint ? { color: '#888' } : undefined}>No returns confirmed.</p>
            ) : filteredStockReturns.map((ret: any) => (
              <div key={ret.returnNumber} style={isPrint ? { marginBottom: 10, pageBreakInside: 'avoid' } : undefined}
                className={isPrint ? undefined : 'mb-3 p-3 bg-orange-50 rounded-lg border border-orange-100'}>
                <div className={isPrint ? undefined : 'text-sm font-semibold mb-1'} style={isPrint ? { fontWeight: 600, marginBottom: 4 } : undefined}>
                  {ret.returnNumber} — SP: {ret.salesperson?.name}
                  {ret.reviewedAt && ` · ${format(new Date(ret.reviewedAt), 'HH:mm')}`}
                </div>
                <table className={isPrint ? undefined : 'w-full text-xs'} style={isPrint ? { width: '100%', borderCollapse: 'collapse' } : undefined}>
                  <thead><tr>
                    <th className={isPrint ? undefined : 'text-left px-2 py-1 text-gray-500'} style={th()}>Product</th>
                    <th className={isPrint ? undefined : 'text-right px-2 py-1 text-gray-500'} style={th(true)}>Requested</th>
                    <th className={isPrint ? undefined : 'text-right px-2 py-1 text-gray-500'} style={th(true)}>Confirmed</th>
                  </tr></thead>
                  <tbody>
                    {ret.items.map((item: any, i: number) => (
                      <tr key={i} className={isPrint ? undefined : 'border-t border-gray-100'} style={td()}>
                        <td className={isPrint ? undefined : 'px-2 py-1'} style={td()}>{item.productName}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right'} style={td(true)}>{item.requestedQty}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right font-semibold text-green-700'} style={{ ...td(true), fontWeight: 600 }}>{item.confirmedQty ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>

        {/* ── SECTION 2: Sales & Cash — from sp-daily ── */}
        <div className={isPrint ? undefined : 'card'}>
          {!isPrint && <h2 className="text-base font-semibold mb-3 flex items-center gap-2">📦 Sales & Stock — Per Salesperson</h2>}
          {isPrint && sectionTitle('SALES & STOCK — Per Salesperson')}

          {filteredSPs.length === 0 ? (
            <p className={isPrint ? undefined : 'text-sm text-gray-400 py-2'} style={isPrint ? { color: '#888' } : undefined}>No sales activity.</p>
          ) : (
            <>
              {filteredSPs.map((sp: SpRow) => (
                <div key={sp.salespersonId} style={isPrint ? { marginBottom: 16, pageBreakInside: 'avoid' } : undefined}
                  className={isPrint ? undefined : 'mb-4 p-3 bg-gray-50 rounded-lg border border-gray-100'}>
                  <div className={isPrint ? undefined : 'font-semibold mb-2'} style={isPrint ? { fontWeight: 600, marginBottom: 6 } : undefined}>
                    {sp.salespersonName} ({sp.employeeCode})
                  </div>
                  <table className={isPrint ? undefined : 'w-full text-xs'} style={isPrint ? { width: '100%', borderCollapse: 'collapse' } : undefined}>
                    <thead><tr>
                      {['Product', 'Issued', 'Retail Boxes', 'Retail Value', 'Wholesale Boxes', 'Wholesale Value', 'Returned', 'Remaining', 'Total Value'].map((h, i) => (
                        <th key={h} className={isPrint ? undefined : `text-${i > 0 ? 'right' : 'left'} px-2 py-1 text-gray-500`} style={th(i > 0)}>{h}</th>
                      ))}
                    </tr></thead>
                    <tbody>
                      {sp.products.map((p: SpProduct) => (
                        <tr key={p.productId} className={isPrint ? undefined : 'border-t border-gray-100'} style={td()}>
                          <td className={isPrint ? undefined : 'px-2 py-1'} style={td()}>{p.productName}</td>
                          <td className={isPrint ? undefined : 'px-2 py-1 text-right'} style={td(true)}>{p.issuedBoxes}</td>
                          <td className={isPrint ? undefined : 'px-2 py-1 text-right font-bold text-green-700'} style={{ ...td(true), fontWeight: 700, color: '#15803d' }}>{p.retailBoxes}</td>
                          <td className={isPrint ? undefined : 'px-2 py-1 text-right text-green-700'} style={{ ...td(true), color: '#15803d' }}>{fmt(p.retailValue)}</td>
                          <td className={isPrint ? undefined : 'px-2 py-1 text-right font-bold text-purple-700'} style={{ ...td(true), fontWeight: 700, color: '#7e22ce' }}>{p.wholesaleBoxes}</td>
                          <td className={isPrint ? undefined : 'px-2 py-1 text-right text-purple-700'} style={{ ...td(true), color: '#7e22ce' }}>{fmt(p.wholesaleValue)}</td>
                          <td className={isPrint ? undefined : 'px-2 py-1 text-right text-orange-600'} style={{ ...td(true), color: p.returnedBoxes > 0 ? '#ea580c' : undefined }}>{p.returnedBoxes}</td>
                          <td className={isPrint ? undefined : `px-2 py-1 text-right font-semibold ${p.remaining > 0 ? 'text-red-600' : 'text-gray-400'}`} style={{ ...td(true), fontWeight: 600, color: p.remaining > 0 ? '#dc2626' : '#9ca3af' }}>{p.remaining}</td>
                          <td className={isPrint ? undefined : 'px-2 py-1 text-right font-semibold'} style={{ ...td(true), fontWeight: 600 }}>{fmt(p.lineValue)}</td>
                        </tr>
                      ))}
                      <tr className={isPrint ? undefined : 'border-t-2 border-gray-200 font-bold'} style={{ borderTop: '1px solid #999', fontWeight: 700 }}>
                        <td className={isPrint ? undefined : 'px-2 py-1'} style={td()}>Total</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right'} style={td(true)}>{sp.totalIssued}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right text-green-700'} style={{ ...td(true), color: '#15803d' }}>{sp.products.reduce((s: number, p: SpProduct) => s + p.retailBoxes, 0)}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right text-green-700'} style={{ ...td(true), color: '#15803d' }}>{fmt(sp.products.reduce((s: number, p: SpProduct) => s + p.retailValue, 0))}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right text-purple-700'} style={{ ...td(true), color: '#7e22ce' }}>{sp.products.reduce((s: number, p: SpProduct) => s + p.wholesaleBoxes, 0)}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right text-purple-700'} style={{ ...td(true), color: '#7e22ce' }}>{fmt(sp.products.reduce((s: number, p: SpProduct) => s + p.wholesaleValue, 0))}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right text-orange-700'} style={{ ...td(true), color: '#c2410c' }}>{sp.totalReturned}</td>
                        <td className={isPrint ? undefined : `px-2 py-1 text-right ${sp.totalRemaining > 0 ? 'text-red-600' : 'text-gray-400'}`} style={{ ...td(true), color: sp.totalRemaining > 0 ? '#dc2626' : '#9ca3af' }}>{sp.totalRemaining}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right'} style={td(true)}>{fmt(sp.totalValue)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <div className={isPrint ? undefined : 'mt-2 flex gap-4 text-xs text-gray-600'} style={isPrint ? { marginTop: 6, fontSize: 10, display: 'flex', gap: 16 } : undefined}>
                    <span>Cash Collected: <strong style={{ color: '#15803d' }}>ETB {fmt(sp.cash.collected)}</strong></span>
                    <span>Deposited: <strong style={{ color: '#1d4ed8' }}>ETB {fmt(sp.cash.deposited)}</strong></span>
                    <span>Variance: <strong style={{ color: sp.cash.variance > 0 ? '#dc2626' : '#6b7280' }}>{sp.cash.variance > 0 ? `ETB ${fmt(sp.cash.variance)}` : '✓ 0.00'}</strong></span>
                  </div>
                </div>
              ))}

              {/* Grand / filtered total */}
              {grandTotal && (
                <div className={isPrint ? undefined : 'p-3 bg-blue-50 border-2 border-blue-200 rounded-lg font-semibold text-sm'}
                  style={isPrint ? { padding: 8, border: '2px solid #333', fontWeight: 700, marginTop: 8 } : undefined}>
                  <div className={isPrint ? undefined : 'text-xs text-gray-500 mb-1'} style={isPrint ? { fontSize: 10, marginBottom: 4 } : undefined}>
                    {selectedSpId ? `Total — ${selectedSpName}` : 'Grand Total'}
                  </div>
                  <div className={isPrint ? undefined : 'flex flex-wrap gap-4'} style={isPrint ? { display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 11 } : undefined}>
                    <span>Issued: {grandTotal.totalIssued}</span>
                    <span style={{ color: '#1d4ed8' }}>Sold: {grandTotal.totalSold}</span>
                    <span style={{ color: '#ea580c' }}>Returned: {grandTotal.totalReturned}</span>
                    <span style={{ color: grandTotal.totalRemaining > 0 ? '#dc2626' : '#9ca3af' }}>Remaining: {grandTotal.totalRemaining}</span>
                    <span>Value: ETB {fmt(grandTotal.totalValue)}</span>
                    <span style={{ color: '#15803d' }}>Cash: ETB {fmt(grandTotal.cashCollected)}</span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* ── SECTION 3: OB Visit Reports — only shown when no SP filter ── */}
        {!selectedSpId && (
          <div className={isPrint ? undefined : 'card'}>
            {!isPrint && <h2 className="text-base font-semibold mb-3 flex items-center gap-2"><ClipboardList size={16} className="text-teal-500" />Order Bookers — Visit Reports</h2>}
            {isPrint && sectionTitle('ORDER BOOKERS — Visit Reports')}

            {!obData || obData.obReports.length === 0 ? (
              <p className={isPrint ? undefined : 'text-sm text-gray-400 py-2'} style={isPrint ? { color: '#888' } : undefined}>No OB activity recorded.</p>
            ) : obData.obReports.map((ob: any) => (
              <div key={ob.orderBooker.id} style={isPrint ? { marginBottom: 8 } : undefined} className={isPrint ? undefined : 'mb-2'}>
                <div className={isPrint ? undefined : 'font-semibold text-gray-800'} style={isPrint ? { fontWeight: 600 } : undefined}>
                  {ob.orderBooker.name} ({ob.orderBooker.employeeCode}) — {ob.allVisits.length} visits, {ob.productiveVisits.length} productive
                </div>
              </div>
            ))}
          </div>
        )}

        {isPrint && (
          <div style={{ marginTop: 48, display: 'flex', justifyContent: 'space-between' }}>
            <div style={{ textAlign: 'center', width: '30%' }}><div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>Storekeeper</div></div>
            <div style={{ textAlign: 'center', width: '30%' }}><div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>Accountant</div></div>
            <div style={{ textAlign: 'center', width: '30%' }}><div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>General Manager</div></div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1>Daily Operations Report</h1>
          <p className="text-sm text-gray-500 mt-0.5">Combined: goods issued, sales & stock, OB visits</p>
        </div>
        <button className="btn btn-primary flex items-center gap-2" disabled={isLoading} onClick={() => setShowPrint(true)}>
          <Printer size={16} /> Print{selectedSpId && selectedSpName ? ` — ${selectedSpName}` : ''}
        </button>
      </div>

      <div className="card flex flex-wrap items-end gap-4">
        <div>
          <label className="label">Report Date</label>
          <input type="date" className="input" value={date} onChange={e => setDate(e.target.value)} />
        </div>
        <div>
          <label className="label">Salesperson</label>
          <select
            className="input"
            value={selectedSpId}
            onChange={e => setSelectedSpId(e.target.value)}
          >
            <option value="">All Salespersons</option>
            {(spUsers ?? []).map(u => (
              <option key={u.id} value={u.id}>{u.name} ({u.employeeCode})</option>
            ))}
          </select>
        </div>
      </div>

      {isLoading && (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      )}

      {!isLoading && reportContent(false)}

      {showPrint && !isLoading && (
        <PrintLayout onClose={() => setShowPrint(false)}>
          {reportContent(true)}
        </PrintLayout>
      )}
    </div>
  );
}
