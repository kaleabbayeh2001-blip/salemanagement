import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Phone, MessageSquare, CheckCircle } from 'lucide-react';
import api from '../../api/client';
import { Delivery } from '../../types';
import { format } from 'date-fns';

const FAILURE_LABELS: Record<string, string> = {
  OUTLET_CLOSED: 'Outlet Closed',
  CUSTOMER_UNAVAILABLE: 'Customer Unavailable',
  CUSTOMER_CANCELLED: 'Customer Cancelled',
  INSUFFICIENT_CASH: 'Insufficient Cash',
  WRONG_LOCATION: 'Wrong Location',
  PRODUCT_UNAVAILABLE: 'Product Unavailable',
  PRICE_ISSUE: 'Price Issue',
  CUSTOMER_REFUSED: 'Customer Refused',
  ROUTE_PROBLEM: 'Route Problem',
  OTHER: 'Other',
};

export default function ObFailedFollowUp() {
  const qc = useQueryClient();
  const [followUpId, setFollowUpId] = useState<string | null>(null);
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [successId, setSuccessId] = useState<string | null>(null);

  const { data: deliveries, isLoading } = useQuery<Delivery[]>({
    queryKey: ['failed-deliveries-ob'],
    queryFn: async () => {
      const res = await api.get('/deliveries/failed');
      // backend returns paginated { data: [...], total, page, limit }
      return res.data.data ?? res.data;
    },
  });

  const followUpMutation = useMutation({
    mutationFn: async ({ id, notes }: { id: string; notes: string }) => {
      const res = await api.put(`/deliveries/${id}/follow-up`, { followUpNotes: notes });
      return res.data;
    },
    onSuccess: (_, vars) => {
      setSuccessId(vars.id);
      setFollowUpId(null);
      setFollowUpNotes('');
      qc.invalidateQueries({ queryKey: ['failed-deliveries-ob'] });
    },
  });

  const notFollowedUp = deliveries?.filter(d => !d.followedUpAt) || [];
  const followedUp = deliveries?.filter(d => d.followedUpAt) || [];

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-4xl mx-auto">
      <div>
        <h1>Failed Delivery Follow-up</h1>
        <p className="text-sm text-gray-500 mt-0.5">Contact outlets and record resolution for failed deliveries</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3">
        <div className="card text-center">
          <div className="text-2xl font-bold text-red-600">{notFollowedUp.length}</div>
          <div className="text-xs text-gray-500">Needs Follow-up</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-green-600">{followedUp.length}</div>
          <div className="text-xs text-gray-500">Followed Up</div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      ) : deliveries?.length === 0 ? (
        <div className="text-center py-12 text-gray-400">
          <CheckCircle size={36} className="mx-auto mb-2 opacity-40 text-green-400" />
          <p>No failed deliveries to follow up!</p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Pending follow-ups first */}
          {notFollowedUp.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-red-600 mb-2 flex items-center gap-2">
                <AlertTriangle size={14} /> Needs Follow-up ({notFollowedUp.length})
              </h2>
              {notFollowedUp.map(d => (
                <FailedCard
                  key={d.id}
                  delivery={d}
                  followUpId={followUpId}
                  followUpNotes={followUpNotes}
                  successId={successId}
                  onStartFollowUp={(id: string | null) => { setFollowUpId(id); setFollowUpNotes(''); }}
                  onSubmit={() => followUpMutation.mutate({ id: followUpId!, notes: followUpNotes })}
                  onNotesChange={setFollowUpNotes}
                  loading={followUpMutation.isPending}
                />
              ))}
            </div>
          )}

          {followedUp.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-green-600 mb-2 flex items-center gap-2">
                <CheckCircle size={14} /> Followed Up ({followedUp.length})
              </h2>
              {followedUp.map(d => (
                <FailedCard
                  key={d.id}
                  delivery={d}
                  followUpId={null}
                  followUpNotes=""
                  successId={successId}
                  onStartFollowUp={() => {}}
                  onSubmit={() => {}}
                  onNotesChange={() => {}}
                  loading={false}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FailedCard({ delivery, followUpId, followUpNotes, successId, onStartFollowUp, onSubmit, onNotesChange, loading }: any) {
  const isFollowingUp = followUpId === delivery.id;
  const isDone = !!delivery.followedUpAt;

  return (
    <div className={`card mb-3 ${isDone ? 'border-green-100' : 'border-red-100'} border`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="font-semibold text-gray-900">{delivery.order?.outlet?.name}</div>
          <div className="text-xs text-gray-500 mt-0.5">
            {delivery.order?.orderNumber} · {delivery.order?.totalBoxes} boxes ·{' '}
            {format(new Date(delivery.scheduledDate), 'dd MMM yyyy')}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="badge badge-red text-xs">
              {FAILURE_LABELS[delivery.failureReason] || delivery.failureReason}
            </span>
          </div>
          {delivery.failureNotes && (
            <div className="text-xs text-gray-500 mt-1 italic">"{delivery.failureNotes}"</div>
          )}
        </div>
        <div className="text-right shrink-0 text-xs text-gray-400">
          SP: {delivery.salesperson?.name}
        </div>
      </div>

      {isDone ? (
        <div className="mt-2 p-2 bg-green-50 rounded text-xs text-green-700">
          ✓ Followed up on {format(new Date(delivery.followedUpAt), 'dd MMM HH:mm')}
          {delivery.followUpNotes && <div className="mt-0.5 italic">"{delivery.followUpNotes}"</div>}
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {delivery.order?.outlet?.phone && (
            <a href={`tel:${delivery.order.outlet.phone}`} className="btn btn-sm btn-secondary w-fit">
              <Phone size={13} /> Call Outlet
            </a>
          )}
          {!isFollowingUp ? (
            <button
              className="btn btn-sm btn-primary w-fit"
              onClick={() => onStartFollowUp(delivery.id)}
            >
              <MessageSquare size={13} /> Record Follow-up
            </button>
          ) : (
            <div className="space-y-2">
              <textarea
                className="input resize-none text-sm"
                rows={2}
                placeholder="Describe follow-up action taken..."
                value={followUpNotes}
                onChange={e => onNotesChange(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  className="btn btn-sm btn-primary"
                  onClick={onSubmit}
                  disabled={loading || !followUpNotes}
                >
                  {loading ? 'Saving...' : 'Save'}
                </button>
                <button
                  className="btn btn-sm btn-secondary"
                  onClick={() => onStartFollowUp(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
