import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, Package, ArrowLeftRight } from 'lucide-react';
import { format } from 'date-fns';
import api from '../../api/client';
import PrintLayout from '../../components/shared/PrintLayout';

interface GINItem { productName: string; sku: string; batchNumber: string; qtyBoxes: number; }
interface GINRecord {
  id: string; ginNumber: string; date: string;
  salesperson: { name: string; employeeCode: string };
  route: { name: string };
  approvedBy?: { name: string } | null;
  storekeeperNote?: string | null;
  items: GINItem[];
  totalBoxes: number;
}
interface ReturnItem { productName: string; sku: string; requestedQty: number; confirmedQty?: number | null; }
interface ReturnRecord {
  id: string; returnNumber: string; reviewedAt: string;
  salesperson: { name: string; employeeCode: string };
  reviewedBy?: { name: string } | null;
  storekeeperNote?: string | null;
  items: ReturnItem[];
}
interface ReportData { date: string; goodsIssues: GINRecord[]; stockReturns: ReturnRecord[]; }

export default function StoreDailyReport() {
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [showPrint, setShowPrint] = useState(false);

  const { data, isLoading } = useQuery<ReportData>({
    queryKey: ['storekeeper-daily', date],
    queryFn: async () => (await api.get(`/reports/storekeeper-daily?date=${date}`)).data,
  });

  const reportContent = (isPrint = false) => (
    <div style={isPrint ? { fontFamily: 'Arial, sans-serif', fontSize: 12 } : undefined}>
      {/* Header — only shown in print */}
      {isPrint && (
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontWeight: 700, fontSize: 18 }}>Four P Trading PLC</div>
          <div style={{ fontWeight: 600, fontSize: 14, marginTop: 4 }}>Storekeeper Daily Report</div>
          <div style={{ color: '#555', marginTop: 4 }}>
            Date: {format(new Date(date + 'T00:00:00'), 'dd MMMM yyyy')}
          </div>
          <div style={{ borderBottom: '2px solid #000', marginTop: 12 }} />
        </div>
      )}

      {/* Section 1: Goods Issued */}
      <div className={isPrint ? undefined : 'card'} style={isPrint ? { marginBottom: 24 } : undefined}>
        {!isPrint && (
          <h2 className="text-base font-semibold mb-3 flex items-center gap-2">
            <Package size={16} className="text-blue-500" /> Goods Issued
          </h2>
        )}
        {isPrint && <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Goods Issued</div>}

        {!data || data.goodsIssues.length === 0 ? (
          <p className={isPrint ? undefined : 'text-sm text-gray-400 py-4 text-center'}>
            {isPrint ? 'No goods issued.' : 'No goods issued on this date.'}
          </p>
        ) : (
          <div className={isPrint ? undefined : 'space-y-4'}>
            {data.goodsIssues.map((gin) => (
              <div key={gin.id} style={isPrint ? { marginBottom: 16, pageBreakInside: 'avoid' } : undefined}
                className={isPrint ? undefined : 'border border-gray-100 rounded-lg p-3 bg-gray-50'}>
                <div className={isPrint ? undefined : 'flex items-center justify-between flex-wrap gap-2 mb-2'}>
                  <div style={isPrint ? { marginBottom: 4 } : undefined}>
                    <span className={isPrint ? undefined : 'font-semibold text-gray-900'} style={isPrint ? { fontWeight: 600 } : undefined}>
                      {gin.ginNumber}
                    </span>
                    <span className={isPrint ? undefined : 'text-sm text-gray-500 ml-3'} style={isPrint ? { marginLeft: 12, color: '#555' } : undefined}>
                      SP: {gin.salesperson.name} ({gin.salesperson.employeeCode})
                      {' · '}Route: {gin.route.name}
                      {' · '}{format(new Date(gin.date), 'HH:mm')}
                      {gin.approvedBy && ` · Approved by: ${gin.approvedBy.name}`}
                    </span>
                  </div>
                  {!isPrint && <span className="badge badge-blue">{gin.totalBoxes} boxes</span>}
                </div>
                <table className={isPrint ? undefined : 'w-full text-sm'} style={isPrint ? { width: '100%', borderCollapse: 'collapse', fontSize: 11 } : undefined}>
                  <thead>
                    <tr style={isPrint ? { background: '#f3f4f6' } : undefined} className={isPrint ? undefined : 'bg-white'}>
                      <th className={isPrint ? undefined : 'text-left text-xs text-gray-500 px-2 py-1'} style={isPrint ? { textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid #ccc' } : undefined}>Product</th>
                      <th className={isPrint ? undefined : 'text-left text-xs text-gray-500 px-2 py-1'} style={isPrint ? { textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid #ccc' } : undefined}>SKU</th>
                      <th className={isPrint ? undefined : 'text-left text-xs text-gray-500 px-2 py-1'} style={isPrint ? { textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid #ccc' } : undefined}>Batch</th>
                      <th className={isPrint ? undefined : 'text-right text-xs text-gray-500 px-2 py-1'} style={isPrint ? { textAlign: 'right', padding: '4px 6px', borderBottom: '1px solid #ccc' } : undefined}>Qty (Boxes)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gin.items.map((item, i) => (
                      <tr key={i} style={isPrint ? { borderBottom: '1px solid #eee' } : undefined} className={isPrint ? undefined : 'border-t border-gray-100'}>
                        <td className={isPrint ? undefined : 'px-2 py-1'} style={isPrint ? { padding: '3px 6px' } : undefined}>{item.productName}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-gray-500 text-xs'} style={isPrint ? { padding: '3px 6px', color: '#666' } : undefined}>{item.sku}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-gray-500 text-xs'} style={isPrint ? { padding: '3px 6px', color: '#666' } : undefined}>{item.batchNumber}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right font-semibold'} style={isPrint ? { padding: '3px 6px', textAlign: 'right', fontWeight: 600 } : undefined}>{item.qtyBoxes}</td>
                      </tr>
                    ))}
                    <tr style={isPrint ? { borderTop: '2px solid #ccc', fontWeight: 700 } : undefined} className={isPrint ? undefined : 'border-t-2 border-gray-200 font-bold bg-blue-50'}>
                      <td colSpan={3} className={isPrint ? undefined : 'px-2 py-1 text-sm'} style={isPrint ? { padding: '4px 6px' } : undefined}>Total</td>
                      <td className={isPrint ? undefined : 'px-2 py-1 text-right'} style={isPrint ? { padding: '4px 6px', textAlign: 'right' } : undefined}>{gin.totalBoxes}</td>
                    </tr>
                  </tbody>
                </table>
                {gin.storekeeperNote && (
                  <div className={isPrint ? undefined : 'text-xs text-gray-500 italic mt-1'} style={isPrint ? { fontSize: 10, color: '#777', marginTop: 4 } : undefined}>
                    Note: {gin.storekeeperNote}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 2: Stock Returns */}
      <div className={isPrint ? undefined : 'card'} style={isPrint ? { marginBottom: 24 } : undefined}>
        {!isPrint && (
          <h2 className="text-base font-semibold mb-3 flex items-center gap-2">
            <ArrowLeftRight size={16} className="text-orange-500" /> Stock Returns Confirmed
          </h2>
        )}
        {isPrint && <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Stock Returns Confirmed</div>}

        {!data || data.stockReturns.length === 0 ? (
          <p className={isPrint ? undefined : 'text-sm text-gray-400 py-4 text-center'}>
            {isPrint ? 'No stock returns confirmed.' : 'No stock returns confirmed on this date.'}
          </p>
        ) : (
          <div className={isPrint ? undefined : 'space-y-4'}>
            {data.stockReturns.map((ret) => (
              <div key={ret.id} style={isPrint ? { marginBottom: 16, pageBreakInside: 'avoid' } : undefined}
                className={isPrint ? undefined : 'border border-gray-100 rounded-lg p-3 bg-gray-50'}>
                <div style={isPrint ? { marginBottom: 4 } : undefined} className={isPrint ? undefined : 'flex items-center justify-between flex-wrap gap-2 mb-2'}>
                  <span className={isPrint ? undefined : 'font-semibold text-gray-900'} style={isPrint ? { fontWeight: 600 } : undefined}>
                    {ret.returnNumber}
                  </span>
                  <span className={isPrint ? undefined : 'text-sm text-gray-500 ml-3'} style={isPrint ? { marginLeft: 12, color: '#555' } : undefined}>
                    SP: {ret.salesperson.name} ({ret.salesperson.employeeCode})
                    {ret.reviewedAt && ` · ${format(new Date(ret.reviewedAt), 'HH:mm')}`}
                    {ret.reviewedBy && ` · Confirmed by: ${ret.reviewedBy.name}`}
                  </span>
                </div>
                <table className={isPrint ? undefined : 'w-full text-sm'} style={isPrint ? { width: '100%', borderCollapse: 'collapse', fontSize: 11 } : undefined}>
                  <thead>
                    <tr style={isPrint ? { background: '#f3f4f6' } : undefined}>
                      <th className={isPrint ? undefined : 'text-left text-xs text-gray-500 px-2 py-1'} style={isPrint ? { textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid #ccc' } : undefined}>Product</th>
                      <th className={isPrint ? undefined : 'text-left text-xs text-gray-500 px-2 py-1'} style={isPrint ? { textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid #ccc' } : undefined}>SKU</th>
                      <th className={isPrint ? undefined : 'text-right text-xs text-gray-500 px-2 py-1'} style={isPrint ? { textAlign: 'right', padding: '4px 6px', borderBottom: '1px solid #ccc' } : undefined}>Requested</th>
                      <th className={isPrint ? undefined : 'text-right text-xs text-gray-500 px-2 py-1'} style={isPrint ? { textAlign: 'right', padding: '4px 6px', borderBottom: '1px solid #ccc' } : undefined}>Confirmed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ret.items.map((item, i) => (
                      <tr key={i} style={isPrint ? { borderBottom: '1px solid #eee' } : undefined} className={isPrint ? undefined : 'border-t border-gray-100'}>
                        <td className={isPrint ? undefined : 'px-2 py-1'} style={isPrint ? { padding: '3px 6px' } : undefined}>{item.productName}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-gray-500 text-xs'} style={isPrint ? { padding: '3px 6px', color: '#666' } : undefined}>{item.sku}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right'} style={isPrint ? { padding: '3px 6px', textAlign: 'right' } : undefined}>{item.requestedQty}</td>
                        <td className={isPrint ? undefined : 'px-2 py-1 text-right font-semibold text-green-700'} style={isPrint ? { padding: '3px 6px', textAlign: 'right', fontWeight: 600 } : undefined}>{item.confirmedQty ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {ret.storekeeperNote && (
                  <div className={isPrint ? undefined : 'text-xs text-gray-500 italic mt-1'} style={isPrint ? { fontSize: 10, color: '#777', marginTop: 4 } : undefined}>
                    Note: {ret.storekeeperNote}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Signature lines for print */}
      {isPrint && (
        <div style={{ marginTop: 40, display: 'flex', justifyContent: 'space-between' }}>
          <div style={{ textAlign: 'center', width: '45%' }}>
            <div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>Storekeeper Signature</div>
          </div>
          <div style={{ textAlign: 'center', width: '45%' }}>
            <div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>Manager Signature</div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1>Storekeeper Daily Report</h1>
          <p className="text-sm text-gray-500 mt-0.5">Goods issued and stock returns for a given day</p>
        </div>
        <button className="btn btn-primary flex items-center gap-2" disabled={!data} onClick={() => setShowPrint(true)}>
          <Printer size={16} /> Print Report
        </button>
      </div>

      <div className="card flex items-end gap-4">
        <div>
          <label className="label">Report Date</label>
          <input type="date" className="input" value={date} onChange={e => setDate(e.target.value)} />
        </div>
        {data && (
          <div className="flex gap-4 text-sm text-gray-500 pb-1">
            <span><strong className="text-blue-600">{data.goodsIssues.length}</strong> GINs issued</span>
            <span><strong className="text-orange-600">{data.stockReturns.length}</strong> returns confirmed</span>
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
