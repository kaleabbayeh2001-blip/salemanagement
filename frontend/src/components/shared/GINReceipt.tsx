import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import api from '../../api/client';
import PrintLayout from './PrintLayout';

interface GINReceiptProps {
  id: string;
  onClose: () => void;
}

export default function GINReceipt({ id, onClose }: GINReceiptProps) {
  const { data: gin, isLoading } = useQuery({
    queryKey: ['gin-receipt', id],
    queryFn: () => api.get(`/inventory/goods-issues/${id}`).then(r => r.data),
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
        <div style={{ fontSize: '14px', color: '#555', marginTop: '4px' }}>Goods Issue Note (GIN)</div>
      </div>

      {/* Info grid */}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '20px', fontSize: '13px' }}>
        <tbody>
          <tr>
            <td style={{ padding: '4px 8px', fontWeight: 600, width: '40%' }}>GIN Number</td>
            <td style={{ padding: '4px 8px' }}>{gin?.ginNumber}</td>
            <td style={{ padding: '4px 8px', fontWeight: 600, width: '20%' }}>Date</td>
            <td style={{ padding: '4px 8px' }}>{gin?.date ? format(new Date(gin.date), 'dd MMM yyyy HH:mm') : '—'}</td>
          </tr>
          <tr>
            <td style={{ padding: '4px 8px', fontWeight: 600 }}>Salesperson</td>
            <td style={{ padding: '4px 8px' }}>{gin?.salesperson?.name} ({gin?.salesperson?.employeeCode})</td>
            <td style={{ padding: '4px 8px', fontWeight: 600 }}>Route</td>
            <td style={{ padding: '4px 8px' }}>{gin?.route?.name || '—'}</td>
          </tr>
          <tr>
            <td style={{ padding: '4px 8px', fontWeight: 600 }}>Issued By</td>
            <td style={{ padding: '4px 8px' }} colSpan={3}>{gin?.approvedBy?.name || 'Storekeeper'}</td>
          </tr>
        </tbody>
      </table>

      {/* Product table */}
      <div className="table-container" style={{ marginBottom: '32px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
          <thead>
            <tr style={{ background: '#f3f4f6' }}>
              <th style={{ padding: '6px 8px', textAlign: 'left', border: '1px solid #e5e7eb' }}>SKU</th>
              <th style={{ padding: '6px 8px', textAlign: 'left', border: '1px solid #e5e7eb' }}>Product Name</th>
              <th style={{ padding: '6px 8px', textAlign: 'left', border: '1px solid #e5e7eb' }}>Batch</th>
              <th style={{ padding: '6px 8px', textAlign: 'right', border: '1px solid #e5e7eb' }}>Qty (Boxes)</th>
            </tr>
          </thead>
          <tbody>
            {gin?.items?.map((item: any) => (
              <tr key={item.id}>
                <td style={{ padding: '5px 8px', border: '1px solid #e5e7eb' }}>{item.product?.sku}</td>
                <td style={{ padding: '5px 8px', border: '1px solid #e5e7eb' }}>
                  {item.product?.name}{item.product?.flavor ? ` — ${item.product.flavor}` : ''}
                </td>
                <td style={{ padding: '5px 8px', border: '1px solid #e5e7eb' }}>{item.batch?.batchNumber || '—'}</td>
                <td style={{ padding: '5px 8px', border: '1px solid #e5e7eb', textAlign: 'right' }}>{item.qtyBoxes}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr style={{ background: '#f9fafb', fontWeight: 600 }}>
              <td colSpan={3} style={{ padding: '6px 8px', border: '1px solid #e5e7eb', textAlign: 'right' }}>Total</td>
              <td style={{ padding: '6px 8px', border: '1px solid #e5e7eb', textAlign: 'right' }}>
                {gin?.items?.reduce((s: number, i: any) => s + i.qtyBoxes, 0)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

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
