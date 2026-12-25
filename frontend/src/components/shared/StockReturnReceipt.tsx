import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import api from '../../api/client';
import PrintLayout from './PrintLayout';

interface StockReturnReceiptProps {
  id: string;
  onClose: () => void;
}

export default function StockReturnReceipt({ id, onClose }: StockReturnReceiptProps) {
  const { data: ret, isLoading } = useQuery({
    queryKey: ['stock-return-receipt', id],
    queryFn: () => api.get(`/inventory/stock-returns/${id}`).then(r => r.data),
  });

  if (isLoading) {
    return (
      <PrintLayout onClose={onClose}>
        <div className="flex justify-center items-center py-16">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-600" />
        </div>
      </PrintLayout>
    );
  }

  return (
    <PrintLayout onClose={onClose}>
      {/* Company header */}
      <div style={{ textAlign: 'center', marginBottom: '24px' }}>
        <div style={{ fontSize: '20px', fontWeight: 'bold' }}>Four P Trading PLC</div>
        <div style={{ fontSize: '14px', color: '#555', marginTop: '4px' }}>Stock Return Receipt</div>
      </div>

      {/* Info grid */}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '20px', fontSize: '13px' }}>
        <tbody>
          <tr>
            <td style={{ padding: '4px 8px', fontWeight: 600, width: '40%' }}>Return Number</td>
            <td style={{ padding: '4px 8px' }}>{ret?.returnNumber}</td>
            <td style={{ padding: '4px 8px', fontWeight: 600, width: '20%' }}>Date</td>
            <td style={{ padding: '4px 8px' }}>
              {ret?.createdAt ? format(new Date(ret.createdAt), 'dd MMM yyyy HH:mm') : '—'}
            </td>
          </tr>
          <tr>
            <td style={{ padding: '4px 8px', fontWeight: 600 }}>Salesperson</td>
            <td style={{ padding: '4px 8px' }} colSpan={3}>
              {ret?.salesperson?.name} ({ret?.salesperson?.employeeCode})
            </td>
          </tr>
        </tbody>
      </table>

      {/* Product table */}
      <div className="table-container" style={{ marginBottom: '20px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
          <thead>
            <tr style={{ background: '#f3f4f6' }}>
              <th style={{ padding: '6px 8px', textAlign: 'left', border: '1px solid #e5e7eb' }}>Product Name</th>
              <th style={{ padding: '6px 8px', textAlign: 'right', border: '1px solid #e5e7eb' }}>Requested Qty</th>
              <th style={{ padding: '6px 8px', textAlign: 'right', border: '1px solid #e5e7eb' }}>Confirmed Qty</th>
            </tr>
          </thead>
          <tbody>
            {ret?.items?.map((item: any) => (
              <tr key={item.id}>
                <td style={{ padding: '5px 8px', border: '1px solid #e5e7eb' }}>
                  {item.product?.name}
                  {item.product?.sku && (
                    <span style={{ color: '#888', fontSize: '11px', marginLeft: '6px' }}>{item.product.sku}</span>
                  )}
                </td>
                <td style={{ padding: '5px 8px', border: '1px solid #e5e7eb', textAlign: 'right' }}>{item.requestedQty}</td>
                <td style={{ padding: '5px 8px', border: '1px solid #e5e7eb', textAlign: 'right' }}>
                  {item.confirmedQty !== null && item.confirmedQty !== undefined ? item.confirmedQty : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Storekeeper note */}
      {ret?.storekeeperNote && (
        <div style={{ marginBottom: '20px', fontSize: '13px' }}>
          <span style={{ fontWeight: 600 }}>Storekeeper Note: </span>
          <span>{ret.storekeeperNote}</span>
        </div>
      )}

      {/* Signature lines */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '48px', fontSize: '13px' }}>
        <div style={{ width: '45%' }}>
          <div>Storekeeper: ____________</div>
          <div style={{ marginTop: '8px', color: '#888' }}>Date: ____________</div>
        </div>
        <div style={{ width: '45%' }}>
          <div>Salesperson: ____________</div>
          <div style={{ marginTop: '8px', color: '#888' }}>Date: ____________</div>
        </div>
      </div>
    </PrintLayout>
  );
}
