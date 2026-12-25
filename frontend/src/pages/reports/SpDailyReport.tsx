import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { format } from 'date-fns';
import api from '../../api/client';
import PrintLayout from '../../components/shared/PrintLayout';

interface ProductRow {
  productId: string; productName: string; sku: string;
  issuedBoxes: number; soldBoxes: number; returnedBoxes: number;
  remaining: number;
  retailBoxes: number; retailValue: number;
  wholesaleBoxes: number; wholesaleValue: number;
  lineValue: number;
}
interface SPRow {
  salespersonId: string; salespersonName: string; employeeCode: string;
  products: ProductRow[];
  totalIssued: number; totalSold: number; totalReturned: number;
  totalRemaining: number; totalValue: number;
  cash: { collected: number; deposited: number; variance: number; isReconciled: boolean };
}
interface GrandTotal {
  totalIssued: number; totalSold: number; totalReturned: number;
  totalRemaining: number; totalValue: number;
  cashCollected: number; cashDeposited: number; cashVariance: number;
}
interface ReportData { date: string; salespersons: SPRow[]; grandTotal: GrandTotal; }
interface SPUser { id: string; name: string; employeeCode: string; }

const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2 });

function SPSection({ sp, isPrint }: { sp: SPRow; isPrint: boolean }) {
  const th = (right = false): React.CSSProperties | undefined => isPrint
    ? { textAlign: right ? 'right' : 'left', padding: '4px 8px', borderBottom: '1px solid #ccc', background: '#f3f4f6', fontSize: 11 }
    : undefined;
  const td = (right = false): React.CSSProperties | undefined => isPrint
    ? { padding: '3px 8px', textAlign: right ? 'right' : 'left', borderBottom: '1px solid #eee', fontSize: 11 }
    : undefined;

  return (
    <div
      style={isPrint ? { marginBottom: 24, pageBreakInside: 'avoid' } : undefined}
      className={isPrint ? undefined : 'card'}
    >
      {/* SP header */}
      <div
        style={isPrint ? { fontWeight: 700, fontSize: 13, marginBottom: 8, padding: '6px 0', borderBottom: '1px solid #ccc' } : undefined}
        className={isPrint ? undefined : 'flex items-center justify-between mb-3 pb-2 border-b border-gray-100'}
      >
        <span className={isPrint ? undefined : 'font-semibold text-gray-900'}>
          {sp.salespersonName}
          <span className={isPrint ? undefined : 'ml-2 text-sm font-normal text-gray-400'} style={isPrint ? { fontWeight: 400, marginLeft: 8, color: '#666', fontSize: 11 } : undefined}>
            ({sp.employeeCode})
          </span>
        </span>
      </div>

      {/* Product table */}
      <table
        className={isPrint ? undefined : 'w-full text-sm'}
        style={isPrint ? { width: '100%', borderCollapse: 'collapse' } : undefined}
      >
        <thead>
          <tr className={isPrint ? undefined : 'bg-gray-50 text-xs text-gray-500 uppercase tracking-wide'}>
            <th className={isPrint ? undefined : 'text-left px-3 py-2'} style={th()}>Product</th>
            <th className={isPrint ? undefined : 'text-left px-3 py-2'} style={th()}>SKU</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2'} style={th(true)}>Issued</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 text-green-700'} style={{ ...th(true), color: '#15803d' }}>Retail Boxes</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 text-green-700'} style={{ ...th(true), color: '#15803d' }}>Retail Value</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 text-purple-700'} style={{ ...th(true), color: '#7e22ce' }}>Wholesale Boxes</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 text-purple-700'} style={{ ...th(true), color: '#7e22ce' }}>Wholesale Value</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 text-orange-600'} style={{ ...th(true), color: '#ea580c' }}>Returned</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 text-red-600 font-semibold'} style={{ ...th(true), color: '#dc2626' }}>Remaining</th>
            <th className={isPrint ? undefined : 'text-right px-3 py-2 font-semibold'} style={{ ...th(true), fontWeight: 700 }}>Total Value</th>
          </tr>
        </thead>
        <tbody>
          {sp.products.map(p => (
            <tr key={p.productId} className={isPrint ? undefined : 'border-t border-gray-100 hover:bg-gray-50'} style={td()}>
              <td className={isPrint ? undefined : 'px-3 py-2 font-medium'} style={td()}>{p.productName}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-gray-400 text-xs'} style={td()}>{p.sku}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right text-gray-600'} style={td(true)}>{p.issuedBoxes}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right font-bold text-green-700'} style={{ ...td(true), fontWeight: 700, color: '#15803d' }}>{p.retailBoxes}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right text-green-700'} style={{ ...td(true), color: '#15803d' }}>{fmt(p.retailValue)}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right font-bold text-purple-700'} style={{ ...td(true), fontWeight: 700, color: '#7e22ce' }}>{p.wholesaleBoxes}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right text-purple-700'} style={{ ...td(true), color: '#7e22ce' }}>{fmt(p.wholesaleValue)}</td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right text-orange-600'} style={{ ...td(true), color: p.returnedBoxes > 0 ? '#ea580c' : '#9ca3af' }}>{p.returnedBoxes}</td>
              <td className={isPrint ? undefined : `px-3 py-2 text-right font-semibold ${p.remaining > 0 ? 'text-red-600' : 'text-gray-400'}`}
                style={{ ...td(true), fontWeight: 600, color: p.remaining > 0 ? '#dc2626' : '#9ca3af' }}>
                {p.remaining}
              </td>
              <td className={isPrint ? undefined : 'px-3 py-2 text-right font-semibold'} style={{ ...td(true), fontWeight: 600 }}>{fmt(p.lineValue)}</td>
            </tr>
          ))}
          {/* totals row */}
          <tr
            className={isPrint ? undefined : 'border-t-2 border-gray-300 bg-gray-50 font-bold text-sm'}
            style={isPrint ? { borderTop: '2px solid #333', fontWeight: 700 } : undefined}
          >
            <td colSpan={2} className={isPrint ? undefined : 'px-3 py-2'} style={isPrint ? { padding: '5px 8px' } : undefined}>Total</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right'} style={{ padding: '5px 8px', textAlign: 'right' }}>{sp.totalIssued}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right text-green-700'} style={{ padding: '5px 8px', textAlign: 'right', color: '#15803d' }}>{sp.products.reduce((s, p) => s + p.retailBoxes, 0)}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right text-green-700'} style={{ padding: '5px 8px', textAlign: 'right', color: '#15803d' }}>{fmt(sp.products.reduce((s, p) => s + p.retailValue, 0))}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right text-purple-700'} style={{ padding: '5px 8px', textAlign: 'right', color: '#7e22ce' }}>{sp.products.reduce((s, p) => s + p.wholesaleBoxes, 0)}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right text-purple-700'} style={{ padding: '5px 8px', textAlign: 'right', color: '#7e22ce' }}>{fmt(sp.products.reduce((s, p) => s + p.wholesaleValue, 0))}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right text-orange-600'} style={{ padding: '5px 8px', textAlign: 'right', color: '#ea580c' }}>{sp.totalReturned}</td>
            <td className={isPrint ? undefined : `px-3 py-2 text-right ${sp.totalRemaining > 0 ? 'text-red-600' : 'text-gray-400'}`}
              style={{ padding: '5px 8px', textAlign: 'right', color: sp.totalRemaining > 0 ? '#dc2626' : '#9ca3af' }}>{sp.totalRemaining}</td>
            <td className={isPrint ? undefined : 'px-3 py-2 text-right'} style={{ padding: '5px 8px', textAlign: 'right' }}>{fmt(sp.totalValue)}</td>
          </tr>
        </tbody>
      </table>

      {/* Cash row */}
      <div
        className={isPrint ? undefined : 'mt-3 grid grid-cols-3 gap-3 pt-3 border-t border-gray-100'}
        style={isPrint ? { marginTop: 8, paddingTop: 6, borderTop: '1px solid #ddd', display: 'flex', gap: 24, fontSize: 11 } : undefined}
      >
        {[
          { label: 'Cash Collected', value: `ETB ${fmt(sp.cash.collected)}`, color: 'text-green-700', printColor: '#15803d' },
          { label: 'Variance',       value: sp.cash.variance > 0 ? `ETB ${fmt(sp.cash.variance)}` : '✓ 0.00', color: sp.cash.variance > 0 ? 'text-red-600' : 'text-gray-400', printColor: sp.cash.variance > 0 ? '#dc2626' : '#9ca3af' },
        ].map(item => (
          <div key={item.label} className={isPrint ? undefined : 'text-center p-2 bg-gray-50 rounded-lg'}>
            <div className={isPrint ? undefined : 'text-xs text-gray-500'} style={isPrint ? { color: '#666' } : undefined}>{item.label}</div>
            <div className={isPrint ? undefined : `font-bold ${item.color}`} style={isPrint ? { fontWeight: 700, color: item.printColor } : undefined}>{item.value}</div>
          </div>
        ))}
        {/* Cash Deposited — with accountant confirmation indicator */}
        <div className={isPrint ? undefined : 'text-center p-2 bg-gray-50 rounded-lg'}>
          <div className={isPrint ? undefined : 'text-xs text-gray-500'} style={isPrint ? { color: '#666' } : undefined}>Cash Deposited</div>
          <div className={isPrint ? undefined : 'font-bold text-blue-700'} style={isPrint ? { fontWeight: 700, color: '#1d4ed8' } : undefined}>
            ETB {fmt(sp.cash.deposited)}
          </div>
          {sp.cash.deposited > 0 && (
            <div
              className={isPrint ? undefined : `text-xs mt-0.5 font-medium ${sp.cash.isReconciled ? 'text-green-600' : 'text-orange-500'}`}
              style={isPrint ? { fontSize: 9, marginTop: 2, color: sp.cash.isReconciled ? '#16a34a' : '#f97316' } : undefined}
            >
              {sp.cash.isReconciled ? '✓ Confirmed by Accountant' : '⚠ Pending Confirmation'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SpDailyReport() {
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [selectedSpId, setSelectedSpId] = useState<string>('');
  const [showPrint, setShowPrint] = useState(false);

  const { data, isLoading } = useQuery<ReportData>({
    queryKey: ['sp-daily', date],
    queryFn: async () => (await api.get(`/reports/sp-daily?date=${date}`)).data,
  });

  const { data: spUsers } = useQuery<SPUser[]>({
    queryKey: ['sp-users'],
    queryFn: async () => (await api.get('/users?role=SALES_PERSON&isActive=true')).data,
  });

  const filteredSPs = data
    ? selectedSpId
      ? data.salespersons.filter(sp => sp.salespersonId === selectedSpId)
      : data.salespersons
    : [];

  const selectedSpName = selectedSpId
    ? (spUsers?.find(u => u.id === selectedSpId)?.name ?? '')
    : '';

  // Subtotal for the filtered set (used when a single SP is selected)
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

  const grandTotal = selectedSpId ? filteredSubtotal : data?.grandTotal;

  const reportContent = (isPrint = false) => (
    <div style={isPrint ? { fontFamily: 'Arial, sans-serif', fontSize: 12 } : undefined}>
      {isPrint && (
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontWeight: 700, fontSize: 20 }}>Four P Trading PLC</div>
          <div style={{ fontWeight: 600, fontSize: 15, marginTop: 4 }}>Daily Sales & Stock Report</div>
          <div style={{ color: '#555', marginTop: 4 }}>
            Date: {format(new Date(date + 'T00:00:00'), 'dd MMMM yyyy')}
            {selectedSpName && ` — ${selectedSpName}`}
          </div>
          <div style={{ borderBottom: '3px solid #000', marginTop: 12 }} />
        </div>
      )}

      {filteredSPs.length === 0 ? (
        <div className={isPrint ? undefined : 'card text-center py-12 text-gray-400'}>
          No activity recorded for this date.
        </div>
      ) : (
        <>
          {filteredSPs.map(sp => (
            <SPSection key={sp.salespersonId} sp={sp} isPrint={isPrint} />
          ))}

          {/* Grand / filtered total */}
          {grandTotal && (
            <div
              className={isPrint ? undefined : 'card border-2 border-gray-300 bg-gray-50'}
              style={isPrint ? { marginTop: 16, padding: 12, border: '2px solid #333', pageBreakInside: 'avoid' } : undefined}
            >
              <div
                className={isPrint ? undefined : 'font-bold text-gray-800 mb-3'}
                style={isPrint ? { fontWeight: 700, fontSize: 14, marginBottom: 10 } : undefined}
              >
                {selectedSpId ? `Total — ${selectedSpName}` : 'Grand Total — All Salespersons'}
              </div>
              <div
                className={isPrint ? undefined : 'grid grid-cols-2 sm:grid-cols-4 gap-3'}
                style={isPrint ? { display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 11 } : undefined}
              >
                {[
                  { label: 'Total Issued',    value: grandTotal.totalIssued,    color: 'text-gray-700' },
                  { label: 'Total Sold',      value: grandTotal.totalSold,      color: 'text-blue-700' },
                  { label: 'Total Returned',  value: grandTotal.totalReturned,  color: 'text-orange-600' },
                  { label: 'Total Remaining', value: grandTotal.totalRemaining, color: grandTotal.totalRemaining > 0 ? 'text-red-600' : 'text-gray-400' },
                  { label: 'Total Value',     value: `ETB ${fmt(grandTotal.totalValue)}`,      color: 'text-green-700' },
                  { label: 'Cash Collected',  value: `ETB ${fmt(grandTotal.cashCollected)}`,   color: 'text-green-700' },
                  { label: 'Cash Deposited',  value: `ETB ${fmt(grandTotal.cashDeposited)}`,   color: 'text-blue-700' },
                  { label: 'Cash Variance',   value: grandTotal.cashVariance > 0 ? `ETB ${fmt(grandTotal.cashVariance)}` : '✓ 0.00', color: grandTotal.cashVariance > 0 ? 'text-red-600' : 'text-gray-400' },
                ].map(item => (
                  <div key={item.label} className={isPrint ? undefined : 'text-center p-2 bg-white rounded-lg border border-gray-200'}>
                    <div className={isPrint ? undefined : 'text-xs text-gray-500'} style={isPrint ? { color: '#555' } : undefined}>{item.label}</div>
                    <div className={isPrint ? undefined : `font-bold text-sm ${item.color}`} style={isPrint ? { fontWeight: 700 } : undefined}>{item.value}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {isPrint && (
            <div style={{ marginTop: 48, display: 'flex', justifyContent: 'space-between' }}>
              <div style={{ textAlign: 'center', width: '30%' }}><div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>Storekeeper</div></div>
              <div style={{ textAlign: 'center', width: '30%' }}><div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>Accountant</div></div>
              <div style={{ textAlign: 'center', width: '30%' }}><div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>General Manager</div></div>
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
          <h1>Daily Sales & Stock Report</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Per salesperson: Issued → Sold → Returned → Remaining
          </p>
        </div>
        <button className="btn btn-primary flex items-center gap-2" disabled={!data} onClick={() => setShowPrint(true)}>
          <Printer size={16} /> Print{selectedSpId && selectedSpName ? ` — ${selectedSpName}` : ''}
        </button>
      </div>

      <div className="card flex flex-wrap gap-4 items-end">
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
        {data && (
          <div className="text-sm text-gray-500 pb-1">
            <strong className="text-gray-800">{filteredSPs.length}</strong> salesperson(s) with activity
          </div>
        )}
      </div>

      {/* Column legend */}
      <div className="flex flex-wrap gap-3 text-xs">
        {[
          { color: 'bg-gray-200',   label: 'Issued — boxes storekeeper gave SP' },
          { color: 'bg-blue-100',   label: 'Sold — boxes actually delivered to outlets' },
          { color: 'bg-orange-100', label: 'Returned — boxes SP returned to store' },
          { color: 'bg-red-100',    label: 'Remaining — still with SP (Issued − Sold − Returned)' },
        ].map(item => (
          <span key={item.label} className="flex items-center gap-1">
            <span className={`inline-block w-3 h-3 rounded-sm ${item.color}`} />
            {item.label}
          </span>
        ))}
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
