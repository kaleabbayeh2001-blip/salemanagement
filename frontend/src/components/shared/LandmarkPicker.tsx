/**
 * LandmarkPicker
 *
 * Replaces the old LandmarkSelect combobox.
 *
 * UX:
 *  • All landmarks are shown as tappable rows — one tap selects.
 *  • A search box at the top filters the list by substring.
 *  • When a landmark is selected, a preview of the outlet code that will be
 *    assigned is shown (e.g. "BO-0003") — read from `landmark.nextSeq`.
 *    This is purely informational; the real code is generated on the backend
 *    inside a transaction.
 *  • If no landmark matches the search, an inline "Add" button appears so the
 *    user can create a new landmark without leaving the form.
 *
 * Props:
 *   value      – currently selected landmark name (empty string = none)
 *   onChange   – called with { name, previewCode } when user picks or clears
 *   disabled   – disables all interaction during parent form submission
 */

import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Search, MapPin, Plus, Loader2, Check, X, ChevronDown, ChevronUp,
} from 'lucide-react';
import api from '../../api/client';
import { Landmark } from '../../types';

interface PickerValue {
  name: string;
  previewCode: string; // e.g. "BO-0003" — shown to user, generated on backend for real
}

interface Props {
  value: string;            // landmark name, or '' for none
  onChange: (v: PickerValue | null) => void;
  disabled?: boolean;
}

/** Pad nextSeq to 4 digits to build the preview code e.g. BO-0003 */
function buildPreviewCode(lm: Landmark): string {
  return `${lm.code}-${String(lm.nextSeq).padStart(4, '0')}`;
}

