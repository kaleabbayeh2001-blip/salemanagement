import { useState, useRef, useCallback } from 'react';
import * as XLSX from 'xlsx';
import {
  Upload, X, AlertTriangle, CheckCircle, ChevronDown,
  ChevronUp, FileSpreadsheet, Loader2, Info,
} from 'lucide-react';
import api from '../../api/client';

// ── Types ─────────────────────────────────────────────────────────────────────
interface Route { id: string; name: string; }

interface ParsedRow {
  rowNum: number;
  name: string;
  ownerName: string;
  phone: string;
  outletType: string;
  gpsLat: number | null;
  gpsLng: number | null;
  landmark: string;
  routeId?: string;
  parseError?: string;
}

interface LandmarkGroup {
  landmark: string;
  routeId: string;
  rows: ParsedRow[];
}

interface ImportResult {
  row: number;
  status: 'created' | 'skipped' | 'failed';
  outletCode?: string;
  name: string;
  reason?: string;
}

interface ImportSummary {
  created: number;
  skipped: number;
  failed: number;
  results: ImportResult[];
}

// ── GPS parsing from Google Maps URLs ────────────────────────────────────────
function parseGoogleMapsUrl(url: string): { lat: number; lng: number } | null {
  if (!url) return null;
  const str = url.trim();

  // Format 1: ?q=lat,lng  or  ?q=lat%2Clng
  const qMatch = str.match(/[?&]q=(-?\d+\.?\d*)[,%2C]+(-?\d+\.?\d*)/i);
  if (qMatch) return { lat: parseFloat(qMatch[1]), lng: parseFloat(qMatch[2]) };

  // Format 2: /@lat,lng,zoom  (standard Maps share link)
  const atMatch = str.match('\/@(-?\\d+\\.?\\d*),(-?\\d+\\.?\\d*)');
  if (atMatch) return { lat: parseFloat(atMatch[1]), lng: parseFloat(atMatch[2]) };

  // Format 3: /place/name/@lat,lng  or  !3dlat!4dlng
  const dMatch = str.match(/!3d(-?\d+\.?\d*)!4d(-?\d+\.?\d*)/);
  if (dMatch) return { lat: parseFloat(dMatch[1]), lng: parseFloat(dMatch[2]) };

  // Format 4: ll=lat,lng
  const llMatch = str.match(/ll=(-?\d+\.?\d*),(-?\d+\.?\d*)/);
  if (llMatch) return { lat: parseFloat(llMatch[1]), lng: parseFloat(llMatch[2]) };

  return null;
}

// ── Normalize outlet type ────────────────────────────────────────────────────
const VALID_TYPES = ['SUPERMARKET', 'MINIMARKET', 'WHOLESALE', 'RETAIL'];
function normalizeOutletType(raw: string): string {
  const upper = (raw || '').toUpperCase().trim();
  return VALID_TYPES.includes(upper) ? upper : 'RETAIL';
}

// ── Props ─────────────────────────────────────────────────────────────────────
interface Props {
  routes: Route[];
  onClose: () => void;
  onImported: () => void;
}

