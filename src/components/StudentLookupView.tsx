import { useEffect, useMemo, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import type { ExamSessionDraft, PublishedEntry, PublishedPlan } from '../types';
import { buildPublishedEntries, buildSeatCode, sanitizeShareCode } from '../lib/allocator';
import { getPublishedPlanByCode } from '../lib/firestoreService';

interface StudentLookupViewProps {
  draft: ExamSessionDraft;
  initialShareCode: string;
}

export function StudentLookupView({ draft, initialShareCode }: StudentLookupViewProps) {
  const [source, setSource] = useState<'code' | 'local'>(initialShareCode ? 'code' : 'local');
  const [codeInput, setCodeInput] = useState(initialShareCode || draft.shareCode || '');
  const [rollQuery, setRollQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [cloudPlan, setCloudPlan] = useState<PublishedPlan | null>(null);

  const loadByCode = async (rawCode: string) => {
    const clean = sanitizeShareCode(rawCode);
    setCodeInput(clean);
    if (!clean || clean.length < 4) {
      setErrorMsg('Enter a valid share code (at least 4 characters).');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const plan = await getPublishedPlanByCode(clean);
      if (!plan) {
        setCloudPlan(null);
        setErrorMsg(`No active seating plan found for code ${clean}.`);
      } else {
        setCloudPlan(plan);
        setSource('code');
      }
    } catch {
      setCloudPlan(null);
      setErrorMsg('Unable to fetch seating plan right now. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialShareCode) {
      void loadByCode(initialShareCode);
    }
  }, [initialShareCode]);

  const activePlan = useMemo<PublishedPlan>(() => {
    if (source === 'code' && cloudPlan) return cloudPlan;
    return {
      shareCode: draft.shareCode || 'LOCAL-DRAFT',
      ownerId: 'local',
      isActive: true,
      hideNames: draft.hideNames,
      title: draft.title,
      sessionType: draft.sessionType,
      date: draft.date,
      timeSlot: draft.timeSlot,
      institution: draft.institution,
      rooms: draft.rooms.map((r) => ({
        id: r.id,
        name: r.name,
        building: r.building,
        floor: r.floor,
        rows: r.rows,
        cols: r.cols,
      })),
      entries: buildPublishedEntries(draft, draft.hideNames),
    };
  }, [source, cloudPlan, draft]);

  const matches = useMemo<PublishedEntry[]>(() => {
    const q = rollQuery.trim().toLowerCase();
    if (!q) return [];
    return activePlan.entries
      .filter(
        (e) =>
          e.rollNo.toLowerCase().includes(q) ||
          (!activePlan.hideNames && (e.name ?? '').toLowerCase().includes(q))
      )
      .slice(0, 12);
  }, [activePlan, rollQuery]);

  const exactMatch = useMemo(() => {
    const q = rollQuery.trim().toLowerCase();
    if (!q) return null;
    return activePlan.entries.find((e) => e.rollNo.toLowerCase() === q) ?? matches[0] ?? null;
  }, [activePlan.entries, rollQuery, matches]);

  const matchRoom = exactMatch ? activePlan.rooms.find((r) => r.id === exactMatch.roomId) : null;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="text-center pt-2 pb-1">
        <p className="text-xs font-medium text-slate-500">
          {activePlan.institution || 'Examination Cell'} <span aria-hidden="true">·</span> Instant Seat Finder
        </p>
        <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Find Your Exam Hall &amp; Bench
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          {activePlan.title} · {activePlan.date} · {activePlan.sessionType} · {activePlan.timeSlot}
        </p>
      </div>

      {/* Source / Share Code Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md shrink-0">
          <button
            type="button"
            onClick={() => setSource('local')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
              source === 'local' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Current Session
          </button>
          <button
            type="button"
            onClick={() => setSource('code')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
              source === 'code' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            By Share Code
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadByCode(codeInput);
          }}
          className="flex-1 flex items-center gap-2"
        >
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(sanitizeShareCode(e.target.value))}
            placeholder="Share code (e.g., SF-DEMO26)"
            className="flex-1 px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            {loading ? 'Loading...' : 'Load Plan'}
          </button>
        </form>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg">
          {errorMsg}
        </div>
      )}

      {/* Search Box */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <label className="block">
          <span className="text-xs font-medium text-slate-600">
            {activePlan.hideNames ? 'Enter Your Roll Number' : 'Enter Roll Number or Name'}
          </span>
          <div className="mt-2 relative">
            <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={rollQuery}
              onChange={(e) => setRollQuery(e.target.value)}
              placeholder={activePlan.entries[0]?.rollNo ? `e.g., ${activePlan.entries[0].rollNo}` : 'e.g., 24CS001'}
              className="w-full pl-11 pr-4 py-3 text-lg font-mono border border-slate-300 rounded-md text-slate-900"
              autoFocus
            />
          </div>
        </label>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span className="tabular-nums">
            {activePlan.entries.length} seats indexed · {activePlan.rooms.length} halls
          </span>
          {!rollQuery && activePlan.entries.length > 0 && (
            <button
              type="button"
              onClick={() => setRollQuery(activePlan.entries[0].rollNo)}
              className="text-blue-800 font-medium hover:underline whitespace-nowrap"
            >
              Try {activePlan.entries[0].rollNo}
            </button>
          )}
        </div>
      </div>

      {/* Seat Pass Result */}
      {rollQuery.trim() && !exactMatch && (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
          <p className="text-sm font-medium text-slate-900">No seat found for &ldquo;{rollQuery.trim()}&rdquo;</p>
          <p className="mt-1 text-xs text-slate-500">
            Double-check your roll number or verify you loaded the right exam share code.
          </p>
        </div>
      )}

      {exactMatch && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-slate-500">Assigned Seat Pass</p>
              <p className="mt-1 text-2xl font-mono font-bold text-slate-900">{exactMatch.rollNo}</p>
              {!activePlan.hideNames && exactMatch.name && (
                <p className="text-sm text-slate-700 mt-0.5">{exactMatch.name}</p>
              )}
              <p className="text-xs text-slate-500 mt-1">
                {exactMatch.department} <span aria-hidden="true">·</span> {exactMatch.subject}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                <MapPin className="w-3.5 h-3.5 text-blue-800" />
                Hall &amp; Bench
              </p>
              <p className="mt-1 text-3xl font-mono font-bold text-blue-800">
                {exactMatch.roomName} · {exactMatch.seatCode}
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                {exactMatch.building} · {exactMatch.floor} · Row {exactMatch.row + 1}, Col {exactMatch.col + 1}
              </p>
            </div>
          </div>

          {matchRoom && (
            <div className="p-6 bg-slate-50/70">
              <p className="text-xs font-medium text-slate-600 mb-3 text-center">
                Blackboard / Front of {matchRoom.name}
              </p>
              <div
                className="grid gap-1.5 max-w-md mx-auto"
                style={{ gridTemplateColumns: `repeat(${matchRoom.cols}, minmax(0, 1fr))` }}
              >
                {Array.from({ length: matchRoom.rows }).map((_, r) =>
                  Array.from({ length: matchRoom.cols }).map((__, c) => {
                    const isMine = r === exactMatch.row && c === exactMatch.col;
                    const code = buildSeatCode(r, c);
                    return (
                      <div
                        key={code}
                        className={`py-2 text-center text-[11px] font-mono rounded border ${
                          isMine
                            ? 'bg-blue-800 text-white border-blue-900 font-semibold'
                            : 'bg-white text-slate-400 border-slate-200'
                        }`}
                      >
                        {code}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {matches.length > 1 && (
            <div className="px-6 py-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500">Other matches:</span>
              {matches.slice(0, 6).map((m) => (
                <button
                  key={`${m.roomId}-${m.seatCode}-${m.rollNo}`}
                  type="button"
                  onClick={() => setRollQuery(m.rollNo)}
                  className={`font-mono px-2 py-0.5 rounded border ${
                    m.rollNo === exactMatch.rollNo
                      ? 'bg-blue-50 border-blue-200 text-blue-800 font-medium'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {m.rollNo}
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
