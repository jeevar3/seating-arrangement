import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Copy,
  Download,
  ExternalLink,
  Printer,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import type { ConflictPair, ExamSessionDraft, FacultyMember, SeatAllocation } from '../types';
import { buildDeptThemeMap, buildSeatCode, getDeptTheme, sanitizeShareCode } from '../lib/allocator';

interface RoomMapViewProps {
  draft: ExamSessionDraft;
  faculty: FacultyMember[];
  conflicts: ConflictPair[];
  highlightedRollNo?: string;
  isSignedIn: boolean;
  isPublishing: boolean;
  onSwapSeats: (roomId: string, rowA: number, colA: number, rowB: number, colB: number) => void;
  onRunAllocation: () => void;
  onOpenLateStudent: () => void;
  onPublishPlan: (shareCode: string, hideNames: boolean) => Promise<void>;
  onOpenStudentLookup: (shareCode: string) => void;
  onJumpToPrint: () => void;
  notify: (message: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export function RoomMapView({
  draft,
  faculty,
  conflicts,
  highlightedRollNo,
  isSignedIn,
  isPublishing,
  onSwapSeats,
  onRunAllocation,
  onOpenLateStudent,
  onPublishPlan,
  onOpenStudentLookup,
  onJumpToPrint,
  notify,
}: RoomMapViewProps) {
  const [activeRoomId, setActiveRoomId] = useState<string>(draft.rooms[0]?.id ?? '');
  const [selectedSeat, setSelectedSeat] = useState<{ roomId: string; row: number; col: number } | null>(null);
  const [showNames, setShowNames] = useState(true);
  const qrRef = useRef<HTMLDivElement | null>(null);

  const shareCode = sanitizeShareCode(draft.shareCode || 'SF-DEMO26');
  const shareUrl = `${window.location.origin}${window.location.pathname}?plan=${encodeURIComponent(shareCode)}`;

  // Switch to the room containing the newly placed late student
  useEffect(() => {
    if (!highlightedRollNo) return;
    const target = draft.allocations.find((a) => a.rollNo === highlightedRollNo);
    if (target) {
      setActiveRoomId(target.roomId);
    }
  }, [highlightedRollNo, draft.allocations]);

  const activeRoom = draft.rooms.find((r) => r.id === activeRoomId) ?? draft.rooms[0];

  const roomAllocations = useMemo(() => {
    if (!activeRoom) return [];
    return draft.allocations.filter((a) => a.roomId === activeRoom.id);
  }, [draft.allocations, activeRoom]);

  const seatMap = useMemo(() => {
    const map = new Map<string, SeatAllocation>();
    for (const a of roomAllocations) {
      map.set(`${a.row}:${a.col}`, a);
    }
    return map;
  }, [roomAllocations]);

  const allDepartments = useMemo(
    () => draft.allocations.map((a) => a.department),
    [draft.allocations]
  );
  const deptThemes = useMemo(() => buildDeptThemeMap(allDepartments), [allDepartments]);

  const roomDeptCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of roomAllocations) {
      counts.set(a.department, (counts.get(a.department) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [roomAllocations]);

  const roomConflicts = useMemo(() => {
    if (!activeRoom) return [];
    return conflicts.filter((c) => c.roomId === activeRoom.id);
  }, [conflicts, activeRoom]);

  const conflictSeatCodes = useMemo(() => {
    const set = new Set<string>();
    for (const c of roomConflicts) {
      set.add(c.seatA);
      set.add(c.seatB);
    }
    return set;
  }, [roomConflicts]);

  const assignedFaculty = useMemo(() => {
    if (!activeRoom) return [];
    const ids = draft.invigilatorAssignments[activeRoom.id] ?? [];
    const facMap = new Map(faculty.map((f) => [f.id, f]));
    return ids.map((id) => facMap.get(id)).filter(Boolean) as FacultyMember[];
  }, [activeRoom, draft.invigilatorAssignments, faculty]);

  const selectedAlloc = selectedSeat && activeRoom && selectedSeat.roomId === activeRoom.id
    ? seatMap.get(`${selectedSeat.row}:${selectedSeat.col}`) ?? null
    : null;

  const handleSeatClick = (row: number, col: number) => {
    if (!activeRoom) return;
    if (!selectedSeat || selectedSeat.roomId !== activeRoom.id) {
      setSelectedSeat({ roomId: activeRoom.id, row, col });
      return;
    }
    if (selectedSeat.row === row && selectedSeat.col === col) {
      setSelectedSeat(null);
      return;
    }
    onSwapSeats(activeRoom.id, selectedSeat.row, selectedSeat.col, row, col);
    setSelectedSeat(null);
  };

  const handleDownloadQr = () => {
    const canvas = qrRef.current?.querySelector('canvas');
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = url;
    link.download = `seatflow-qr-${shareCode}-${draft.sessionType}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    notify(`Downloaded QR PNG for ${shareCode}.`);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      notify('Student lookup link copied.');
    } catch {
      notify('Copy failed. Use the Print & QR tab to copy the URL.', 'warn');
    }
  };

  if (!activeRoom) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
        <h2 className="text-lg font-semibold text-slate-900">No exam rooms configured</h2>
        <p className="mt-1 text-sm text-slate-600">Add rooms on the Allocate tab to generate interactive seating maps.</p>
      </div>
    );
  }

  const capacity = activeRoom.rows * activeRoom.cols;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {draft.title} <span aria-hidden="true">·</span> {draft.date} <span aria-hidden="true">·</span> {draft.sessionType}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Seating Arrangement &amp; Room Maps
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenLateStudent}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            Add Late Student
          </button>
          <button
            type="button"
            onClick={() => setShowNames((v) => !v)}
            className="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            {showNames ? 'Hide Names' : 'Show Names'}
          </button>
          <button
            type="button"
            onClick={onRunAllocation}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className="w-4 h-4" />
            Re-allocate
          </button>
          <button
            type="button"
            onClick={onJumpToPrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            Print Door Sheet
          </button>
        </div>
      </div>

      {/* Instant Share QR Code & Download Banner */}
      {draft.allocations.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row md:items-center gap-5">
          <div ref={qrRef} className="p-2 bg-white border border-slate-200 rounded-md shrink-0 self-center md:self-auto">
            <QRCodeCanvas value={shareUrl} size={96} level="M" includeMargin />
          </div>
          <div className="flex-1 min-w-0 space-y-1.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Share Seating Arrangement with Students
            </h2>
            <p className="text-xs text-slate-600">
              Download this QR code or send the lookup link so students can check their hall and bench using their roll number. Share code:{' '}
              <strong className="font-mono text-slate-900">{shareCode}</strong>
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleDownloadQr}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download QR PNG
              </button>
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy Link
              </button>
              <button
                type="button"
                disabled={isPublishing}
                onClick={() => void onPublishPlan(shareCode, draft.hideNames)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 rounded-md hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap"
              >
                {isPublishing ? 'Publishing...' : isSignedIn ? 'Publish Live Link' : 'Sign In to Publish'}
              </button>
              <button
                type="button"
                onClick={() => onOpenStudentLookup(shareCode)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Preview Student View
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Room Selector Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit max-w-full overflow-x-auto">
        {draft.rooms.map((room) => {
          const count = draft.allocations.filter((a) => a.roomId === room.id).length;
          const active = room.id === activeRoom.id;
          return (
            <button
              key={room.id}
              type="button"
              onClick={() => {
                setActiveRoomId(room.id);
                setSelectedSeat(null);
              }}
              className={`px-3.5 py-1.5 text-sm font-medium rounded-md whitespace-nowrap ${
                active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {room.name}{' '}
              <span className="font-mono tabular-nums text-xs text-slate-500">
                {count}/{room.rows * room.cols}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Interactive Bench Grid */}
        <section className="xl:col-span-9 bg-white border border-slate-200 rounded-lg p-6 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">{activeRoom.name}</h2>
              <p className="text-xs text-slate-500">
                {activeRoom.building} <span aria-hidden="true">·</span> {activeRoom.floor}{' '}
                <span aria-hidden="true">·</span> {activeRoom.rows} rows × {activeRoom.cols} columns
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              {roomDeptCounts.map(([dept, count]) => {
                const theme = getDeptTheme(deptThemes, dept);
                return (
                  <span key={dept} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: theme.swatch }}
                      aria-hidden="true"
                    />
                    {dept} <span className="font-mono tabular-nums text-slate-500">{count}</span>
                  </span>
                );
              })}
            </div>
          </div>

          <div className="mt-5 mb-4 py-2 px-4 bg-slate-100 rounded text-center text-xs font-medium text-slate-600 tracking-wide">
            Blackboard / Invigilator Desk (Front of Room)
          </div>

          {selectedSeat && selectedSeat.roomId === activeRoom.id && (
            <div className="mb-4 px-3 py-2 bg-blue-50 border border-blue-200 rounded-md flex items-center justify-between text-xs text-blue-900">
              <span className="inline-flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Seat <strong className="font-mono">{buildSeatCode(selectedSeat.row, selectedSeat.col)}</strong> selected. Click another bench to swap or move.
              </span>
              <button
                type="button"
                onClick={() => setSelectedSeat(null)}
                className="font-medium underline whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          )}

          <div
            className="grid gap-2.5 min-w-[540px]"
            style={{ gridTemplateColumns: `repeat(${activeRoom.cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: activeRoom.rows }).map((_, r) =>
              Array.from({ length: activeRoom.cols }).map((__, c) => {
                const alloc = seatMap.get(`${r}:${c}`);
                const seatCode = buildSeatCode(r, c);
                const isSelected =
                  selectedSeat?.roomId === activeRoom.id &&
                  selectedSeat.row === r &&
                  selectedSeat.col === c;
                const isLateHighlight = Boolean(alloc && highlightedRollNo && alloc.rollNo === highlightedRollNo);
                const isConflict = conflictSeatCodes.has(seatCode);
                const theme = alloc ? getDeptTheme(deptThemes, alloc.department) : null;

                return (
                  <button
                    key={seatCode}
                    type="button"
                    onClick={() => handleSeatClick(r, c)}
                    className={`text-left p-2.5 rounded-md border min-h-[78px] flex flex-col justify-between transition-all ${
                      alloc && theme
                        ? `${theme.bg} ${theme.text} ${
                            isSelected || isLateHighlight
                              ? 'border-blue-800 ring-2 ring-blue-800/40'
                              : isConflict
                              ? 'border-amber-600 ring-1 ring-amber-500/40'
                              : theme.border
                          }`
                        : `bg-slate-50 text-slate-400 ${
                            isSelected
                              ? 'border-blue-800 ring-2 ring-blue-800/30'
                              : 'border-dashed border-slate-300 hover:border-slate-400'
                          }`
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-mono tabular-nums opacity-75">{seatCode}</span>
                      {isLateHighlight ? (
                        <span className="text-[10px] font-semibold text-blue-800">New</span>
                      ) : isConflict ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-label="Adjacent same department" />
                      ) : alloc ? (
                        <span className="text-[10px] font-semibold tracking-wide">{alloc.department}</span>
                      ) : null}
                    </div>
                    {alloc ? (
                      <div className="mt-1.5">
                        <p className="text-xs font-mono font-semibold tabular-nums truncate">{alloc.rollNo}</p>
                        {showNames && (
                          <p className="text-[11px] truncate opacity-80 mt-0.5">{alloc.name}</p>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] mt-1">Empty</p>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Side Inspector */}
        <aside className="xl:col-span-3 space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h3 className="text-sm font-semibold text-slate-900">Room Summary</h3>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Occupancy</dt>
                <dd className="font-mono tabular-nums font-medium text-slate-900">
                  {roomAllocations.length} / {capacity}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Empty Benches</dt>
                <dd className="font-mono tabular-nums text-slate-900">{Math.max(0, capacity - roomAllocations.length)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Adjacent Conflicts</dt>
                <dd
                  className={`font-mono tabular-nums font-medium ${
                    roomConflicts.length > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {roomConflicts.length}
                </dd>
              </div>
            </dl>
            <div className="mt-4 pt-4 border-t border-slate-100">
              <p className="text-xs font-medium text-slate-500">Assigned Invigilators</p>
              {assignedFaculty.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">None assigned yet.</p>
              ) : (
                <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                  {assignedFaculty.map((f) => (
                    <li key={f.id}>
                      {f.name} <span className="text-slate-400">·</span> {f.department}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h3 className="text-sm font-semibold text-slate-900">Selected Bench</h3>
            {selectedSeat && selectedSeat.roomId === activeRoom.id ? (
              <div className="mt-3 text-sm space-y-1.5">
                <p className="font-mono text-xs text-slate-500">
                  Seat {buildSeatCode(selectedSeat.row, selectedSeat.col)} · Row {selectedSeat.row + 1}, Col {selectedSeat.col + 1}
                </p>
                {selectedAlloc ? (
                  <>
                    <p className="font-mono font-semibold text-slate-900">{selectedAlloc.rollNo}</p>
                    <p className="text-slate-700">{selectedAlloc.name}</p>
                    <p className="text-xs text-slate-500">
                      {selectedAlloc.department} <span aria-hidden="true">·</span> {selectedAlloc.subject}
                    </p>
                  </>
                ) : (
                  <p className="text-slate-500">Empty bench. Click an occupied seat to move a student here.</p>
                )}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-500">
                Select any bench on the map to inspect student details or swap positions with another seat.
              </p>
            )}
          </div>

          {roomConflicts.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-5">
              <h3 className="text-sm font-semibold text-amber-900">Same-Department Neighbors</h3>
              <ul className="mt-2 space-y-1.5 text-xs text-amber-900">
                {roomConflicts.slice(0, 6).map((c, idx) => (
                  <li key={`${c.seatA}-${c.seatB}-${idx}`} className="font-mono tabular-nums">
                    {c.seatA} ({c.rollA}) ↔ {c.seatB} ({c.rollB}) · {c.department}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
