import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import api from '../../api/client';
import PrintLayout from './PrintLayout';
import { BankDeposit, CashRecord } from '../../types';

interface DeliveryItem {
  productId: string;
  productName: string;
  sku: string;
  qtyBoxes: number;
  unitPrice: number;
  lineTotal: number;
}

interface CashReceiptData {
  cashRecord: CashRecord & {
    salesperson: { id: string; name: string; employeeCode: string };
    bankDeposits: BankDeposit[];
  };
  deliveryItems: DeliveryItem[];
  reconciledByName: string | null;
}

interface CashReceiptPrintProps {
  id: string;
  onClose: () => void;
}

const fmt = (n: number) =>
  n.toLocaleString(undefined, { minimumFractionDigits: 2 });

export default function CashReceiptPrint({ id, onClose }: CashReceiptPrintProps) {
  const { data, isLoading, isError } = useQuery<CashReceiptData>({
    queryKey: ['cash-receipt', id],
    queryFn: async () => (await api.get(`/cash/${id}/receipt`)).data,
  });

  if (isLoading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
        <div className="bg-white rounded-xl p-6 text-sm text-gray-500">Loading receipt…</div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
        <div className="bg-white rounded-xl p-6 space-y-3">
          <p className="text-sm text-red-600">Failed to load receipt.</p>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  const { cashRecord: r, deliveryItems, reconciledByName } = data;

  const totalBoxes = deliveryItems.reduce((s, i) => s + i.qtyBoxes, 0);
  const totalValue = deliveryItems.reduce((s, i) => s + i.lineTotal, 0);
  const totalDeposited =
    r.bankDeposits.reduce((s, bd) => s + bd.amount, 0) + (r.cashHandedOver ?? 0);

  return (
    <PrintLayout onClose={onClose}>
      {/* ── Page wrapper ── */}
      <div
        style={{
          fontFamily: 'Arial, sans-serif',
          fontSize: '12px',
          color: '#111',
          maxWidth: '700px',
          margin: '0 auto',
          padding: '24px',
        }}
      >
        {/* Company header */}
        <div style={{ textAlign: 'center', marginBottom: '16px' }}>
          <div style={{ fontWeight: 'bold', fontSize: '18px' }}>Four P Trading PLC</div>
          <div style={{ fontSize: '14px', marginTop: '4px' }}>Cash Collection Receipt</div>
          <hr style={{ marginTop: '8px', border: 'none', borderTop: '2px solid #111' }} />
        </div>

        {/* Info grid */}
        <table style={{ width: '100%', marginBottom: '16px', borderCollapse: 'collapse' }}>
          <tbody>
            <tr>
              <td style={{ padding: '3px 8px 3px 0', width: '50%', verticalAlign: 'top' }}>
                <span style={{ color: '#555' }}>Receipt Date:</span>{' '}
                <strong>{format(new Date(r.recordDate), 'dd MMM yyyy HH:mm')}</strong>
              </td>
              <td style={{ padding: '3px 0', width: '50%', verticalAlign: 'top' }}>
                <span style={{ color: '#555' }}>Salesperson:</span>{' '}
                <strong>
                  {r.salesperson?.name ?? '—'}{' '}
                  {r.salesperson?.employeeCode ? `(${r.salesperson.employeeCode})` : ''}
                </strong>
              </td>
            </tr>
            <tr>
              <td style={{ padding: '3px 8px 3px 0', verticalAlign: 'top' }}>
                <span style={{ color: '#555' }}>Reconciled By:</span>{' '}
                <strong>{reconciledByName ?? '—'}</strong>
              </td>
              <td style={{ padding: '3px 0', verticalAlign: 'top' }}>
                <span style={{ color: '#555' }}>Reconciled At:</span>{' '}
                <strong>
                  {r.reconciledAt
                    ? format(new Date(r.reconciledAt), 'dd MMM yyyy HH:mm')
                    : '—'}
                </strong>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Product delivery table */}
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontWeight: 'bold', marginBottom: '6px' }}>Delivered Products</div>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '11px',
            }}
          >
            <thead>
              <tr style={{ backgroundColor: '#f3f4f6' }}>
                <th style={thStyle}>Product Name</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Qty Boxes Delivered</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Unit Price (ETB)</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Line Total (ETB)</th>
              </tr>
            </thead>
            <tbody>
              {deliveryItems.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ ...tdStyle, textAlign: 'center', color: '#888' }}>
                    No delivered items recorded for this date.
                  </td>
                </tr>
              ) : (
                deliveryItems.map((item) => (
                  <tr key={item.productId}>
                    <td style={tdStyle}>{item.productName}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{item.qtyBoxes}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{fmt(item.unitPrice)}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{fmt(item.lineTotal)}</td>
                  </tr>
                ))
              )}
              {/* Totals row */}
              <tr style={{ fontWeight: 'bold', borderTop: '2px solid #111' }}>
                <td style={tdStyle}>Total</td>
                <td style={{ ...tdStyle, textAlign: 'right' }}>{totalBoxes}</td>
                <td style={tdStyle}>—</td>
                <td style={{ ...tdStyle, textAlign: 'right' }}>{fmt(totalValue)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Financial summary */}
        <div style={{ marginBottom: '20px' }}>
          <div style={{ fontWeight: 'bold', marginBottom: '6px' }}>Financial Summary</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
            <tbody>
              <tr>
                <td style={summaryLabelStyle}>Cash Collected (ETB)</td>
                <td style={summaryValueStyle}>{fmt(r.cashCollected)}</td>
              </tr>

              {/* Bank deposits — one row per bank */}
              {r.bankDeposits && r.bankDeposits.length > 0 ? (
                r.bankDeposits.map((bd: BankDeposit) => (
                  <tr key={bd.id}>
                    <td style={summaryLabelStyle}>
                      Bank Deposit — {bd.bankName}
                      {bd.depositRef ? ` (Ref: ${bd.depositRef})` : ''}
                    </td>
                    <td style={summaryValueStyle}>{fmt(bd.amount)}</td>
                  </tr>
                ))
              ) : null}

              {(r.cashHandedOver ?? 0) > 0 && (
                <tr>
                  <td style={summaryLabelStyle}>
                    Cash Hand-over{r.receivedBy ? ` (to ${r.receivedBy})` : ''}
                  </td>
                  <td style={summaryValueStyle}>{fmt(r.cashHandedOver ?? 0)}</td>
                </tr>
              )}

              <tr>
                <td style={summaryLabelStyle}>Total Deposited (ETB)</td>
                <td style={summaryValueStyle}>{fmt(totalDeposited)}</td>
              </tr>

              <tr
                style={
                  r.variance > 0.005
                    ? { color: '#dc2626', fontWeight: 'bold' }
                    : { color: '#16a34a' }
                }
              >
                <td style={summaryLabelStyle}>Variance (ETB)</td>
                <td style={summaryValueStyle}>
                  {r.variance > 0.005 ? fmt(r.variance) : '0.00'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Signature lines */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginTop: '32px',
            gap: '32px',
          }}
        >
          <div style={{ flex: 1 }}>
            Accountant: ____________&nbsp;&nbsp; Date: ______
          </div>
          <div style={{ flex: 1 }}>
            Salesperson: ____________&nbsp;&nbsp; Date: ______
          </div>
        </div>
      </div>
    </PrintLayout>
  );
}

// ── Shared cell styles ───────────────────────────────────────────────────────

const thStyle: React.CSSProperties = {
  padding: '5px 8px',
  textAlign: 'left',
  border: '1px solid #d1d5db',
  fontWeight: 'bold',
};

const tdStyle: React.CSSProperties = {
  padding: '4px 8px',
  border: '1px solid #d1d5db',
};

const summaryLabelStyle: React.CSSProperties = {
  padding: '4px 8px 4px 0',
  width: '65%',
  color: '#374151',
};

const summaryValueStyle: React.CSSProperties = {
  padding: '4px 0 4px 8px',
  textAlign: 'right',
  fontWeight: 'semibold',
};