// ─────────────────────────────────────────────────────────────────────────────
export default function ImportOutletsModal({ routes, onClose, onImported }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);

  // Steps: 'upload' → 'assign' → 'preview' → 'result'
  const [step, setStep] = useState<'upload' | 'assign' | 'preview' | 'result'>('upload');

  const [rows, setRows]             = useState<ParsedRow[]>([]);
  const [groups, setGroups]         = useState<LandmarkGroup[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [importing, setImporting]   = useState(false);
  const [summary, setSummary]       = useState<ImportSummary | null>(null);
  const [expandedResult, setExpandedResult] = useState<'failed' | 'skipped' | 'created' | null>(null);

  // ── Parse Excel file ───────────────────────────────────────────────────────
  const handleFile = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const data = new Uint8Array(evt.target!.result as ArrayBuffer);
      const wb   = XLSX.read(data, { type: 'array' });
      const ws   = wb.Sheets[wb.SheetNames[0]];
      const raw  = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });

      const parsed: ParsedRow[] = [];
      const errors: string[] = [];

      raw.forEach((r, idx) => {
        const rowNum = idx + 2; // Excel row (header = 1)

        // Flexible column name matching (case-insensitive, trim)
        const get = (keys: string[]) => {
          for (const k of keys) {
            const found = Object.keys(r).find(rk => rk.trim().toLowerCase() === k.toLowerCase());
            if (found !== undefined) return String(r[found] ?? '').trim();
          }
          return '';
        };

        const name      = get(['shope name', 'shop name', 'name']);
        const ownerName = get(['owner_name', 'owner name', 'ownername']);
        const phone     = get(['phone number', 'phone', 'phonenumber']);
        const outletType = get(['outlet type', 'outlettype', 'type']);
        const geoLink   = get(['geo link', 'geolink', 'geo_link', 'google maps', 'location']);
        const landmark  = get(['landmark', 'land mark']);

        // Skip completely empty rows
        if (!name && !phone && !ownerName) return;

        const gps = parseGoogleMapsUrl(geoLink);
        let parseError: string | undefined;

        if (!name)      parseError = 'Missing shop name';
        else if (!ownerName) parseError = 'Missing owner name';
        else if (!phone)     parseError = 'Missing phone number';
        else if (!landmark)  parseError = 'Missing landmark';
        else if (!geoLink)   parseError = 'Missing geo link';
        else if (!gps)       parseError = `Could not parse GPS from: "${geoLink.slice(0, 60)}"`;

        if (parseError) errors.push(`Row ${rowNum} (${name || '?'}): ${parseError}`);

        parsed.push({
          rowNum, name, ownerName, phone,
          outletType: normalizeOutletType(outletType),
          gpsLat: gps?.lat ?? null,
          gpsLng: gps?.lng ?? null,
          landmark,
          parseError,
        });
      });

      setRows(parsed);
      setParseErrors(errors);

      // Build landmark groups
      const lmMap = new Map<string, ParsedRow[]>();
      for (const row of parsed) {
        if (!row.landmark) continue;
        const key = row.landmark.toLowerCase().trim();
        if (!lmMap.has(key)) lmMap.set(key, []);
        lmMap.get(key)!.push(row);
      }

      const grps: LandmarkGroup[] = Array.from(lmMap.entries()).map(([, rows]) => ({
        landmark: rows[0].landmark,
        routeId: '',
        rows,
      }));

      setGroups(grps);
      setStep('assign');
    };
    reader.readAsArrayBuffer(file);
  }, []);

  // ── Assign route to a landmark group ──────────────────────────────────────
  const setGroupRoute = (landmark: string, routeId: string) => {
    setGroups(prev => prev.map(g =>
      g.landmark.toLowerCase() === landmark.toLowerCase() ? { ...g, routeId } : g
    ));
  };

  const allRoutesAssigned = groups.every(g => g.routeId);

  // ── Build final payload and go to preview ─────────────────────────────────
  const handlePreview = () => {
    // Attach routeId to each row based on its landmark group
    const lmToRoute = new Map(groups.map(g => [g.landmark.toLowerCase(), g.routeId]));
    const updated = rows.map(r => ({
      ...r,
      routeId: lmToRoute.get(r.landmark.toLowerCase().trim()) || '',
    }));
    setRows(updated);
    setStep('preview');
  };

  // ── Run import ─────────────────────────────────────────────────────────────
  const handleImport = async () => {
    setImporting(true);
    try {
      const lmToRoute = new Map(groups.map(g => [g.landmark.toLowerCase(), g.routeId]));
      const payload = rows
        .filter(r => !r.parseError)
        .map(r => ({
          name:       r.name,
          ownerName:  r.ownerName,
          phone:      r.phone,
          outletType: r.outletType,
          gpsLat:     r.gpsLat,
          gpsLng:     r.gpsLng,
          landmark:   r.landmark,
          routeId:    lmToRoute.get(r.landmark.toLowerCase().trim()) || '',
        }));

      const res = await api.post('/outlets/import', { outlets: payload });
      setSummary(res.data);
      setStep('result');
      onImported();
    } catch (err: any) {
      alert(err.response?.data?.error || 'Import failed. Please try again.');
    } finally {
      setImporting(false);
    }
  };

  const validRows   = rows.filter(r => !r.parseError);
  const invalidRows = rows.filter(r => r.parseError);

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={20} className="text-blue-600" />
            <h2 className="font-semibold text-gray-900">Import Outlets from Excel</h2>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors">
            <X size={18} />
          </button>
        </div>

        {/* Step indicators */}
        <div className="flex items-center gap-1 px-6 pt-4 pb-2 shrink-0">
          {(['upload', 'assign', 'preview', 'result'] as const).map((s, i) => (
            <div key={s} className="flex items-center gap-1">
              <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                step === s ? 'bg-blue-600 text-white' :
                ['assign', 'preview', 'result'].indexOf(s) <= ['assign', 'preview', 'result'].indexOf(step)
                  ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-400'
              }`}>{i + 1}</div>
              <span className={`text-xs capitalize ${step === s ? 'text-blue-600 font-medium' : 'text-gray-400'}`}>
                {s}
              </span>
              {i < 3 && <div className="w-4 h-px bg-gray-200 mx-1" />}
            </div>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">

          {/* ── STEP 1: Upload ── */}
          {step === 'upload' && (
            <div>
              <div
                className="border-2 border-dashed border-blue-300 rounded-xl p-10 text-center cursor-pointer hover:bg-blue-50 transition-colors"
                onClick={() => fileRef.current?.click()}
              >
                <Upload size={36} className="mx-auto text-blue-400 mb-3" />
                <p className="font-medium text-gray-700">Click to select your Excel file</p>
                <p className="text-xs text-gray-400 mt-1">.xlsx or .xls files supported</p>
              </div>
              <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleFile} />

              {/* Expected format hint */}
              <div className="mt-4 p-3 bg-gray-50 rounded-lg border border-gray-200">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 mb-2">
                  <Info size={12} /> Expected columns (exact names):
                </div>
                <div className="grid grid-cols-3 gap-1 text-xs text-gray-500">
                  {['shope Name', 'geo link', 'Outlet Type', 'Owner_name', 'landmark', 'phone number'].map(c => (
                    <span key={c} className="bg-white border border-gray-200 rounded px-2 py-0.5 font-mono">{c}</span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── STEP 2: Assign routes per landmark ── */}
          {step === 'assign' && (
            <div className="space-y-4">
              <div className="flex items-start gap-2 p-3 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700">
                <Info size={14} className="shrink-0 mt-0.5" />
                <span>
                  Found <strong>{rows.length}</strong> outlets across <strong>{groups.length}</strong> landmarks.
                  Assign a route to each landmark below.
                </span>
              </div>

              {parseErrors.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 mb-1">
                    <AlertTriangle size={12} /> {parseErrors.length} rows have issues (will be skipped):
                  </div>
                  <ul className="text-xs text-amber-700 space-y-0.5 max-h-24 overflow-y-auto">
                    {parseErrors.map((e, i) => <li key={i}>• {e}</li>)}
                  </ul>
                </div>
              )}

              {groups.map(g => (
                <div key={g.landmark} className="bg-white border border-gray-200 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <p className="font-semibold text-gray-800">{g.landmark}</p>
                      <p className="text-xs text-gray-400">{g.rows.length} outlets</p>
                    </div>
                    {g.routeId && (
                      <span className="text-xs text-green-600 bg-green-50 border border-green-200 px-2 py-0.5 rounded-full font-medium">✓ Assigned</span>
                    )}
                  </div>
                  <select
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500"
                    value={g.routeId}
                    onChange={e => setGroupRoute(g.landmark, e.target.value)}
                  >
                    <option value="">— Select route —</option>
                    {routes.map(r => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {/* ── STEP 3: Preview ── */}
          {step === 'preview' && (
            <div className="space-y-3">
              <div className="flex items-center gap-4 text-sm">
                <span className="text-green-600 font-semibold">✓ {validRows.length} ready to import</span>
                {invalidRows.length > 0 && (
                  <span className="text-amber-600 font-semibold">⚠ {invalidRows.length} will be skipped (parse errors)</span>
                )}
              </div>

              <div className="border border-gray-200 rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-gray-50">
                    <tr>
                      {['#', 'Shop Name', 'Owner', 'Phone', 'Type', 'Landmark', 'GPS', 'Route'].map(h => (
                        <th key={h} className="px-3 py-2 text-left font-semibold text-gray-600">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {rows.slice(0, 50).map(r => {
                      const route = routes.find(rt => rt.id === r.routeId);
                      return (
                        <tr key={r.rowNum} className={r.parseError ? 'bg-red-50 opacity-60' : 'hover:bg-gray-50'}>
                          <td className="px-3 py-2 text-gray-400">{r.rowNum}</td>
                          <td className="px-3 py-2 font-medium text-gray-800 max-w-[120px] truncate">{r.name}</td>
                          <td className="px-3 py-2 text-gray-600 max-w-[100px] truncate">{r.ownerName}</td>
                          <td className="px-3 py-2 text-gray-600">{r.phone}</td>
                          <td className="px-3 py-2 text-gray-600">{r.outletType}</td>
                          <td className="px-3 py-2 text-gray-600 max-w-[80px] truncate">{r.landmark}</td>
                          <td className="px-3 py-2">
                            {r.gpsLat
                              ? <span className="text-green-600">±✓</span>
                              : <span className="text-red-400">✗</span>}
                          </td>
                          <td className="px-3 py-2 text-gray-600 max-w-[80px] truncate">
                            {route?.name || <span className="text-red-400">—</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {rows.length > 50 && (
                  <div className="px-3 py-2 text-xs text-gray-400 bg-gray-50 border-t border-gray-200">
                    Showing first 50 of {rows.length} rows
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── STEP 4: Result ── */}
          {step === 'result' && summary && (
            <div className="space-y-4">
              {/* Summary badges */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-center">
                  <div className="text-2xl font-bold text-green-700">{summary.created}</div>
                  <div className="text-xs text-green-600 mt-0.5">Created</div>
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-center">
                  <div className="text-2xl font-bold text-amber-700">{summary.skipped}</div>
                  <div className="text-xs text-amber-600 mt-0.5">Skipped (duplicate)</div>
                </div>
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-center">
                  <div className="text-2xl font-bold text-red-700">{summary.failed}</div>
                  <div className="text-xs text-red-600 mt-0.5">Failed</div>
                </div>
              </div>

              {/* Expandable detail sections */}
              {(['failed', 'skipped', 'created'] as const).map(type => {
                const items = summary.results.filter(r => r.status === type);
                if (items.length === 0) return null;
                const colors = {
                  failed:  { bg: 'bg-red-50',   border: 'border-red-200',   text: 'text-red-700'   },
                  skipped: { bg: 'bg-amber-50',  border: 'border-amber-200', text: 'text-amber-700' },
                  created: { bg: 'bg-green-50',  border: 'border-green-200', text: 'text-green-700' },
                }[type];
                return (
                  <div key={type} className={`border ${colors.border} rounded-xl overflow-hidden`}>
                    <button
                      className={`w-full flex items-center justify-between px-4 py-3 ${colors.bg} ${colors.text} text-sm font-medium`}
                      onClick={() => setExpandedResult(expandedResult === type ? null : type)}
                    >
                      <span className="capitalize">{type} ({items.length})</span>
                      {expandedResult === type ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    {expandedResult === type && (
                      <div className="divide-y divide-gray-100 max-h-48 overflow-y-auto">
                        {items.map(item => (
                          <div key={item.row} className="px-4 py-2 text-xs flex items-start justify-between gap-2">
                            <span className="font-medium text-gray-800">
                              Row {item.row} — {item.name}
                              {item.outletCode && <span className="text-gray-400 ml-1">({item.outletCode})</span>}
                            </span>
                            {item.reason && <span className="text-gray-500 text-right shrink-0 max-w-[50%]">{item.reason}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="px-6 py-4 border-t border-gray-200 flex justify-between items-center shrink-0">
          {step === 'upload' && (
            <button onClick={onClose} className="btn btn-secondary btn-sm">Cancel</button>
          )}
          {step === 'assign' && (
            <>
              <button onClick={() => setStep('upload')} className="btn btn-secondary btn-sm">← Back</button>
              <button
                onClick={handlePreview}
                disabled={!allRoutesAssigned || validRows.length === 0}
                className="btn btn-primary btn-sm disabled:opacity-40"
              >
                Preview ({validRows.length} rows) →
              </button>
            </>
          )}
          {step === 'preview' && (
            <>
              <button onClick={() => setStep('assign')} className="btn btn-secondary btn-sm">← Back</button>
              <button
                onClick={handleImport}
                disabled={importing || validRows.length === 0}
                className="btn btn-primary btn-sm flex items-center gap-2 disabled:opacity-40"
              >
                {importing
                  ? <><Loader2 size={14} className="animate-spin" /> Importing…</>
                  : <>Import {validRows.length} Outlets</>}
              </button>
            </>
          )}
          {step === 'result' && (
            <>
              <div className="flex items-center gap-1.5 text-sm text-green-600">
                <CheckCircle size={16} /> Import complete
              </div>
              <button onClick={onClose} className="btn btn-primary btn-sm">Done</button>
            </>
          )}
        </div>

      </div>
    </div>
  );
}
