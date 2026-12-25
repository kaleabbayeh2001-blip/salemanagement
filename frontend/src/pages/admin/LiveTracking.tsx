import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Radio, ChevronRight, MapPin, PanelLeftOpen, PanelLeftClose, Map } from 'lucide-react';
import api from '../../api/client';
import AgentTrackingMap from '../../components/map/AgentTrackingMap';

export default function LiveTracking() {
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  // Controls the collapsible agent-list panel (visible by default on desktop)
  const [panelOpen, setPanelOpen] = useState(true);
  // Passed to MapResizer so it fires on every toggle
  const [resizeTick, setResizeTick] = useState(0);

  const { data: agents, isLoading } = useQuery<any[]>({
    queryKey: ['agent-positions'],
    queryFn: async () => (await api.get('/tracking/agents')).data,
    refetchInterval: 30_000,
  });

  const selectedAgent = agents?.find(a => a.userId === selectedUserId);
  const salesPersons = agents?.filter(a => a.user?.role === 'SALES_PERSON') ?? [];
  const orderBookers = agents?.filter(a => a.user?.role === 'ORDER_BOOKER') ?? [];

  function togglePanel() {
    setPanelOpen(v => !v);
    setResizeTick(t => t + 1);
  }

  function AgentRow({ agent }: { agent: any }) {
    const isSelected = selectedUserId === agent.userId;
    return (
      <button
        onClick={() => setSelectedUserId(isSelected ? null : agent.userId)}
        className={`w-full text-left flex items-center gap-2 px-3 py-2.5 rounded-lg transition-colors ${
          isSelected ? 'bg-primary-100 text-primary-700' : 'hover:bg-gray-100 text-gray-700'
        }`}
      >
        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
          agent.user?.role === 'ORDER_BOOKER' ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'
        }`}>
          {(agent.user?.name || '?').split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium truncate">{agent.user?.name}</div>
          <div className="text-xs text-gray-400">
            {new Date(agent.recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
        <ChevronRight size={14} className="text-gray-300 shrink-0" />
      </button>
    );
  }

  const agentListContent = (
    <>
      {isLoading ? (
        <div className="flex justify-center py-6">
          <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary-600" />
        </div>
      ) : (agents?.length ?? 0) === 0 ? (
        <div className="flex flex-col items-center justify-center py-8 text-gray-400 px-4 text-center gap-2">
          <MapPin size={24} className="opacity-40" />
          <p className="text-sm">No agents have shared their location today.</p>
        </div>
      ) : (
        <div className="p-2 space-y-1">
          {salesPersons.length > 0 && (
            <>
              <p className="text-xs font-semibold text-blue-500 uppercase tracking-wide px-2 py-1 mt-1">
                Sales Persons ({salesPersons.length})
              </p>
              {salesPersons.map((a: any) => <AgentRow key={a.userId} agent={a} />)}
            </>
          )}
          {orderBookers.length > 0 && (
            <>
              <p className="text-xs font-semibold text-green-600 uppercase tracking-wide px-2 py-1 mt-2">
                Order Bookers ({orderBookers.length})
              </p>
              {orderBookers.map((a: any) => <AgentRow key={a.userId} agent={a} />)}
            </>
          )}
        </div>
      )}
    </>
  );

  return (
    <div className="flex flex-col" style={{ height: '100%' }}>

      {/* ── Header ──────────────────────────────────────────────────────── */}
      <div className="px-4 py-3 border-b border-gray-200 bg-white flex items-center gap-3 shrink-0">
        <Radio size={20} className="text-primary-600 shrink-0" />
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-semibold leading-tight">Live Tracking</h1>
          <p className="text-xs text-gray-500 truncate">
            {isLoading ? 'Loading...' : `${agents?.length || 0} agent${(agents?.length || 0) !== 1 ? 's' : ''} active`}
            <span className="ml-1 text-gray-400 hidden sm:inline">· Updates every 30s</span>
          </p>
        </div>

        {/* Clear selection */}
        {selectedAgent && (
          <button
            className="text-xs text-gray-500 hover:text-gray-700 underline shrink-0"
            onClick={() => setSelectedUserId(null)}
          >
            ← All
          </button>
        )}

        {/* ── Panel toggle button (desktop) ── */}
        <button
          onClick={togglePanel}
          className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 transition-colors shrink-0"
          title={panelOpen ? 'Hide agent list' : 'Show agent list'}
        >
          {panelOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          <span className="hidden md:inline">{panelOpen ? 'Hide Panel' : 'Agents'}</span>
          {!panelOpen && agents && agents.length > 0 && (
            <span className="bg-primary-600 text-white text-xs font-bold px-1.5 py-0.5 rounded-full leading-none">
              {agents.length}
            </span>
          )}
        </button>

        {/* ── Map viewer button (mobile) ── */}
        <button
          onClick={togglePanel}
          className="sm:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 transition-colors shrink-0"
          title={panelOpen ? 'View map' : 'Show agents'}
        >
          {panelOpen ? <Map size={16} /> : <PanelLeftOpen size={16} />}
          <span className="text-xs">{panelOpen ? 'Map' : 'Agents'}</span>
        </button>
      </div>

      {/* ── Legend ──────────────────────────────────────────────────────── */}
      <div className="flex gap-3 px-4 py-2 bg-white border-b border-gray-100 text-xs text-gray-500 shrink-0">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-blue-500 inline-block" /> Sales Person
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-green-600 inline-block" /> Order Booker
        </span>
      </div>

      {/* ── DESKTOP: map fills full area, agent panel floats as overlay ─── */}
      <div className="hidden sm:flex flex-1 min-h-0 relative overflow-hidden">

        {/* Floating agent-list panel — slides in/out */}
        <div
          className={`
            absolute top-0 left-0 bottom-0 z-10 w-64 bg-white border-r border-gray-200 shadow-lg
            flex flex-col overflow-hidden
            transition-transform duration-300 ease-in-out
            ${panelOpen ? 'translate-x-0' : '-translate-x-full'}
          `}
        >
          {/* Panel header */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 bg-gray-50 shrink-0">
            <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse inline-block" />
              Agents
            </span>
            <button
              onClick={togglePanel}
              className="p-1 rounded hover:bg-gray-200 text-gray-500 transition-colors"
              title="Close panel"
            >
              <PanelLeftClose size={14} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {agentListContent}
          </div>
        </div>

        {/* Map — always full width behind the panel */}
        <div className="absolute inset-0">
          <AgentTrackingMap
            focusUserId={selectedUserId ?? undefined}
            style={{ height: '100%', width: '100%' }}
            resizeTick={resizeTick}
          />
        </div>
      </div>

      {/* ── MOBILE: show either map or agent list, toggled by header button ─ */}
      <div className="flex flex-col flex-1 min-h-0 sm:hidden">
        {panelOpen ? (
          /* Agent list view */
          <div className="flex-1 overflow-y-auto bg-gray-50">
            {agentListContent}
          </div>
        ) : (
          /* Full map view */
          <div className="flex-1 min-h-0">
            <AgentTrackingMap
              focusUserId={selectedUserId ?? undefined}
              style={{ height: '100%', width: '100%' }}
              resizeTick={resizeTick}
            />
          </div>
        )}
      </div>

    </div>
  );
}
