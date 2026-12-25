import { useQuery } from '@tanstack/react-query';
import { CheckCircle, XCircle, Clock, Phone, MessageSquare } from 'lucide-react';
import api from '../../api/client';
import { Order } from '../../types';
import { format } from 'date-fns';

export default function ObPreviousDayOrders() {
  const { data: orders, isLoading, refetch } = useQuery<Order[]>({
    queryKey: ['ob-previous-day'],
    queryFn: async () => {
      const res = await api.get('/orders/previous-day');
      return res.data;
    },
  });

  const yesterday = format(new Date(Date.now() - 86400000), 'dd MMM yyyy');

  const delivered = orders?.filter(o => o.status === 'DELIVERED' || o.status === 'PARTIALLY_DELIVERED') || [];
  const failed = orders?.filter(o => o.status === 'FAILED') || [];
  const pending = orders?.filter(o => !['DELIVERED', 'PARTIALLY_DELIVERED', 'FAILED', 'CANCELLED'].includes(o.status)) || [];

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-4xl mx-auto">
      <div>
        <h1>Previous Day Orders</h1>
        <p className="text-sm text-gray-500 mt-0.5">Orders from {yesterday} — check delivery status</p>
      </div>

      {/* Summary */}
      {orders && (
        <div className="grid grid-cols-3 gap-3">
          <div className="card text-center border-green-100">
            <div className="text-2xl font-bold text-green-600">{delivered.length}</div>
            <div className="text-xs text-gray-500">Delivered</div>
          </div>
          <div className="card text-center border-red-100">
            <div className="text-2xl font-bold text-red-600">{failed.length}</div>
            <div className="text-xs text-gray-500">Failed</div>
          </div>
          <div className="card text-center border-yellow-100">
            <div className="text-2xl font-bold text-yellow-600">{pending.length}</div>
            <div className="text-xs text-gray-500">Pending</div>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      ) : orders?.length === 0 ? (
        <div className="text-center py-12 text-gray-400">
          <Clock size={36} className="mx-auto mb-2 opacity-40" />
          <p>No orders from yesterday</p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders?.map(order => (
            <OrderCard key={order.id} order={order} onRefresh={refetch} />
          ))}
        </div>
      )}
    </div>
  );
}

function OrderCard({ order, onRefresh }: { order: Order; onRefresh: () => void }) {
  const delivery = order.delivery;
  const statusIcon = ({
    DELIVERED: <CheckCircle size={16} className="text-green-600" />,
    PARTIALLY_DELIVERED: <CheckCircle size={16} className="text-yellow-600" />,
    FAILED: <XCircle size={16} className="text-red-600" />,
  } as Record<string, React.ReactNode>)[order.status] || <Clock size={16} className="text-gray-400" />;

  const statusColor = ({
    DELIVERED: 'border-l-4 border-green-400',
    PARTIALLY_DELIVERED: 'border-l-4 border-yellow-400',
    FAILED: 'border-l-4 border-red-400',
  } as Record<string, string>)[order.status] || 'border-l-4 border-gray-200';

  return (
    <div className={`card ${statusColor}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="flex items-center gap-2">
            {statusIcon}
            <span className="font-semibold text-gray-900">{order.outlet?.name}</span>
          </div>
          <div className="text-xs text-gray-500 mt-1 ml-6">
            {order.orderNumber} · {order.totalBoxes} boxes · ETB {order.totalValue.toFixed(0)}
          </div>
          <div className="flex gap-2 mt-2 ml-6 flex-wrap">
            {order.items?.map(item => (
              <span key={item.id} className="text-xs bg-gray-100 px-2 py-0.5 rounded">
                {item.product?.flavor}: {item.qtyBoxes}
              </span>
            ))}
          </div>
        </div>
        <div className="text-right shrink-0">
          <span className="text-xs text-gray-400">
            {delivery?.salesperson ? `SP: ${(delivery.salesperson as any).name}` : 'No SP assigned'}
          </span>
        </div>
      </div>

      {/* Delivery status detail */}
      {delivery?.status === 'FAILED' && (
        <div className="mt-3 p-3 bg-red-50 rounded-lg">
          <div className="text-sm font-medium text-red-700">
            ❌ Delivery Failed: {delivery.failureReason?.replace(/_/g, ' ')}
          </div>
          {delivery.failureNotes && (
            <div className="text-xs text-red-600 mt-1">{delivery.failureNotes}</div>
          )}
          {delivery.followUpNotes && (
            <div className="text-xs text-green-600 mt-1">
              ✓ Followed up: {delivery.followUpNotes}
            </div>
          )}
          <div className="flex gap-2 mt-2">
            {order.outlet?.phone && (
              <a
                href={`tel:${order.outlet.phone}`}
                className="btn btn-sm btn-secondary"
              >
                <Phone size={13} /> Call Outlet
              </a>
            )}
          </div>
        </div>
      )}

      {delivery?.status === 'DELIVERED' && (
        <div className="mt-2 p-2 bg-green-50 rounded text-xs text-green-700">
          ✓ Delivered on {delivery.deliveredAt ? format(new Date(delivery.deliveredAt), 'dd MMM HH:mm') : 'unknown time'}
        </div>
      )}
    </div>
  );
}
