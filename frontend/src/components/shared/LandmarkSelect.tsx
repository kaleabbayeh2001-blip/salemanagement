/**
 * LandmarkSelect
 * Combobox-style landmark field: type to search, pick from dropdown,
 * or create a brand-new landmark inline if none match.
 *
 * Props:
 *   value        – current landmark name string held in the parent form state
 *   onChange     – called with the landmark name when the user selects or creates one
 *   disabled     – disable the field during parent form submission
 *   size         – 'sm' (OB/SP inline forms) | 'md' (Admin full form)  default 'sm'
 */

import { useState, useRef, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Plus, Loader2, MapPin, X, Check } from 'lucide-react';
import api from '../../api/client';
import { Landmark } from '../../types';

interface Props {
  value: string;
  onChange: (name: string) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
}



export default function LandmarkSelect({
  value,
  onChange,
  disabled = false,
  size = 'sm',
}: Props) {
  const qc = useQueryClient();

  /* ── input / dropdown state ── */
  const [inputValue, setInputValue] = useState(value);
  const [open, setOpen]             = useState(false);

  /* ── add-new panel state ── */
  const [showAdd, setShowAdd]   = useState(false);
  const [newName, setNewName]   = useState('');
  const [addError, setAddError] = useState('');

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef     = useRef<HTMLInputElement>(null);

  /* ── keep local input in sync if parent resets value ── */
  useEffect(() => {
    setInputValue(value);
  }, [value]);

  /* ── fetch all landmarks once (small list, cached 5 min) ── */
  const { data: landmarks = [], isLoading } = useQuery<Landmark[]>({
    queryKey: ['landmarks'],
    queryFn: async () => (await api.get('/landmarks')).data,
    staleTime: 5 * 60_000,
  });

  /* ── filtered list based on what the user typed ── */
  const query    = inputValue.trim().toLowerCase();
  const filtered = landmarks.filter(lm =>
    lm.name.toLowerCase().includes(query)
  );

  /* ── exact match: name typed by user exactly matches a landmark ── */
  const exactMatch = landmarks.find(
    lm => lm.name.toLowerCase() === query
  );

  /* ── close dropdown on outside click ── */
  const handleOutsideClick = useCallback((e: MouseEvent) => {
    if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
      if (showAdd) return; // user is filling in the add panel — don't dismiss
      // If the user typed something that exactly matches an existing landmark
      // but didn't explicitly pick it, auto-confirm it.
      if (exactMatch) {
        onChange(exactMatch.name);
        setInputValue(exactMatch.name);
      } else if (!value) {
        // Nothing selected and no exact match — revert to empty
        setInputValue('');
      } else {
        // Had a prior selection — restore it
        setInputValue(value);
      }
      setOpen(false);
      setShowAdd(false);
      setAddError('');
    }
  }, [exactMatch, value, onChange, showAdd]);

  useEffect(() => {
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [handleOutsideClick]);

  /* ── create landmark mutation ── */
  const createMutation = useMutation({
    mutationFn: async (payload: { name: string }) =>
      (await api.post('/landmarks', payload)).data as Landmark,
    onSuccess: (lm) => {
      qc.invalidateQueries({ queryKey: ['landmarks'] });
      onChange(lm.name);
      setInputValue(lm.name);
      setShowAdd(false);
      setNewName('');
      setAddError('');
      setOpen(false);
    },
    onError: (err: any) =>
      setAddError(err.response?.data?.error || 'Failed to add landmark'),
  });

  /* ── handlers ── */
  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const v = e.target.value;
    setInputValue(v);
    setOpen(true);
    setAddError('');
    // Clear the committed parent value only when the add panel is not open
    if (value && v !== value && !showAdd) onChange('');
  }

  function handleInputFocus() {
    setOpen(true);
  }

  function selectLandmark(lm: Landmark) {
    onChange(lm.name);
    setInputValue(lm.name);
    setOpen(false);
    setShowAdd(false);
  }

  function clearValue() {
    onChange('');
    setInputValue('');
    setOpen(false);
    inputRef.current?.focus();
  }

  function openAddPanel() {
    const nameSuggestion = inputValue.trim();
    setNewName(nameSuggestion);
    setAddError('');
    setShowAdd(true);
  }

  function handleSave(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!newName.trim()) return;
    createMutation.mutate({ name: newName.trim() });
  }

  function handleCancel(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setShowAdd(false);
    setAddError('');
  }

  /* ── style helpers ── */
  const baseInput =
    size === 'md'
      ? 'w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all text-sm'
      : 'w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none';

  const borderClass = open
    ? 'border-blue-500 ring-2 ring-blue-500 ring-offset-0'
    : 'border-gray-300';

  const isSelected = !!value && value === inputValue;

  return (
    <div ref={containerRef} className="relative">
      {/* ── Text input (combobox trigger) ── */}
      <div className={`flex items-center gap-1 bg-white ${baseInput} ${borderClass} ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
           style={{ padding: size === 'md' ? '0 12px' : '0 10px' }}>
        <MapPin size={13} className="text-gray-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          placeholder="Search or add landmark…"
          value={inputValue}
          onChange={handleInputChange}
          onFocus={handleInputFocus}
          className="flex-1 min-w-0 bg-transparent outline-none text-sm text-gray-900 placeholder-gray-400 py-0"
          style={{ height: size === 'md' ? '36px' : '32px' }}
          autoComplete="off"
          spellCheck={false}
        />
        <div className="flex items-center gap-0.5 shrink-0">
          {isSelected && (
            <Check size={13} className="text-green-500" />
          )}
          {(inputValue || value) && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={e => { e.preventDefault(); clearValue(); }}
              className="p-0.5 text-gray-400 hover:text-gray-600 rounded"
              aria-label="Clear landmark"
            >
              <X size={12} />
            </button>
          )}
          {isLoading
            ? <Loader2 size={13} className="animate-spin text-gray-400" />
            : <ChevronDown
                size={13}
                className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
              />
          }
        </div>
      </div>

      {/* ── Dropdown panel ── */}
      {open && !disabled && (
        <div className="absolute z-30 left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden">

          {/* Landmark list */}
          <div className="max-h-48 overflow-y-auto">
            {filtered.length === 0 && !isLoading && (
              <div className="px-4 py-3 text-xs text-gray-500 text-center">
                {query
                  ? `No landmark found for "${inputValue.trim()}"`
                  : 'No landmarks yet — type a name to add one'}
              </div>
            )}
            {filtered.map(lm => (
              <button
                key={lm.id}
                type="button"
                onMouseDown={e => { e.preventDefault(); selectLandmark(lm); }}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors
                  ${value === lm.name
                    ? 'bg-blue-50 text-blue-700 font-semibold'
                    : 'text-gray-800 hover:bg-blue-50'}`}
              >
                <MapPin size={13} className="text-gray-400 shrink-0" />
                <span className="flex-1 truncate">{lm.name}</span>
                <span className="text-xs text-gray-400 font-mono shrink-0">{lm.code}</span>
                {value === lm.name && <Check size={13} className="text-blue-600 shrink-0" />}
              </button>
            ))}
          </div>

          {/* Add-new section */}
          {!showAdd ? (
            /* Show "Add" button only when there is no exact match */
            !exactMatch && (
              <button
                type="button"
                onMouseDown={e => { e.preventDefault(); openAddPanel(); }}
                className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-blue-600 hover:bg-blue-50 border-t border-gray-100 font-medium transition-colors"
              >
                <Plus size={14} />
                {inputValue.trim()
                  ? `Add "${inputValue.trim()}" as new landmark`
                  : 'Add new landmark…'}
              </button>
            )
          ) : (
            <div className="border-t border-gray-100 p-3 space-y-2 bg-blue-50">
              <p className="text-xs font-semibold text-blue-800">New landmark</p>

              {/* Name */}
              <input
                autoFocus
                type="text"
                placeholder="Landmark name *"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                className="w-full px-2 py-1.5 text-sm border border-blue-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-400"
              />

              {/* Duplicate-name warning */}
              {newName.trim() && landmarks.some(
                lm => lm.name.toLowerCase() === newName.trim().toLowerCase()
              ) && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                  A landmark with this name already exists — select it from the list above.
                </p>
              )}

              <p className="text-xs text-gray-500">
                A unique code will be auto-generated from the name.
              </p>

              {/* API error */}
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
                    // block if name would collide (client-side guard)
                    landmarks.some(lm => lm.name.toLowerCase() === newName.trim().toLowerCase())
                  }
                  onMouseDown={handleSave}
                  className="flex-1 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg disabled:opacity-40 transition-colors"
                >
                  {createMutation.isPending ? 'Saving…' : 'Save & Select'}
                </button>
                <button
                  type="button"
                  onMouseDown={handleCancel}
                  className="px-3 py-1.5 bg-white border border-gray-300 text-gray-600 text-xs rounded-lg hover:bg-gray-50 transition-colors"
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
