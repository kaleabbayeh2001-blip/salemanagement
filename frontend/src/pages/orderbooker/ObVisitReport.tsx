import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { format } from 'date-fns';
import api from '../../api/client';
import { useAuthStore } from '../../store/authStore';
import PrintLayout from '../../components/shared/PrintLayout';

interface VisitRow { outletName: string; outletCode: string; visitTime: string; isProductive: boolean; }
interface ProductiveRow { outletName: string; outletCode: string; orderNumber: string; totalBoxes: number; totalValue: number; }
interface ObUser { id: string; name: string; employeeCode: string; }
interface ReportData { date: string; orderBooker: ObUser | null; allVisits: VisitRow[]; productiveVisits: ProductiveRow[]; }
interface UserOption { id: string; name: string; employeeCode: string; }

export default function ObVisitReport() {
  const { user } = useAuthStore();
  const isManager = user?.role === 'GENERAL_MANAGER' || user?.role === 'SYSTEM_ADMIN';
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [selectedObId, setSelectedObId] = useState<string>(user?.role === 'ORDER_BOOKER' ? user.id : '');
  const [showPrint, setShowPrint] = useState(false);

  const { data: obUsers } = useQuery<UserOption[]>({
    queryKey: ['users-ob'],
    queryFn: async () => {
      const res = await api.get('/users?role=ORDER_BOOKER&isActive=true');
      return res.data.data ?? res.data;
    },
    enabled: isManager,
  });

  const orderBookerId = user?.role === 'ORDER_BOOKER' ? user.id : selectedObId;

  const { data, isLoading } = useQuery<ReportData>({
    queryKey: ['ob-visit-report', orderBookerId, date],
    queryFn: async () => (await api.get(`/reports/ob-visit-report?orderBookerId=${orderBookerId}&date=${date}`)).data,
    enabled: !!orderBookerId,
  });

  const totalBoxes = data?.productiveVisits.reduce((s, p) => s + p.totalBoxes, 0) ?? 0;
  const totalValue = data?.productiveVisits.reduce((s, p) => s + p.totalValue, 0) ?? 0;

  const reportContent = (isPrint = false) => (
    <div style={isPrint ? { fontFamily: 'Arial, sans-serif', fontSize: 12 } : undefined}>
      {isPrint && (
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontWeight: 700, fontSize: 18 }}>Four P Trading PLC</div>
          <div style={{ fontWeight: 600, fontSize: 14, marginTop: 4 }}>Order Booker Daily Report</div>
          <div style={{ color: '#555', marginTop: 4 }}>
            OB: {data?.orderBooker?.name ?? '—'} ({data?.orderBooker?.employeeCode ?? '—'})
            {' | '}Date: {format(new Date(date + 'T00:00:00'), 'dd MMMM yyyy')}
          </div>
          <div style={{ borderBottom: '2px solid #000', marginTop: 12, marginBottom: 16 }} />
        </div>
      )}

      {/* Summary cards — screen only */}
      {!isPrint && data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Visits', value: data.allVisits.length, color: 'text-teal-700' },
            { label: 'Productive', value: data.allVisits.filter(v => v.isProductive).length, color: 'text-green-600' },
            { label: 'Orders', value: data.productiveVisits.length, color: 'text-blue-600' },
            { label: 'Total Boxes', value: totalBoxes, color: 'text-purple-600' },
          ].map(item => (
            <div key={item.label} className="card text-center">
              <div className={`text-2xl font-bold ${item.color}`}>{item.value}</div>
              <div className="text-xs text-gray-500">{item.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Table 1: All Visits */}
      <div className={isPrint ? undefined : 'card'} style={isPrint ? { marginBottom: 20 } : undefined}>
        {!isPrint && <h2 className="text-base font-semibold mb-3">All Outlets Visited</h2>}
        {isPrint && <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>All Outlets Visited ({data?.allVisits.length ?? 0})</div>}

        {!data || data.allVisits.length === 0 ? (
          <p className={isPrint ? undefined : 'text-sm text-gray-400 py-4 text-center'}>No visits recorded.</p>
        ) : (
          <table className={isPrint ? undefined : 'w-full text-sm'} style={isPrint ? { width: '100%', borderCollapse: 'collapse', fontSize: 11 } : undefined}>
            <thead>
              <tr className={isPrint ? undefined : 'bg-gray-50 text-xs text-gray-500 uppercase'}>
                {['Outlet Name', 'Outlet Code', 'Visit Time', 'Productive'].map(h => (
                  <th key={h} className={isPrint ? undefined : 'text-left px-3 py-2'}
                    style={isPrint ? { textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid #ccc', background: '#f3f4f6' } : undefined}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.allVisits.map((v, i) => (
                <tr key={i} className={isPrint ? undefined : 'border-t border-gray-100'}
                  style={isPrint ? { borderBottom: '1px solid #eee' } : undefined}>
                  <td className={isPrint ? undefined : 'px-3 py-2'} style={isPrint ? { padding: '3px 6px' } : undefined}>{v.outletName}</td>
                  <td className={isPrint ? undefined : 'px-3 py-2 text-gray-500'} style={isPrint ? { padding: '3px 6px', color: '#666' } : undefined}>{v.outletCode}</td>
                  <td className={isPrint ? undefined : 'px-3 py-2 text-gray-500'} style={isPrint ? { padding: '3px 6px', color: '#666' } : undefined}>{format(new Date(v.visitTime), 'HH:mm')}</td>
                  <td className={isPrint ? undefined : 'px-3 py-2'} style={isPrint ? { padding: '3px 6px' } : undefined}>
                    {v.isProductive
                      ? <span className={isPrint ? undefined : 'badge badge-green text-xs'} style={isPrint ? { color: '#15803d', fontWeight: 600 } : undefined}>Yes</span>
                      : <span className={isPrint ? undefined : 'badge text-xs'} style={isPrint ? { color: '#6b7280' } : undefined}>No</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Table 2: Productive Outlets */}
      <div className={isPrint ? undefined : 'card'} style={isPrint ? { marginBottom: 20 } : undefined}>
        {!isPrint && <h2 className="text-base font-semibold mb-3">Productive Outlets</h2>}
        {isPrint && <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Productive Outlets ({data?.productiveVisits.length ?? 0})</div>}

        {!data || data.productiveVisits.length === 0 ? (
          <p className={isPrint ? undefined : 'text-sm text-gray-400 py-4 text-center'}>No productive visits recorded.</p>
        ) : (
          <table className={isPrint ? undefined : 'w-full text-sm'} style={isPrint ? { width: '100%', borderCollapse: 'collapse', fontSize: 11 } : undefined}>
            <thead>
              <tr className={isPrint ? undefined : 'bg-gray-50 text-xs text-gray-500 uppercase'}>
                {['Outlet Name', 'Outlet Code', 'Order Number', 'Boxes', 'Value (ETB)'].map((h, i) => (
                  <th key={h} className={isPrint ? undefined : `text-left px-3 py-2${i >= 3 ? ' text-right' : ''}`}
                    style={isPrint ? { textAlign: i >= 3 ? 'right' : 'left', padding: '4px 6px', borderBottom: '1px solid #ccc', background: '#f3f4f6' } : undefined}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.productiveVisits.map((p, i) => (
                <tr key={i} className={isPrint ? undefined : 'border-t border-gray-100'}
                  style={isPrint ? { borderBottom: '1px solid #eee' } : undefined}>
                  <td className={isPrint ? undefined : 'px-3 py-2'} style={isPrint ? { padding: '3px 6px' } : undefined}>{p.outletName}</td>
                  <td className={isPrint ? undefined : 'px-3 py-2 text-gray-500'} style={isPrint ? { padding: '3px 6px', color: '#666' } : undefined}>{p.outletCode}</td>
                  <td className={isPrint ? undefined : 'px-3 py-2 text-gray-500'} style={isPrint ? { padding: '3px 6px', color: '#666' } : undefined}>{p.orderNumber}</td>
                  <td className={isPrint ? undefined : 'px-3 py-2 text-right font-semibold'} style={isPrint ? { padding: '3px 6px', textAlign: 'right', fontWeight: 600 } : undefined}>{p.totalBoxes}</td>
                  <td className={isPrint ? undefined : 'px-3 py-2 text-right'} style={isPrint ? { padding: '3px 6px', textAlign: 'right' } : undefined}>{p.totalValue.toLocaleString()}</td>
                </tr>
              ))}
              <tr className={isPrint ? undefined : 'border-t-2 border-gray-300 bg-blue-50 font-bold text-sm'}
                style={isPrint ? { borderTop: '2px solid #333', fontWeight: 700 } : undefined}>
                <td colSpan={3} className={isPrint ? undefined : 'px-3 py-2'} style={isPrint ? { padding: '4px 6px' } : undefined}>Total</td>
                <td className={isPrint ? undefined : 'px-3 py-2 text-right'} style={isPrint ? { padding: '4px 6px', textAlign: 'right' } : undefined}>{totalBoxes}</td>
                <td className={isPrint ? undefined : 'px-3 py-2 text-right'} style={isPrint ? { padding: '4px 6px', textAlign: 'right' } : undefined}>{totalValue.toLocaleString()}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>

      {isPrint && (
        <div style={{ marginTop: 40, display: 'flex', justifyContent: 'space-between' }}>
          <div style={{ textAlign: 'center', width: '45%' }}>
            <div style={{ borderTop: '1px solid #000', paddingTop: 4 }}>Order Booker Signature</div>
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
          <h1>OB Daily Report</h1>
          <p className="text-sm text-gray-500 mt-0.5">Outlets visited and productive orders for a given day</p>
        </div>
        <button className="btn btn-primary flex items-center gap-2" disabled={!data} onClick={() => setShowPrint(true)}>
          <Printer size={16} /> Print Report
        </button>
      </div>

      <div className="card flex flex-wrap gap-4 items-end">
        <div>
          <label className="label">Report Date</label>
          <input type="date" className="input" value={date} onChange={e => setDate(e.target.value)} />
        </div>
        {isManager && (
          <div>
            <label className="label">Order Booker</label>
            <select className="input" value={selectedObId} onChange={e => setSelectedObId(e.target.value)}>
              <option value="">— Select OB —</option>
              {obUsers?.map(ob => (
                <option key={ob.id} value={ob.id}>{ob.name} ({ob.employeeCode})</option>
              ))}
            </select>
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
