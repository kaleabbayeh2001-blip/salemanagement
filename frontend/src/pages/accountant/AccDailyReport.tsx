import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { format } from 'date-fns';
import api from '../../api/client';
import PrintLayout from '../../components/shared/PrintLayout';

interface ProductRow {
  productId: string; productName: string; sku: string;
  issuedBoxes: number; returnedBoxes: number; soldBoxes: number;
  retailBoxes: number; retailValue: number;
  wholesaleBoxes: number; wholesaleValue: number;
  lineValue: number;
}
interface SPReport {
  salespersonId: string; salespersonName: string; employeeCode: string;
  products: ProductRow[];
  totalIssued: number; totalReturned: number; totalSold: number; totalValue: number;
  cash: { collected: number; deposited: number; variance: number; isReconciled: boolean };
}
interface GrandTotal {
  totalIssued: number; totalReturned: number; totalSold: number; totalValue: number;
  cashCollected: number; cashDeposited: number; cashVariance: number;
}
interface ReportData { date: string; salespersons: SPReport[]; grandTotal: GrandTotal; }

const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2 });

function SPSection({ sp, isPrint }: { sp: SPReport; isPrint: boolean }) {
  const thStyle = isPrint
    ? { textAlign: 'left' as const, padding: '4px 6px', borderBottom: '1px solid #ccc', background: '#f3f4f6', fontSize: 11 }
    : undefined;
  const tdStyle = (right = false) => isPrint
    ? { padding: '3px 6px', textAlign: right ? 'right' as const : 'left' as const, borderBottom: '1px solid #eee', fontSize: 11 }
    : undefined;

  return (
    <div style={isPrint ? { marginBottom: 24, pageBreakInside: 'avoid' } : undefined}
      className={isPrint ? undefined : 'card'}>
      <div className={isPrint ? undefined : 'flex items-center justify-between mb-3'} style={isPrint ? { marginBottom: 8 } : undefined}>
        <div className={isPrint ? undefined : 'font-semibold text-gray-900'} style={isPrint ? { fontWeight: 700, fontSize: 13 } : undefined}>
          {sp.salespersonName}
          <span className={isPrint ? undefined : 'text-sm text-gray-400 ml-2 font-normal'} style={isPrint ? { fontWeight: 400, marginLeft: 8, color: '#666', fontSize: 11 } : undefined}>
            ({sp.employeeCode})
          </span>
        </div>
      </div>

      <table className={isPrint ? undefined : 'w-full text-sm'} style={isPrint ? { width: '100%', borderCollapse: 'collapse' } : undefined}>
        <thead>
          <tr className={isPrint ? undefined : 'bg-gray-50 text-xs text-gray-500'}>
            <th className={isPrint ? undefined : 'text-left px-3 py-2'} style={thStyle}>Product</th>
            <th className={isPrint ? undefined : 'text-left px-3 py-2'} style={thStyle}>SKU</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2'} style={{ ...thStyle, textAlign: 'right' }}>Issued</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2'} style={{ ...thStyle, textAlign: 'right' }}>Returned</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 text-green-700'} style={{ ...thStyle, textAlign: 'right', color: '#15803d' }}>Retail Boxes</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 text-green-700'} style={{ ...thStyle, textAlign: 'right', color: '#15803d' }}>Retail Value</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 text-purple-700'} style={{ ...thStyle, textAlign: 'right', color: '#7e22ce' }}>Wholesale Boxes</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 text-purple-700'} style={{ ...thStyle, textAlign: 'right', color: '#7e22ce' }}>Wholesale Value</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 font-semibold'} style={{ ...thStyle, textAlign: 'right' }}>Total Value</th>
          </tr>
        </thead>
        <tbody>
          {sp.products.map((p) => (
            <tr key={p.productId} className={isPrint ? undefined : 'border-t border-gray-100'} style={tdStyle()}>
              <td className={isPrint ? undefined : 'px-3 py-2'} style={tdStyle()}>{p.productName}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-gray-500 text-xs'} style={tdStyle()}>{p.sku}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right text-gray-600'} style={tdStyle(true)}>{p.issuedBoxes}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right text-orange-600'} style={{ ...tdStyle(true), color: p.returnedBoxes > 0 ? '#ea580c' : undefined }}>{p.returnedBoxes}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right font-bold text-green-700'} style={{ ...tdStyle(true), fontWeight: 700, color: '#15803d' }}>{p.retailBoxes}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right text-green-700'} style={{ ...tdStyle(true), color: '#15803d' }}>{fmt(p.retailValue)}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right font-bold text-purple-700'} style={{ ...tdStyle(true), fontWeight: 700, color: '#7e22ce' }}>{p.wholesaleBoxes}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right text-purple-700'} style={{ ...tdStyle(true), color: '#7e22ce' }}>{fmt(p.wholesaleValue)}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right font-semibold'} style={{ ...tdStyle(true), fontWeight: 600 }}>{fmt(p.lineValue)}</td>
            </tr>
          ))}
          <tr className={isPrint ? undefined : 'border-t-2 border-gray-300 bg-blue-50 font-bold text-sm'}
            style={isPrint ? { borderTop: '2px solid #333', fontWeight: 700 } : undefined}>
            <td colSpan={2} className={isPrint ? undefined : 'px-3 py-2'} style={isPrint ? { padding: '4px 6px' } : undefined}>Total</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right'} style={{ padding: '4px 6px', textAlign: 'right' }}>{sp.totalIssued}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right text-orange-700'} style={{ padding: '4px 6px', textAlign: 'right', color: '#c2410c' }}>{sp.totalReturned}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right text-green-700'} style={{ padding: '4px 6px', textAlign: 'right', color: '#15803d' }}>{sp.products.reduce((s, p) => s + p.retailBoxes, 0)}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right text-green-700'} style={{ padding: '4px 6px', textAlign: 'right', color: '#15803d' }}>{fmt(sp.products.reduce((s, p) => s + p.retailValue, 0))}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right text-purple-700'} style={{ padding: '4px 6px', textAlign: 'right', color: '#7e22ce' }}>{sp.products.reduce((s, p) => s + p.wholesaleBoxes, 0)}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right text-purple-700'} style={{ padding: '4px 6px', textAlign: 'right', color: '#7e22ce' }}>{fmt(sp.products.reduce((s, p) => s + p.wholesaleValue, 0))}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right'} style={{ padding: '4px 6px', textAlign: 'right' }}>{fmt(sp.totalValue)}</td>
          </tr>
        </tbody>
      </table>

      {/* Cash summary below the product table */}
      <div className={isPrint ? undefined : 'mt-3 pt-3 border-t border-gray-100 grid grid-cols-3 gap-3'}
        style={isPrint ? { marginTop: 8, paddingTop: 6, borderTop: '1px solid #ddd', display: 'flex', gap: 24, fontSize: 11 } : undefined}>
        <div className={isPrint ? undefined : 'text-center p-2 bg-green-50 rounded-lg'}>
          <div className={isPrint ? undefined : 'text-xs text-gray-500'} style={isPrint ? { color: '#555' } : undefined}>Cash Collected</div>
          <div className={isPrint ? undefined : 'font-bold text-green-700'} style={isPrint ? { fontWeight: 700, color: '#15803d' } : undefined}>ETB {fmt(sp.cash.collected)}</div>
        </div>
        <div className={isPrint ? undefined : 'text-center p-2 bg-blue-50 rounded-lg'}>
          <div className={isPrint ? undefined : 'text-xs text-gray-500'} style={isPrint ? { color: '#555' } : undefined}>Cash Deposited</div>
          <div className={isPrint ? undefined : 'font-bold text-blue-700'} style={isPrint ? { fontWeight: 700, color: '#1d4ed8' } : undefined}>ETB {fmt(sp.cash.deposited)}</div>
          {sp.cash.deposited > 0 && (
            <div
              className={isPrint ? undefined : `text-xs mt-0.5 font-medium ${sp.cash.isReconciled ? 'text-green-600' : 'text-orange-500'}`}
              style={isPrint ? { fontSize: 9, marginTop: 2, color: sp.cash.isReconciled ? '#16a34a' : '#f97316' } : undefined}
            >
              {sp.cash.isReconciled ? '✓ Confirmed by Accountant' : '⚠ Pending Confirmation'}
            </div>
          )}
        </div>
        <div className={isPrint ? undefined : `text-center p-2 rounded-lg ${sp.cash.variance > 0 ? 'bg-red-50' : 'bg-gray-50'}`}>
          <div className={isPrint ? undefined : 'text-xs text-gray-500'} style={isPrint ? { color: '#555' } : undefined}>Variance</div>
          <div className={isPrint ? undefined : `font-bold ${sp.cash.variance > 0 ? 'text-red-600' : 'text-gray-500'}`}
            style={isPrint ? { fontWeight: 700, color: sp.cash.variance > 0 ? '#dc2626' : '#6b7280' } : undefined}>
            {sp.cash.variance > 0 ? `ETB ${fmt(sp.cash.variance)}` : '✓ 0.00'}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AccDailyReport() {
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [showPrint, setShowPrint] = useState(false);

  const { data, isLoading } = useQuery<ReportData>({
    queryKey: ['accountant-daily', date],
    queryFn: async () => (await api.get(`/reports/accountant-daily?date=${date}`)).data,
  });

  const reportContent = (isPrint = false) => (
    <div style={isPrint ? { fontFamily: 'Arial, sans-serif', fontSize: 12 } : undefined}>
      {isPrint && (
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontWeight: 700, fontSize: 18 }}>Four P Trading PLC</div>
          <div style={{ fontWeight: 600, fontSize: 14, marginTop: 4 }}>Accountant Daily Report</div>
          <div style={{ color: '#555', marginTop: 4 }}>
            Date: {format(new Date(date + 'T00:00:00'), 'dd MMMM yyyy')}
          </div>
          <div style={{ borderBottom: '2px solid #000', marginTop: 12 }} />
        </div>
      )}

      {!data || data.salespersons.length === 0 ? (
        <div className={isPrint ? undefined : 'card text-center py-10 text-gray-400'}>
          No activity recorded for this date.
        </div>
      ) : (
        <>
          {data.salespersons.map(sp => (
            <SPSection key={sp.salespersonId} sp={sp} isPrint={isPrint} />
          ))}

          {/* Grand Total */}
          <div className={isPrint ? undefined : 'card border-2 border-gray-300 bg-gray-50'}
            style={isPrint ? { marginTop: 16, padding: 12, border: '2px solid #333', pageBreakInside: 'avoid' } : undefined}>
            <div className={isPrint ? undefined : 'font-bold text-gray-800 mb-3'} style={isPrint ? { fontWeight: 700, fontSize: 14, marginBottom: 8 } : undefined}>
              Grand Total — All Salespersons
            </div>
            <div className={isPrint ? undefined : 'grid grid-cols-2 sm:grid-cols-4 gap-3'} style={isPrint ? { display: 'flex', gap: 24, flexWrap: 'wrap', fontSize: 11 } : undefined}>
              {[
                { label: 'Total Issued', value: data.grandTotal.totalIssued, unit: 'boxes', color: 'text-gray-700' },
                { label: 'Total Returned', value: data.grandTotal.totalReturned, unit: 'boxes', color: 'text-orange-600' },
                { label: 'Total Sold', value: data.grandTotal.totalSold, unit: 'boxes', color: 'text-blue-700' },
                { label: 'Total Value', value: `ETB ${fmt(data.grandTotal.totalValue)}`, color: 'text-green-700' },
                { label: 'Cash Collected', value: `ETB ${fmt(data.grandTotal.cashCollected)}`, color: 'text-green-700' },
                { label: 'Cash Deposited', value: `ETB ${fmt(data.grandTotal.cashDeposited)}`, color: 'text-blue-700' },
                { label: 'Cash Variance', value: data.grandTotal.cashVariance > 0 ? `ETB ${fmt(data.grandTotal.cashVariance)}` : '✓ 0.00', color: data.grandTotal.cashVariance > 0 ? 'text-red-600' : 'text-gray-500' },
              ].map(item => (
                <div key={item.label} className={isPrint ? undefined : 'text-center p-2 bg-white rounded-lg border border-gray-200'}>
                  <div className={isPrint ? undefined : 'text-xs text-gray-500'} style={isPrint ? { color: '#555' } : undefined}>{item.label}</div>
                  <div className={isPrint ? undefined : `font-bold text-sm ${item.color}`} style={isPrint ? { fontWeight: 700 } : undefined}>{item.value}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Signature lines */}
          {isPrint && (
            <div style={{ marginTop: 40, display: 'flex', justifyContent: 'space-between' }}>
              <div style={{ textAlign: 'center', width: '45%' }}>
                <div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>Accountant Signature</div>
              </div>
              <div style={{ textAlign: 'center', width: '45%' }}>
                <div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>Manager Signature</div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1>Accountant Daily Report</h1>
          <p className="text-sm text-gray-500 mt-0.5">Per-salesperson: issued − returned = sold, with cash summary</p>
        </div>
        <button className="btn btn-primary flex items-center gap-2" disabled={!data} onClick={() => setShowPrint(true)}>
          <Printer size={16} /> Print Report
        </button>
      </div>

      <div className="card flex items-end gap-4 flex-wrap">
        <div>
          <label className="label">Report Date</label>
          <input type="date" className="input" value={date} onChange={e => setDate(e.target.value)} />
        </div>
        {data && (
          <div className="text-sm text-gray-500 pb-1">
            <strong className="text-gray-800">{data.salespersons.length}</strong> salesperson(s) with activity
          </div>
        )}
      </div>

      {isLoading && (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      )}

      {data && !isLoading && reportContent(false)}

      {showPrint && data && (
        <PrintLayout onClose={() => setShowPrint(false)}>
          {reportContent(true)}
        </PrintLayout>
      )}
    </div>
  );
}
