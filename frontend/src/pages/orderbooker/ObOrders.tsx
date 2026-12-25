import { useQuery } from '@tanstack/react-query';
import { ShoppingCart, Filter } from 'lucide-react';
import { useState } from 'react';
import api from '../../api/client';
import { Order, OrderStatus } from '../../types';
import { format } from 'date-fns';

const STATUS_BADGE: Record<OrderStatus, string> = {
  DRAFT: 'badge-gray', SUBMITTED: 'badge-blue', CONFIRMED: 'badge-blue',
  APPROVED: 'badge-green', READY_FOR_DELIVERY: 'badge-green',
  DISPATCHED: 'badge-yellow', DELIVERED: 'badge-green',
  PARTIALLY_DELIVERED: 'badge-yellow', FAILED: 'badge-red', CANCELLED: 'badge-gray',
};

export default function ObOrders() {
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState(format(new Date(), 'yyyy-MM-dd'));

  const { data, isLoading } = useQuery<{ data: Order[]; total: number }>({
    queryKey: ['ob-orders', statusFilter, dateFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (dateFilter) params.set('date', dateFilter);
      const res = await api.get(`/orders/my?${params}`);
      // my endpoint returns array
      return { data: res.data, total: res.data.length };
    },
  });

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <h1>My Orders</h1>
      </div>

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <input
          type="date"
          className="input w-auto"
          value={dateFilter}
          onChange={e => setDateFilter(e.target.value)}
        />
        <select className="input w-auto" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          {['DRAFT','SUBMITTED','CONFIRMED','APPROVED','READY_FOR_DELIVERY','DISPATCHED','DELIVERED','PARTIALLY_DELIVERED','FAILED','CANCELLED'].map(s => (
            <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      ) : data?.data.length === 0 ? (
        <div className="text-center py-12 text-gray-400">
          <ShoppingCart size={36} className="mx-auto mb-2 opacity-40" />
          <p>No orders found</p>
        </div>
      ) : (
        <div className="space-y-3">
          {data?.data.map(order => (
            <div key={order.id} className="card hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-gray-900">{order.outlet?.name}</span>
                    <span className="text-xs text-gray-400">{order.orderNumber}</span>
                  </div>
                  <div className="text-sm text-gray-500 mt-1">
                    {format(new Date(order.orderDate), 'dd MMM yyyy · HH:mm')} · Route: {order.route?.name}
                  </div>
                  <div className="flex gap-3 mt-2 flex-wrap">
                    {order.items?.map(item => (
                      <span key={item.id} className="text-xs bg-gray-100 rounded px-2 py-1">
                        {item.product?.name}: {item.qtyBoxes} boxes
                      </span>
                    ))}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className={STATUS_BADGE[order.status]}>{order.status.replace(/_/g, ' ')}</span>
                  <div className="text-sm font-semibold mt-1">{order.totalBoxes} boxes</div>
                  <div className="text-xs text-gray-400">ETB {order.totalValue.toFixed(0)}</div>
                </div>
              </div>
              {order.delivery && (
                <div className="mt-2 pt-2 border-t border-gray-100 text-xs text-gray-500">
                  Delivery: <span className="font-medium">{order.delivery.status?.replace(/_/g, ' ')}</span>
                  {order.delivery.salesperson && ` · SP: ${(order.delivery as any).salesperson?.name}`}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
