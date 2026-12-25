import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DollarSign, CheckCircle, AlertTriangle, X,
  BanknoteIcon, ArrowDownCircle, FileText, Landmark, Wallet,
  Shuffle, Calendar, Clock, Plus, Trash2, AlertOctagon,
} from 'lucide-react';
import api from '../../api/client';
import { CashRecord, PRESET_BANKS } from '../../types';
import { format } from 'date-fns';
import { useAuthStore } from '../../store/authStore';

type DepositMode = 'BANK' | 'CASH' | 'SPLIT';

/** One bank entry the salesperson fills in */
interface BankRow {
  bankName: string;    // 'CBE' | 'TeleBirr' | custom
  customName: string;  // only used when bankName === '__other__'
  amount: string;
  depositRef: string;
}

const EMPTY_BANK_ROW = (): BankRow => ({
  bankName: 'CBE', customName: '', amount: '', depositRef: '',
});

export default function SpCash() {
  const qc = useQueryClient();
  const { user } = useAuthStore();

  const [formMode, setFormMode] = useState<'new' | 'deposit' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCollected, setEditingCollected] = useState(0);

  // new-entry
  const [newCashCollected, setNewCashCollected] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // deposit fields
  const [depositMode, setDepositMode] = useState<DepositMode>('BANK');
  const [bankRows, setBankRows] = useState<BankRow[]>([EMPTY_BANK_ROW()]);
  const [cashAmount, setCashAmount] = useState('');     // cash-to-finance
  const [receivedBy, setReceivedBy] = useState('');     // finance person name
  const [depositNotes, setDepositNotes] = useState('');

  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'today' | 'pending' | 'date'>('today');
  const [pickedDate, setPickedDate] = useState(format(new Date(), 'yyyy-MM-dd'));

  const today = format(new Date(), 'yyyy-MM-dd');
  const isReadOnly = user?.role === 'ACCOUNTANT';

  const cashQuery =
    viewMode === 'today'     ? `date=${today}`
    : viewMode === 'pending' ? `status=pending&limit=100`
    : pickedDate             ? `date=${pickedDate}`
                             : `date=${today}`;

  const { data: records, isLoading } = useQuery<{ data: CashRecord[] }>({
    queryKey: ['cash-records', user?.id, viewMode, viewMode === 'date' ? pickedDate : null],
    queryFn: async () => (await api.get(`/cash?${cashQuery}`)).data,
  });

  const displayRecords = records?.data ?? [];

  const createMutation = useMutation({
    mutationFn: (payload: any) => api.post('/cash', payload),
    onSuccess: () => {
      setSuccess(formMode === 'deposit' ? 'Additional deposit submitted successfully!' : 'Cash record saved!');
      qc.invalidateQueries({ queryKey: ['cash-records'] });
      qc.invalidateQueries({ queryKey: ['kpi-sp'] });
      closeForm();
    },
    onError: (err: any) => setError(err.response?.data?.error || 'Failed to save'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) =>
      api.put(`/cash/${id}`, payload),
    onSuccess: () => {
      setSuccess('Deposit submitted successfully!');
      qc.invalidateQueries({ queryKey: ['cash-records'] });
      qc.invalidateQueries({ queryKey: ['kpi-sp'] });
      closeForm();
    },
    onError: (err: any) => setError(err.response?.data?.error || 'Failed to submit deposit'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/cash/${id}`),
    onSuccess: () => {
      setSuccess('Cash record cancelled and removed successfully.');
      setConfirmDeleteId(null);
      qc.invalidateQueries({ queryKey: ['cash-records'] });
      qc.invalidateQueries({ queryKey: ['kpi-sp'] });
    },
    onError: (err: any) => {
      setConfirmDeleteId(null);
      setError(err.response?.data?.error || 'Failed to cancel cash record');
    },
  });

  const isPending = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  // ── Form helpers ──────────────────────────────────────────────────────────

  function openNew() {
    setEditingId(null); setNewCashCollected(''); setNewNotes('');
    setError(''); setSuccess(''); setFormMode('new');
  }

  function openDeposit(r: CashRecord) {
    if (r.reconciledAt) return;
    setEditingId(r.id);
    setEditingCollected(r.cashCollected);

    const existingMode: DepositMode = r.depositMethod === 'SPLIT' ? 'SPLIT'
      : r.depositMethod === 'CASH' ? 'CASH' : 'BANK';
    setDepositMode(existingMode);

    // Restore bank rows from bankDeposits if present, otherwise fall back to legacy single field
    if (r.bankDeposits && r.bankDeposits.length > 0) {
      setBankRows(r.bankDeposits.map((bd) => ({
        bankName:   PRESET_BANKS.includes(bd.bankName as any) ? bd.bankName : '__other__',
        customName: PRESET_BANKS.includes(bd.bankName as any) ? '' : bd.bankName,
        amount:     bd.amount.toString(),
        depositRef: bd.depositRef,
      })));
    } else if (existingMode !== 'CASH') {
      setBankRows([{
        bankName:   'CBE',
        customName: '',
        amount:     r.bankDeposited > 0 ? r.bankDeposited.toString() : r.cashCollected.toString(),
        depositRef: r.depositRef ?? '',
      }]);
    } else {
      setBankRows([EMPTY_BANK_ROW()]);
    }

    setCashAmount(r.cashHandedOver > 0 ? r.cashHandedOver.toString() : '');
    setReceivedBy(r.receivedBy ?? '');
    setDepositNotes(r.notes && r.notes !== 'Auto-created from delivery confirmations' ? r.notes : '');
    setError(''); setSuccess(''); setFormMode('deposit');
  }

  function openAdditionalDeposit(r: CashRecord) {
    if (r.reconciledAt) return;
    const remaining = r.variance;
    setEditingId(null);
    setEditingCollected(remaining > 0 ? remaining : 0);
    setDepositMode('BANK');
    setBankRows([{ bankName: 'CBE', customName: '', amount: remaining > 0 ? remaining.toFixed(2) : '', depositRef: '' }]);
    setCashAmount(''); setReceivedBy(''); setDepositNotes('');
    setError(''); setSuccess(''); setFormMode('deposit');
  }

  function closeForm() { setFormMode(null); setEditingId(null); setError(''); }

  // ── Bank-row helpers ──────────────────────────────────────────────────────

  function updateBankRow(idx: number, patch: Partial<BankRow>) {
    setBankRows((prev) => prev.map((r, i) => i === idx ? { ...r, ...patch } : r));
  }

  function addBankRow() {
    setBankRows((prev) => [...prev, EMPTY_BANK_ROW()]);
  }

  function removeBankRow(idx: number) {
    setBankRows((prev) => prev.filter((_, i) => i !== idx));
  }

  // ── Totals ────────────────────────────────────────────────────────────────

  const totalBankEntered = bankRows.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
  const parsedCash       = parseFloat(cashAmount || '0') || 0;
  const totalDepositEntered =
    depositMode === 'BANK'  ? totalBankEntered
    : depositMode === 'CASH' ? parsedCash
    : totalBankEntered + parsedCash;
  const remaining = editingCollected - totalDepositEntered;

  // ── Submit ────────────────────────────────────────────────────────────────

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (formMode === 'new') {
      const collected = parseFloat(newCashCollected);
      if (!newCashCollected || isNaN(collected) || collected <= 0)
        return setError('Please enter a valid cash collected amount');
      createMutation.mutate({ cashCollected: collected, notes: newNotes || undefined });
      return;
    }

    if (formMode === 'deposit') {
      // Validate bank rows
      if (depositMode === 'BANK' || depositMode === 'SPLIT') {
        for (let i = 0; i < bankRows.length; i++) {
          const row = bankRows[i];
          const resolvedName = row.bankName === '__other__' ? row.customName.trim() : row.bankName;
          if (!resolvedName) return setError(`Bank ${i + 1}: bank name is required`);
          if (!(parseFloat(row.amount) > 0)) return setError(`Bank ${i + 1}: amount must be a positive number`);
          if (!row.depositRef.trim()) return setError(`Bank ${i + 1}: bank slip / reference is required`);
        }
        if (totalBankEntered <= 0) return setError('Please enter at least one bank deposit amount');
      }
      if (depositMode === 'CASH' || depositMode === 'SPLIT') {
        if (parsedCash <= 0) return setError('Please enter the cash hand-over amount');
        if (!receivedBy.trim()) return setError('Please enter the name of the finance person who received the cash');
      }

      const resolvedBankDeposits = (depositMode === 'BANK' || depositMode === 'SPLIT')
        ? bankRows.map((row) => ({
            bankName:   row.bankName === '__other__' ? row.customName.trim() : row.bankName,
            amount:     parseFloat(row.amount),
            depositRef: row.depositRef.trim(),
          }))
        : [];

      const payload: any = {
        cashCollected:  editingCollected,
        bankDeposits:   resolvedBankDeposits.length > 0 ? resolvedBankDeposits : undefined,
        cashHandedOver: (depositMode === 'CASH' || depositMode === 'SPLIT') ? parsedCash : 0,
        receivedBy:     (depositMode === 'CASH' || depositMode === 'SPLIT') ? receivedBy.trim() : undefined,
        notes:          depositNotes.trim() || undefined,
      };

      if (editingId === null) {
        createMutation.mutate(payload);
      } else {
        updateMutation.mutate({ id: editingId, payload });
      }
    }
  }

  const showForm = formMode !== null;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-xl mx-auto">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1>{isReadOnly ? 'Cash Records History' : 'Cash Record'}</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {isReadOnly
              ? 'View cash records submitted by the sales team.'
              : 'Cash collected updates automatically when you confirm a delivery. At end of day, submit your deposit to complete the record.'}
          </p>
        </div>
        {!showForm && !isReadOnly && (
          <button className="btn btn-secondary shrink-0" onClick={openNew}>
            <DollarSign size={15} /> New Entry
          </button>
        )}
      </div>

      {success && (
        <div className="flex items-center gap-2 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
          <CheckCircle size={16} className="shrink-0" /> {success}
        </div>
      )}

      {/* ── VIEW FILTER ─────────────────────────────────────────── */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden text-sm shadow-sm">
          <button type="button"
            className={`px-3 py-1.5 font-medium transition-colors ${viewMode === 'today' ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
            onClick={() => setViewMode('today')}>
            Today
          </button>
          <button type="button"
            className={`px-3 py-1.5 font-medium transition-colors border-l border-gray-200 ${viewMode === 'pending' ? 'bg-orange-500 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
            onClick={() => setViewMode('pending')}>
            <span className="inline-flex items-center gap-1"><Clock size={13} /> Pending Deposits</span>
          </button>
          <button type="button"
            className={`px-3 py-1.5 font-medium transition-colors border-l border-gray-200 ${viewMode === 'date' ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
            onClick={() => setViewMode('date')}>
            <span className="inline-flex items-center gap-1"><Calendar size={13} /> Pick Date</span>
          </button>
        </div>
        {viewMode === 'date' && (
          <input type="date" className="input max-w-[180px]" value={pickedDate} max={today}
            onChange={e => setPickedDate(e.target.value)} />
        )}
        {viewMode === 'pending' && (
          <span className="text-xs text-orange-600">
            Cash collected but not yet submitted — across all dates.
          </span>
        )}
      </div>

      {/* ── FORM ───────────────────────────────────────────────────── */}
      {showForm && !isReadOnly && (
        <div className="card border-2 border-primary-200 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {formMode === 'new'
                ? <DollarSign size={18} className="text-primary-600" />
                : <ArrowDownCircle size={18} className="text-blue-600" />}
              <div>
                <h2 className="text-base font-semibold leading-tight">
                  {formMode === 'new' ? 'Record Cash Collected' : 'Submit Deposit'}
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formMode === 'new' ? 'Manually log cash you collected.' : 'Record how you handed over the cash.'}
                </p>
              </div>
            </div>
            <button type="button" onClick={closeForm} className="p-1 rounded hover:bg-gray-100 text-gray-400">
              <X size={18} />
            </button>
          </div>

          {error && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm">{error}</div>}

          <form onSubmit={handleSubmit} className="space-y-4">

            {/* ── NEW RECORD MODE ── */}
            {formMode === 'new' && (
              <>
                <div>
                  <label className="label">Cash Collected (ETB) *</label>
                  <input type="number" step="0.01" min="0" className="input" placeholder="0.00"
                    value={newCashCollected} onChange={e => setNewCashCollected(e.target.value)} autoFocus required />
                </div>
                <div>
                  <label className="label">Notes <span className="text-gray-400 font-normal">(optional)</span></label>
                  <textarea className="input resize-none" rows={2} value={newNotes}
                    onChange={e => setNewNotes(e.target.value)} />
                </div>
              </>
            )}

            {/* ── DEPOSIT MODE ── */}
            {formMode === 'deposit' && (
              <>
                {/* Cash collected summary */}
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                  <div className="text-xs text-blue-600 font-medium mb-1">Cash Collected</div>
                  <div className="text-2xl font-bold text-blue-900">
                    ETB {editingCollected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                </div>

                {/* Deposit method — 3-way toggle */}
                <div>
                  <label className="label">Deposit Method *</label>
                  <div className="flex gap-2">
                    <button type="button"
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg border text-sm font-medium transition-colors ${depositMode === 'BANK' ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}
                      onClick={() => { setDepositMode('BANK'); setCashAmount(''); }}>
                      <Landmark size={14} /> Bank
                    </button>
                    <button type="button"
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg border text-sm font-medium transition-colors ${depositMode === 'CASH' ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}
                      onClick={() => { setDepositMode('CASH'); }}>
                      <Wallet size={14} /> Cash
                    </button>
                    <button type="button"
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg border text-sm font-medium transition-colors ${depositMode === 'SPLIT' ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}
                      onClick={() => setDepositMode('SPLIT')}>
                      <Shuffle size={14} /> Split
                    </button>
                  </div>
                </div>

                {/* ── BANK ROWS ── */}
                {(depositMode === 'BANK' || depositMode === 'SPLIT') && (
                  <div className={`space-y-3 ${depositMode === 'SPLIT' ? 'p-3 bg-blue-50 border border-blue-200 rounded-lg' : ''}`}>
                    {depositMode === 'SPLIT' && (
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700">
                        <Landmark size={13} /> Bank Deposits
                      </div>
                    )}

                    {bankRows.map((row, idx) => (
                      <div key={idx} className="space-y-2 border border-blue-100 rounded-lg p-3 bg-white relative">
                        {/* Bank name row */}
                        <div className="flex items-center gap-2">
                          <div className="flex-1">
                            <label className="label">Bank {bankRows.length > 1 ? `#${idx + 1}` : ''} *</label>
                            <select
                              className="input"
                              value={row.bankName}
                              onChange={e => updateBankRow(idx, { bankName: e.target.value, customName: '' })}>
                              {PRESET_BANKS.map(b => (
                                <option key={b} value={b}>{b}</option>
                              ))}
                              <option value="__other__">Other…</option>
                            </select>
                          </div>
                          {bankRows.length > 1 && (
                            <button type="button"
                              className="mt-5 p-1.5 rounded text-red-400 hover:bg-red-50"
                              onClick={() => removeBankRow(idx)}
                              title="Remove this bank">
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>

                        {/* Custom bank name */}
                        {row.bankName === '__other__' && (
                          <div>
                            <label className="label">Bank Name *</label>
                            <input type="text" className="input" placeholder="e.g. Dashen, Awash…"
                              value={row.customName}
                              onChange={e => updateBankRow(idx, { customName: e.target.value })} />
                          </div>
                        )}

                        {/* Amount */}
                        <div>
                          <label className="label">Amount (ETB) *</label>
                          <input type="number" step="0.01" min="0" className="input text-lg font-bold"
                            placeholder="0.00"
                            value={row.amount}
                            onChange={e => updateBankRow(idx, { amount: e.target.value })}
                            autoFocus={idx === 0 && depositMode === 'BANK'} />
                        </div>

                        {/* Deposit ref */}
                        <div>
                          <label className="label">Bank Slip / Reference *</label>
                          <input type="text" className="input"
                            placeholder={row.bankName === 'TeleBirr' ? 'e.g. TLP-20261115-XXXX' : 'e.g. CBE-TXN-20261115'}
                            value={row.depositRef}
                            onChange={e => updateBankRow(idx, { depositRef: e.target.value })} />
                        </div>
                      </div>
                    ))}

                    {/* Add another bank */}
                    <button type="button"
                      className="btn btn-secondary btn-sm w-full justify-center border-dashed"
                      onClick={addBankRow}>
                      <Plus size={14} /> Add Another Bank
                    </button>

                    {/* Bank total when multiple rows */}
                    {bankRows.length > 1 && totalBankEntered > 0 && (
                      <div className="flex justify-between text-sm font-semibold text-blue-700 px-1">
                        <span className="flex items-center gap-1"><Landmark size={13} /> Total Bank</span>
                        <span>ETB {totalBankEntered.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* ── CASH HAND-OVER section ── */}
                {(depositMode === 'CASH' || depositMode === 'SPLIT') && (
                  <div className={`space-y-3 ${depositMode === 'SPLIT' ? 'p-3 bg-green-50 border border-green-200 rounded-lg' : ''}`}>
                    {depositMode === 'SPLIT' && (
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-green-700">
                        <Wallet size={13} /> Cash to Finance
                      </div>
                    )}
                    <div>
                      <label className="label">
                        {depositMode === 'SPLIT' ? 'Cash Amount (ETB) *' : 'Amount Handed to Finance (ETB) *'}
                      </label>
                      <input type="number" step="0.01" min="0" className="input text-lg font-bold"
                        placeholder="0.00" value={cashAmount}
                        onChange={e => setCashAmount(e.target.value)}
                        autoFocus={depositMode === 'CASH'} />
                    </div>
                    <div>
                      <label className="label">Received By (Finance Person Name) *</label>
                      <input type="text" className="input" placeholder="e.g. Meron Hailu"
                        value={receivedBy} onChange={e => setReceivedBy(e.target.value)} />
                    </div>
                  </div>
                )}

                {/* ── Deposit summary for SPLIT ── */}
                {depositMode === 'SPLIT' && (totalBankEntered > 0 || parsedCash > 0) && (
                  <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg space-y-1.5 text-sm">
                    <div className="text-xs font-semibold text-purple-700 mb-1">Deposit Summary</div>
                    {totalBankEntered > 0 && (
                      <div className="flex justify-between text-blue-700">
                        <span className="flex items-center gap-1"><Landmark size={12} /> Bank Total</span>
                        <span className="font-semibold">ETB {totalBankEntered.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                    {parsedCash > 0 && (
                      <div className="flex justify-between text-green-700">
                        <span className="flex items-center gap-1"><Wallet size={12} /> Cash to Finance</span>
                        <span className="font-semibold">ETB {parsedCash.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                    <div className="border-t border-purple-200 pt-1.5 flex justify-between text-purple-800 font-bold">
                      <span>Total Deposited</span>
                      <span>ETB {totalDepositEntered.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                  </div>
                )}

                {/* ── Remaining / variance indicator ── */}
                {totalDepositEntered > 0 && (
                  <div className={`p-3 border rounded-lg text-sm font-medium ${
                    Math.abs(remaining) < 0.01
                      ? 'bg-green-50 border-green-200 text-green-700'
                      : remaining > 0
                      ? 'bg-orange-50 border-orange-200 text-orange-700'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}>
                    {Math.abs(remaining) < 0.01 ? (
                      <span className="flex items-center gap-2"><CheckCircle size={15} /> Balanced — full amount deposited</span>
                    ) : remaining > 0 ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <AlertTriangle size={15} />
                          <span>Remaining: ETB {remaining.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="text-xs opacity-80">
                          Depositing less than collected — the remaining amount will appear as a variance.
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <AlertTriangle size={15} />
                          <span>Over-deposited by ETB {Math.abs(remaining).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="text-xs opacity-80">Deposited amount exceeds collected — please verify.</div>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="label">Notes <span className="text-gray-400 font-normal">(optional)</span></label>
                  <textarea className="input resize-none" rows={2} value={depositNotes}
                    onChange={e => setDepositNotes(e.target.value)} />
                </div>
              </>
            )}

            <div className="flex gap-2 pt-1">
              <button type="submit" disabled={isPending} className="btn-primary flex-1 justify-center">
                {formMode === 'new' ? <DollarSign size={15} /> : <ArrowDownCircle size={15} />}
                {isPending ? 'Saving…' : formMode === 'new' ? 'Save Record' : 'Submit Deposit'}
              </button>
              <button type="button" className="btn btn-secondary px-4" onClick={closeForm} disabled={isPending}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── RECORDS LIST ── */}
      {isLoading ? (
        <div className="flex justify-center py-8">
          <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-primary-600" />
        </div>
      ) : displayRecords.length === 0 && !showForm ? (
        <div className="card text-center py-10 text-gray-400 space-y-3">
          <BanknoteIcon size={36} className="mx-auto opacity-30" />
          <p className="text-sm">
            {viewMode === 'today' ? 'No cash records for today yet.'
              : viewMode === 'pending' ? 'No pending deposits — all collected cash has been submitted.'
              : `No cash records for ${pickedDate ? format(new Date(pickedDate), 'dd MMM yyyy') : 'the selected date'}.`}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-gray-600">
            {viewMode === 'today' ? "Today's Records"
              : viewMode === 'pending' ? 'Pending Deposits (all dates)'
              : `Records · ${pickedDate ? format(new Date(pickedDate), 'dd MMM yyyy') : ''}`}
          </h2>
          {displayRecords.map((r, idx) => {
            const isReconciled = !!r.reconciledAt;
            const depositDone  = r.cashDeposited > 0;
            const needsDeposit = !isReconciled && !depositDone;
            const hasRemaining = !isReconciled && Math.abs(r.variance) >= 0.01;
            const isSplit      = r.depositMethod === 'SPLIT';
            const hasMultiBanks = r.bankDeposits && r.bankDeposits.length > 1;
            const isManual     = r.notes !== 'Auto-created from delivery confirmations';

            return (
              <div key={r.id} className={`card border-l-4 ${isReconciled ? 'border-green-400' : depositDone ? 'border-blue-400' : 'border-orange-400'}`}>
                {/* Header */}
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-gray-500 bg-gray-100 rounded px-2 py-0.5">
                    Record #{idx + 1}
                    {viewMode !== 'today' && (
                      <span className="ml-1.5 font-normal text-gray-400">
                        · {format(new Date(r.recordDate), 'dd MMM yyyy')}
                      </span>
                    )}
                  </span>
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                    isReconciled ? 'bg-green-100 text-green-700'
                    : depositDone ? 'bg-blue-100 text-blue-700'
                    : 'bg-orange-100 text-orange-700'
                  }`}>
                    {isReconciled ? '✓ Reconciled' : depositDone ? 'Deposit Submitted' : 'Pending Deposit'}
                  </span>
                </div>

                {/* Cash collected */}
                <div className="mb-3">
                  <div className="text-xs text-gray-400 mb-0.5">Cash Collected</div>
                  <div className="text-2xl font-bold text-gray-900">
                    ETB {r.cashCollected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                </div>

                {/* Deposit details */}
                {depositDone && (
                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-2.5 mb-3 space-y-1.5 text-xs">

                    {/* Per-bank rows */}
                    {(r.bankDeposits && r.bankDeposits.length > 0) ? (
                      <>
                        {r.bankDeposits.map((bd) => (
                          <div key={bd.id}>
                            <div className="flex items-center gap-1.5 text-blue-700 font-medium">
                              <Landmark size={12} />
                              <span>{bd.bankName}</span>
                              <span className="ml-auto font-bold text-gray-900">
                                ETB {bd.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                              </span>
                            </div>
                            {bd.depositRef && (
                              <div className="flex items-center gap-1 text-blue-600 font-mono pl-5">
                                <FileText size={11} /> {bd.depositRef}
                              </div>
                            )}
                          </div>
                        ))}
                        {hasMultiBanks && (
                          <div className="border-t border-gray-200 pt-1 flex justify-between text-gray-600 font-semibold">
                            <span>Bank Total</span>
                            <span>ETB {r.bankDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                          </div>
                        )}
                      </>
                    ) : (
                      /* Legacy single-bank display */
                      r.depositMethod !== 'CASH' && r.bankDeposited > 0 && (
                        <div className="flex items-center gap-1.5 text-blue-700 font-medium">
                          <Landmark size={12} />
                          <span>Bank Deposit</span>
                          <span className="ml-auto font-bold text-gray-900">
                            ETB {r.bankDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      )
                    )}

                    {/* Cash hand-over (always shown if present) */}
                    {r.cashHandedOver > 0 && (
                      <>
                        <div className="flex items-center gap-1.5 text-green-700 font-medium">
                          <Wallet size={12} />
                          <span>Cash to Finance</span>
                          <span className="ml-auto font-bold text-gray-900">
                            ETB {r.cashHandedOver.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        {r.receivedBy && (
                          <div className="pl-5 text-gray-600">
                            Received by: <span className="font-medium">{r.receivedBy}</span>
                          </div>
                        )}
                      </>
                    )}

                    {/* Total when split */}
                    {isSplit && (
                      <div className="border-t border-gray-200 pt-1.5 flex justify-between text-gray-700 font-semibold">
                        <span className="flex items-center gap-1"><Shuffle size={11} /> Total Deposited</span>
                        <span>ETB {r.cashDeposited.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}

                    {/* Remaining / variance */}
                    {hasRemaining ? (
                      <div className="border-t border-orange-200 pt-1.5 flex items-center justify-between text-orange-600 font-semibold">
                        <span className="flex items-center gap-1"><AlertTriangle size={11} /> Remaining</span>
                        <span>ETB {r.variance.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    ) : !isReconciled && (
                      <div className="border-t border-green-200 pt-1.5 text-green-600 font-medium flex items-center gap-1">
                        <CheckCircle size={11} /> Fully deposited
                      </div>
                    )}
                  </div>
                )}

                {/* Remaining badge when no deposit yet */}
                {needsDeposit && (
                  <div className="flex items-center justify-between bg-orange-50 border border-orange-200 rounded-lg px-3 py-2 mb-3 text-sm">
                    <span className="text-orange-600 font-medium">Remaining to deposit</span>
                    <span className="font-bold text-orange-700">
                      ETB {r.cashCollected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                )}

                {/* Action buttons */}
                {!isReconciled && !isReadOnly && (
                  <div className="flex gap-2">
                    <button className="btn btn-primary btn-sm flex-1 justify-center" onClick={() => openDeposit(r)}>
                      <ArrowDownCircle size={13} />
                      {needsDeposit ? 'Submit Deposit' : 'Update Deposit'}
                    </button>
                    {!needsDeposit && hasRemaining && (
                      <button className="btn btn-secondary btn-sm flex-1 justify-center"
                        onClick={() => openAdditionalDeposit(r)}>
                        <ArrowDownCircle size={13} /> Deposit Remaining
                      </button>
                    )}
                    {isManual && (
                      <button
                        className="btn btn-sm justify-center px-3 border border-red-200 text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors"
                        onClick={() => { setError(''); setSuccess(''); setConfirmDeleteId(r.id); }}
                        title="Cancel this entry">
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                )}

                {isReconciled && (
                  <div className="text-xs text-green-600 font-medium flex items-center gap-1 mt-1">
                    <CheckCircle size={12} /> Confirmed by accountant
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ── CONFIRM DELETE DIALOG ─────────────────────────────────────── */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-red-100 rounded-full">
                <AlertOctagon size={22} className="text-red-600" />
              </div>
              <div>
                <h3 className="font-semibold text-gray-900">Cancel this cash entry?</h3>
                <p className="text-xs text-gray-500 mt-0.5">This action cannot be undone.</p>
              </div>
            </div>
            <p className="text-sm text-gray-600">
              This manual cash entry and its deposit details will be permanently removed.
              A record of this cancellation will be kept in the audit log.
            </p>
            <div className="flex gap-2 pt-1">
              <button
                className="flex-1 py-2 rounded-lg border border-red-300 bg-red-600 text-white text-sm font-semibold hover:bg-red-700 transition-colors disabled:opacity-50"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(confirmDeleteId)}>
                {deleteMutation.isPending ? 'Cancelling…' : 'Yes, Cancel Entry'}
              </button>
              <button
                className="flex-1 py-2 rounded-lg border border-gray-300 text-gray-600 text-sm font-medium hover:bg-gray-50 transition-colors"
                disabled={deleteMutation.isPending}
                onClick={() => setConfirmDeleteId(null)}>
                Keep It
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