export default function LandmarkPicker({ value, onChange, disabled = false }: Props) {
  const qc = useQueryClient();

  const [open, setOpen]         = useState(false);
  const [filter, setFilter]     = useState('');
  const [showAdd, setShowAdd]   = useState(false);
  const [newName, setNewName]   = useState('');
  const [addError, setAddError] = useState('');

  // Fetch all active landmarks (small list, cache 5 min)
  const { data: landmarks = [], isLoading } = useQuery<Landmark[]>({
    queryKey: ['landmarks'],
    queryFn: async () => (await api.get('/landmarks')).data,
    staleTime: 5 * 60_000,
  });

  // Filtered list based on search
  const q        = filter.trim().toLowerCase();
  const filtered = q
    ? landmarks.filter(lm => lm.name.toLowerCase().includes(q))
    : landmarks;

  // Exact match check (used to hide the Add button)
  const exactMatch = landmarks.find(
    lm => lm.name.toLowerCase() === q
  );

  // Keep filter and panel state in sync when value is cleared externally
  useEffect(() => {
    if (!value) {
      setFilter('');
      setShowAdd(false);
    }
  }, [value]);

  /* ── Create landmark mutation ── */
  const createMutation = useMutation({
    mutationFn: async (name: string) =>
      (await api.post('/landmarks', { name })).data as Landmark,
    onSuccess: (lm) => {
      qc.invalidateQueries({ queryKey: ['landmarks'] });
      onChange({ name: lm.name, previewCode: buildPreviewCode(lm) });
      setShowAdd(false);
      setNewName('');
      setAddError('');
      setFilter('');
      setOpen(false);
    },
    onError: (err: any) =>
      setAddError(err.response?.data?.error || 'Failed to add landmark'),
  });

  /* ── handlers ── */
  function selectLandmark(lm: Landmark) {
    onChange({ name: lm.name, previewCode: buildPreviewCode(lm) });
    setOpen(false);
    setFilter('');
    setShowAdd(false);
  }

  function clearSelection() {
    onChange(null);
    setFilter('');
    setOpen(false);
    setShowAdd(false);
  }

  function handleAdd() {
    const name = newName.trim();
    if (!name) return;
    if (landmarks.some(lm => lm.name.toLowerCase() === name.toLowerCase())) {
      setAddError('A landmark with this name already exists — select it from the list.');
      return;
    }
    setAddError('');
    createMutation.mutate(name);
  }

  const selectedLandmark = landmarks.find(lm => lm.name === value);

  return (
    <div className="space-y-2">
      {/* ── Trigger button (collapsed state) ── */}
      {!open && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(true)}
          className={`w-full flex items-center gap-2 px-3 py-2 border rounded-lg text-sm transition-colors text-left
            ${disabled ? 'opacity-50 cursor-not-allowed bg-gray-50' : 'bg-white hover:border-blue-400 cursor-pointer'}
            ${value ? 'border-blue-400 bg-blue-50' : 'border-gray-300'}`}
        >
          <MapPin size={14} className={value ? 'text-blue-500' : 'text-gray-400'} />
          <span className={`flex-1 truncate ${value ? 'text-blue-700 font-medium' : 'text-gray-400'}`}>
            {value || 'Select landmark…'}
          </span>
          {value && !disabled && (
            <span
              role="button"
              tabIndex={0}
              onMouseDown={e => { e.stopPropagation(); clearSelection(); }}
              onKeyDown={e => e.key === 'Enter' && clearSelection()}
              className="p-0.5 text-gray-400 hover:text-red-500 rounded"
              aria-label="Clear landmark"
            >
              <X size={12} />
            </span>
          )}
          <ChevronDown size={13} className="text-gray-400 shrink-0" />
        </button>
      )}

      {/* ── Expanded panel ── */}
      {open && !disabled && (
        <div className="border border-blue-400 rounded-xl bg-white shadow-md overflow-hidden">

          {/* Search bar */}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-100 bg-gray-50">
            <Search size={13} className="text-gray-400 shrink-0" />
            <input
              autoFocus
              type="text"
              placeholder="Search landmarks…"
              value={filter}
              onChange={e => { setFilter(e.target.value); setShowAdd(false); setAddError(''); }}
              className="flex-1 text-sm outline-none bg-transparent text-gray-800 placeholder-gray-400"
            />
            <button
              type="button"
              onClick={() => { setOpen(false); setFilter(''); setShowAdd(false); }}
              className="p-0.5 text-gray-400 hover:text-gray-700 rounded"
            >
              <X size={13} />
            </button>
          </div>

          {/* Landmark list */}
          <div className="max-h-52 overflow-y-auto divide-y divide-gray-50">
            {isLoading && (
              <div className="flex items-center gap-2 px-4 py-3 text-xs text-gray-400">
                <Loader2 size={13} className="animate-spin" /> Loading landmarks…
              </div>
            )}

            {!isLoading && filtered.length === 0 && (
              <div className="px-4 py-3 text-xs text-gray-400 text-center">
                {q ? `No landmark found for "${filter}"` : 'No landmarks yet — add one below'}
              </div>
            )}

            {filtered.map(lm => {
              const isSelected = lm.name === value;
              const preview    = buildPreviewCode(lm);
              return (
                <button
                  key={lm.id}
                  type="button"
                  onClick={() => selectLandmark(lm)}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left text-sm transition-colors
                    ${isSelected
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-gray-800 hover:bg-blue-50'}`}
                >
                  <MapPin size={13} className={isSelected ? 'text-blue-500' : 'text-gray-400'} />
                  <span className="flex-1 font-medium truncate">{lm.name}</span>
                  {/* Preview of next outlet code */}
                  <span className="text-xs font-mono text-gray-400 shrink-0">{preview}</span>
                  {isSelected && <Check size={13} className="text-blue-600 shrink-0" />}
                </button>
              );
            })}
          </div>

          {/* Add new landmark section */}
          <div className="border-t border-gray-100">
            {!showAdd ? (
              // Show Add button only when there's no exact name match
              !exactMatch && (
                <button
                  type="button"
                  onClick={() => { setShowAdd(true); setNewName(filter); setAddError(''); }}
                  className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-blue-600 hover:bg-blue-50 font-medium transition-colors"
                >
                  <Plus size={14} />
                  {filter.trim()
                    ? `Add "${filter.trim()}" as new landmark`
                    : 'Add new landmark…'}
                </button>
              )
            ) : (
              <div className="p-3 space-y-2 bg-blue-50">
                <p className="text-xs font-semibold text-blue-800">New landmark name</p>
                <input
                  autoFocus
                  type="text"
                  placeholder="e.g. Kality Market"
                  value={newName}
                  onChange={e => { setNewName(e.target.value); setAddError(''); }}
                  onKeyDown={e => e.key === 'Enter' && handleAdd()}
                  className="w-full px-2 py-1.5 text-sm border border-blue-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-400"
                />
                {/* Duplicate warning */}
                {newName.trim() && landmarks.some(
                  lm => lm.name.toLowerCase() === newName.trim().toLowerCase()
                ) && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                    This name already exists — select it from the list above.
                  </p>
                )}
                <p className="text-xs text-gray-500">
                  A unique code will be auto-generated (e.g. "KA" for Kality).
                </p>
                {addError && (
                  <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1">
                    {addError}
                  </p>
                )}
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={
                      createMutation.isPending ||
                      !newName.trim() ||
                      landmarks.some(lm => lm.name.toLowerCase() === newName.trim().toLowerCase())
                    }
                    onClick={handleAdd}
                    className="flex-1 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg disabled:opacity-40 transition-colors"
                  >
                    {createMutation.isPending ? 'Saving…' : 'Save & Select'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowAdd(false); setAddError(''); }}
                    className="px-3 py-1.5 bg-white border border-gray-300 text-gray-600 text-xs rounded-lg hover:bg-gray-50 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Outlet code preview (shown when a landmark is selected) ── */}
      {value && selectedLandmark && !open && (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-blue-50 border border-blue-200 rounded-lg text-xs">
          <span className="text-blue-600 font-medium">Next outlet code:</span>
          <span className="font-mono font-bold text-blue-800 tracking-wide">
            {buildPreviewCode(selectedLandmark)}
          </span>
          <span className="text-blue-500 ml-auto">(auto-assigned on save)</span>
        </div>
      )}
    </div>
  );
}
