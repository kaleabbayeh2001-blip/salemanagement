import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Clock, MapPin, DollarSign, Package } from 'lucide-react';
import api from '../../api/client';
import { useAuthStore } from '../../store/authStore';

// ── Types ─────────────────────────────────────────────────────────────────────

interface SkuSold {
  productName: string;
  sku: string;
  qtyBoxes: number;
}

interface VisitGap {
  outletId: string;
  outletName: string;
  outletCode: string;
  isProductive?: boolean;
  arrivedAt: string;
  gapFromPreviousMs: number | null;
  skus?: SkuSold[];
}

interface AttendanceRecord {
  userId: string;
  name: string;
  employeeCode: string;
  role: string;
  attendanceIn: string | null;
  attendanceOut: string | null;
  totalVisits: number;
  dailyCash?: number;
  visitGaps: VisitGap[];
}

type RoleFilter = 'ALL' | 'SALES_PERSON' | 'ORDER_BOOKER';

// ── Time range picker (24-hour) ───────────────────────────────────────────────

function TimePicker({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [h, m] = value ? value.split(':') : ['', ''];

  const setHour = (hour: string) => onChange(hour ? `${hour}:${m || '00'}` : '');
  const setMin  = (min: string)  => onChange(h    ? `${h}:${min}`          : '');

  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs text-gray-500 flex items-center gap-1">
        <Clock size={10} />
        {label}
      </label>
      <div className="flex gap-1 items-center">
        <select
          value={h}
          onChange={(e) => setHour(e.target.value)}
          className="input input-sm text-sm w-16"
        >
          <option value="">HH</option>
          {Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')).map((hh) => (
            <option key={hh} value={hh}>{hh}</option>
          ))}
        </select>
        <span className="text-gray-400 text-sm">:</span>
        <select
          value={m}
          onChange={(e) => setMin(e.target.value)}
          className="input input-sm text-sm w-16"
        >
          <option value="">MM</option>
          {['00', '15', '30', '45'].map((mm) => (
            <option key={mm} value={mm}>{mm}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

function toLocalIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatTime(isoString: string | null): string {
  if (!isoString) return '—';
  const d = new Date(isoString);
  const eatMs = d.getTime() + 3 * 60 * 60 * 1000;
  const eat = new Date(eatMs);
  return `${String(eat.getUTCHours()).padStart(2, '0')}:${String(eat.getUTCMinutes()).padStart(2, '0')}`;
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

function formatGap(ms: number | null): string {
  if (ms === null) return '—';
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `+${minutes}m`;
  return `+${hours}h ${minutes}m`;
}

function timeOnField(record: AttendanceRecord): string {
  if (!record.attendanceIn || !record.attendanceOut) return '—';
  const ms = new Date(record.attendanceOut).getTime() - new Date(record.attendanceIn).getTime();
  if (ms <= 0) return '—';
  return formatDuration(ms);
}

// Convert "HH:MM" string to total minutes
function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

// Get EAT minutes-since-midnight for an ISO string
function eatMinutes(isoString: string): number {
  const d = new Date(isoString);
  const eatMs = d.getTime() + 3 * 60 * 60 * 1000;
  const eat = new Date(eatMs);
  return eat.getUTCHours() * 60 + eat.getUTCMinutes();
}

function recordMatchesRange(record: AttendanceRecord, fromTime: string, toTime: string): boolean {
  if (!fromTime && !toTime) return true;
  const from = fromTime ? timeToMinutes(fromTime) : 0;
  const to = toTime ? timeToMinutes(toTime) : 24 * 60;
  return record.visitGaps.some((g) => {
    const mins = eatMinutes(g.arrivedAt);
    return mins >= from && mins <= to;
  });
}

function visitMatchesRange(arrivedAt: string, fromTime: string, toTime: string): boolean {
  if (!fromTime && !toTime) return true;
  const from = fromTime ? timeToMinutes(fromTime) : 0;
  const to = toTime ? timeToMinutes(toTime) : 24 * 60;
  const mins = eatMinutes(arrivedAt);
  return mins >= from && mins <= to;
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function VisitTimeline({
  gaps,
  showProductive,
  dailyCash,
  fromTime,
  toTime,
}: {
  gaps: VisitGap[];
  showProductive: boolean;
  dailyCash?: number;
  fromTime: string;
  toTime: string;
}) {
  const isFiltered = fromTime || toTime;

  const sorted = [...gaps]
    .sort((a, b) => new Date(a.arrivedAt).getTime() - new Date(b.arrivedAt).getTime())
    .filter((g) => visitMatchesRange(g.arrivedAt, fromTime, toTime));

  if (sorted.length === 0) {
    return <p className="text-sm text-gray-400 py-2">No visits in this time range.</p>;
  }

  return (
    <div>
      {/* Daily cash — hidden when a time range is active */}
      {showProductive && dailyCash !== undefined && !isFiltered && (
        <div className="flex items-center gap-2 mb-3 pb-2 border-b border-gray-100">
          <DollarSign size={13} className="text-emerald-500" />
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Cash Collected</span>
          <span className="text-sm font-bold text-emerald-600">{dailyCash.toLocaleString()} ETB</span>
        </div>
      )}

      <ol className="relative border-l border-gray-200 ml-3 space-y-4 py-2">
        {sorted.map((gap, i) => (
          <li key={gap.outletId + gap.arrivedAt} className="ml-4">
            <span className="absolute -left-1.5 mt-1 w-3 h-3 rounded-full border-2 border-white bg-primary-600 ring-2 ring-primary-100" />

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-gray-900">{gap.outletName}</span>
              <span className="text-xs text-gray-400">{gap.outletCode}</span>

              <span className="flex items-center gap-1 text-xs text-gray-500">
                <Clock size={11} />
                {formatTime(gap.arrivedAt)}
              </span>

              {i > 0 && (
                <span className="text-xs text-primary-600 font-medium">
                  {formatGap(gap.gapFromPreviousMs)}
                </span>
              )}

              {showProductive && gap.isProductive !== undefined && (
                <span
                  className={`badge text-xs ${
                    gap.isProductive
                      ? 'bg-green-100 text-green-700'
                      : 'bg-gray-100 text-gray-500'
                  }`}
                >
                  {gap.isProductive ? 'Productive' : 'Non-productive'}
                </span>
              )}

              {gap.isProductive && gap.skus && gap.skus.length > 0 && (
                <>
                  <span className="text-gray-300 text-xs select-none">|</span>
                  <Package size={10} className="text-blue-400" />
                  {gap.skus.map((s) => (
                    <span
                      key={s.sku}
                      className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 text-xs px-2 py-0.5 rounded-full"
                    >
                      <span className="font-medium">{s.sku}</span>
                      <span className="text-blue-300">·</span>
                      <span>{s.qtyBoxes}box</span>
                    </span>
                  ))}
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ExpandableRow({
  record,
  isExpanded,
  onToggle,
  fromTime,
  toTime,
}: {
  record: AttendanceRecord;
  isExpanded: boolean;
  onToggle: () => void;
  fromTime: string;
  toTime: string;
}) {
  const isSalesPerson = record.role === 'SALES_PERSON';

  return (
    <>
      <tr
        className="hover:bg-gray-50 cursor-pointer transition-colors"
        onClick={onToggle}
      >
        <td className="px-3 py-3 text-sm font-medium text-gray-900 whitespace-nowrap">
          <div className="flex items-center gap-1">
            {isExpanded ? (
              <ChevronDown size={14} className="text-gray-400 shrink-0" />
            ) : (
              <ChevronRight size={14} className="text-gray-400 shrink-0" />
            )}
            {record.name}
          </div>
        </td>
        <td className="px-3 py-3 text-sm text-gray-600 whitespace-nowrap">{record.employeeCode}</td>
        <td className="px-3 py-3 whitespace-nowrap">
          <span
            className={`badge text-xs ${
              record.role === 'SALES_PERSON'
                ? 'bg-blue-100 text-blue-700'
                : 'bg-green-100 text-green-700'
            }`}
          >
            {record.role === 'SALES_PERSON' ? 'Sales Person' : 'Order Booker'}
          </span>
        </td>
        <td className="px-3 py-3 text-sm text-gray-700 whitespace-nowrap">
          {formatTime(record.attendanceIn)}
        </td>
        <td className="px-3 py-3 text-sm text-gray-700 whitespace-nowrap">
          {formatTime(record.attendanceOut)}
        </td>
        <td className="px-3 py-3 text-sm text-gray-700 whitespace-nowrap">
          {timeOnField(record)}
        </td>
        <td className="px-3 py-3 text-sm text-gray-700 whitespace-nowrap">
          {record.totalVisits}
        </td>
      </tr>

      {isExpanded && (
        <tr>
          <td colSpan={7} className="px-6 pb-4 bg-gray-50 border-b border-gray-100">
            <div className="pt-3">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                <MapPin size={11} />
                Visit Timeline
              </p>
              <VisitTimeline
                gaps={record.visitGaps}
                showProductive={isSalesPerson}
                dailyCash={isSalesPerson ? record.dailyCash : undefined}
                fromTime={fromTime}
                toTime={toTime}
              />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

// ── Main view for GM / SYSTEM_ADMIN ───────────────────────────────────────────

function ManagerView({
  date,
  setDate,
  todayIso,
}: {
  date: string;
  setDate: (d: string) => void;
  todayIso: string;
}) {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [fromTime, setFromTime] = useState('');
  const [toTime, setToTime] = useState('');

  const isToday = date === todayIso;
  const isFiltered = fromTime || toTime;

  const { data, isLoading, error } = useQuery<AttendanceRecord[]>({
    queryKey: ['attendance', date, roleFilter],
    queryFn: async () =>
      (
        await api.get('/attendance', {
          params: { date, role: roleFilter },
        })
      ).data,
    refetchInterval: isToday ? 60_000 : false,
  });

  const toggleRow = (userId: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const filteredData = data
    ? data.filter((r) => recordMatchesRange(r, fromTime, toTime))
    : [];

  return (
    <div className="p-3 sm:p-6 space-y-4 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-gray-900">Attendance</h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
            Field attendance and visit timeline
          </p>
        </div>
        {isToday && (
          <span className="flex items-center gap-1.5 text-xs font-semibold text-green-700 bg-green-50 border border-green-200 px-2.5 py-1 rounded-full">
            <span className="inline-block w-2 h-2 rounded-full bg-green-500 animate-pulse" />
            Live
          </span>
        )}
      </div>

      {/* Filters */}
      <div className="card p-3 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-xs text-gray-500">Date</label>
          <input
            type="date"
            value={date}
            max={todayIso}
            onChange={(e) => setDate(e.target.value)}
            className="input input-sm text-sm"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-xs text-gray-500">Role</label>
          <div className="flex gap-1">
            {(['ALL', 'SALES_PERSON', 'ORDER_BOOKER'] as RoleFilter[]).map((r) => (
              <button
                key={r}
                onClick={() => setRoleFilter(r)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  roleFilter === r
                    ? 'bg-primary-600 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {r === 'ALL' ? 'All' : r === 'SALES_PERSON' ? 'Sales Person' : 'Order Booker'}
              </button>
            ))}
          </div>
        </div>

        <TimePicker label="Registered From" value={fromTime} onChange={setFromTime} />
        <TimePicker label="Registered To"   value={toTime}   onChange={setToTime}   />

        {isFiltered && (
          <button
            onClick={() => { setFromTime(''); setToTime(''); }}
            className="px-3 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors self-end"
          >
            Clear
          </button>
        )}
      </div>

      {/* Content */}
      {isLoading && (
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      )}

      {error && (
        <div className="p-6 text-red-600">Failed to load attendance data.</div>
      )}

      {!isLoading && !error && filteredData.length === 0 && (
        <div className="p-6 text-gray-500">No attendance records for this date.</div>
      )}

      {!isLoading && !error && filteredData.length > 0 && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  {['Name', 'Emp. Code', 'Role', 'Att. IN', 'Att. OUT', 'Time on Field', 'Visits'].map(
                    (col) => (
                      <th
                        key={col}
                        className="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap"
                      >
                        {col}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-100">
                {filteredData.map((record) => (
                  <ExpandableRow
                    key={record.userId}
                    record={record}
                    isExpanded={expandedRows.has(record.userId)}
                    onToggle={() => toggleRow(record.userId)}
                    fromTime={fromTime}
                    toTime={toTime}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main view for SALES_PERSON / ORDER_BOOKER ──────────────────────────────────

function FieldWorkerView({
  date,
  setDate,
  todayIso,
  userId,
}: {
  date: string;
  setDate: (d: string) => void;
  todayIso: string;
  userId: string;
}) {
  const isToday = date === todayIso;

  const { data, isLoading, error } = useQuery<AttendanceRecord[]>({
    queryKey: ['attendance-own', date, userId],
    queryFn: async () =>
      (
        await api.get('/attendance', {
          params: { date, userId },
        })
      ).data,
    refetchInterval: isToday ? 60_000 : false,
  });

  const record = data?.[0] ?? null;
  const isSalesPerson = record?.role === 'SALES_PERSON';

  return (
    <div className="p-3 sm:p-6 space-y-4 max-w-2xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-gray-900">My Attendance</h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5">Your daily field attendance</p>
        </div>
        {isToday && (
          <span className="flex items-center gap-1.5 text-xs font-semibold text-green-700 bg-green-50 border border-green-200 px-2.5 py-1 rounded-full">
            <span className="inline-block w-2 h-2 rounded-full bg-green-500 animate-pulse" />
            Live
          </span>
        )}
      </div>

      <div className="card p-3 flex items-end gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-xs text-gray-500">Date</label>
          <input
            type="date"
            value={date}
            max={todayIso}
            onChange={(e) => setDate(e.target.value)}
            className="input input-sm text-sm"
          />
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center h-48">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      )}
      {error && <div className="p-6 text-red-600">Failed to load attendance data.</div>}
      {!isLoading && !error && !record && (
        <div className="p-6 text-gray-500">No attendance records for this date.</div>
      )}

      {!isLoading && !error && record && (
        <>
          <div className="card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-base font-semibold text-gray-900">{record.name}</p>
                <p className="text-xs text-gray-500">{record.employeeCode}</p>
              </div>
              <span
                className={`badge text-xs ${
                  record.role === 'SALES_PERSON'
                    ? 'bg-blue-100 text-blue-700'
                    : 'bg-green-100 text-green-700'
                }`}
              >
                {record.role === 'SALES_PERSON' ? 'Sales Person' : 'Order Booker'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-gray-100">
              <div>
                <p className="text-xs text-gray-400">Attendance IN</p>
                <p className="text-sm font-semibold text-gray-800">{formatTime(record.attendanceIn)}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400">Attendance OUT</p>
                <p className="text-sm font-semibold text-gray-800">{formatTime(record.attendanceOut)}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400">Time on Field</p>
                <p className="text-sm font-semibold text-gray-800">{timeOnField(record)}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400">Total Visits</p>
                <p className="text-sm font-semibold text-gray-800">{record.totalVisits}</p>
              </div>
              {isSalesPerson && record.dailyCash !== undefined && (
                <div>
                  <p className="text-xs text-gray-400 flex items-center gap-1">
                    <DollarSign size={10} className="text-emerald-500" />
                    Cash Collected
                  </p>
                  <p className="text-sm font-semibold text-emerald-600">{record.dailyCash.toLocaleString()} ETB</p>
                </div>
              )}
            </div>
          </div>

          <div className="card p-4">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1">
              <MapPin size={11} />
              Visit Timeline
            </p>
            <VisitTimeline
              gaps={record.visitGaps}
              showProductive={isSalesPerson}
              fromTime=""
              toTime=""
            />
          </div>
        </>
      )}
    </div>
  );
}

// ── Root page component ────────────────────────────────────────────────────────

export default function AttendancePage() {
  const user = useAuthStore((s) => s.user);
  const todayIso = toLocalIso(new Date());
  const [date, setDate] = useState(todayIso);

  if (!user) return null;

  const isManager = user.role === 'GENERAL_MANAGER' || user.role === 'SYSTEM_ADMIN';

  if (isManager) {
    return <ManagerView date={date} setDate={setDate} todayIso={todayIso} />;
  }

  return (
    <FieldWorkerView date={date} setDate={setDate} todayIso={todayIso} userId={user.id} />
  );
}
