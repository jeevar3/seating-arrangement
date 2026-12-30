import { useMemo, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  Pause,
  Play,
  Printer,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { ExamSessionDraft, FacultyMember, PrintMode, PublishedPlan, UploadRecord } from '../types';
import {
  buildDeptThemeMap,
  buildMasterCsv,
  buildSeatCode,
  downloadTextFile,
  generateShareCode,
  getDeptTheme,
  isValidShareCode,
  sanitizeShareCode,
  summarizeRollRanges,
} from '../lib/allocator';

interface PrintAndQrViewProps {
  draft: ExamSessionDraft;
  faculty: FacultyMember[];
  publishedPlans: PublishedPlan[];
  uploads: UploadRecord[];
  isSignedIn: boolean;
  isPublishing: boolean;
  onUpdateDraft: (updater: (prev: ExamSessionDraft) => ExamSessionDraft) => void;
  onPublishPlan: (shareCode: string, hideNames: boolean) => Promise<void>;
  onTogglePublishedActive: (shareCode: string, nextActive: boolean) => Promise<void>;
  onDeletePublished: (shareCode: string) => Promise<void>;
  onArchiveQrPng: (blob: Blob, filename: string) => Promise<void>;
  onUploadPosterFile: (file: File) => Promise<void>;
  onDeleteUpload: (record: UploadRecord) => Promise<void>;
  onOpenStudentLookup: (shareCode: string) => void;
  notify: (message: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export function PrintAndQrView({
  draft,
  faculty,
  publishedPlans,
  uploads,
  isSignedIn,
  isPublishing,
  onUpdateDraft,
  onPublishPlan,
  onTogglePublishedActive,
  onDeletePublished,
  onArchiveQrPng,
  onUploadPosterFile,
  onDeleteUpload,
  onOpenStudentLookup,
  notify,
}: PrintAndQrViewProps) {
  const [printMode, setPrintMode] = useState<PrintMode>('door');
  const qrWrapperRef = useRef<HTMLDivElement | null>(null);
  const posterInputRef = useRef<HTMLInputElement | null>(null);
  const [archiving, setArchiving] = useState(false);

  const shareCode = sanitizeShareCode(draft.shareCode || 'SF-DEMO26');
  const shareUrl = `${window.location.origin}${window.location.pathname}?plan=${encodeURIComponent(shareCode)}`;
  const validCode = isValidShareCode(shareCode);

  const deptThemes = useMemo(
    () => buildDeptThemeMap(draft.allocations.map((a) => a.department)),
    [draft.allocations]
  );

  const facMap = useMemo(() => new Map(faculty.map((f) => [f.id, f])), [faculty]);
  const roomMap = useMemo(() => new Map(draft.rooms.map((r) => [r.id, r])), [draft.rooms]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      notify('Student lookup link copied to clipboard.');
    } catch {
      notify('Could not copy automatically. Select and copy the URL manually.', 'warn');
    }
  };

  const handleDownloadQrPng = () => {
    const canvas = qrWrapperRef.current?.querySelector('canvas');
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `seatflow-qr-${shareCode}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    notify('Downloaded QR code PNG.');
  };

  const handleSaveQrToCloud = async () => {
    const canvas = qrWrapperRef.current?.querySelector('canvas');
    if (!canvas) return;
    setArchiving(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Failed to render QR PNG.');
      await onArchiveQrPng(blob, `qr-${shareCode}.png`);
    } finally {
      setArchiving(false);
    }
  };

  const handleDownloadMasterCsv = () => {
    if (draft.allocations.length === 0) {
      notify('Allocate seats before exporting CSV.', 'warn');
      return;
    }
    downloadTextFile(`seatflow-master-${draft.date}-${draft.sessionType}.csv`, buildMasterCsv(draft));
    notify('Exported master seating CSV.');
  };

  const sortedAllocations = useMemo(() => {
    return [...draft.allocations].sort((a, b) => {
      const ra = roomMap.get(a.roomId)?.name ?? a.roomId;
      const rb = roomMap.get(b.roomId)?.name ?? b.roomId;
      if (ra !== rb) return ra.localeCompare(rb, undefined, { numeric: true });
      if (a.row !== b.row) return a.row - b.row;
      return a.col - b.col;
    });
  }, [draft.allocations, roomMap]);

  return (
    <div className="space-y-8">
      {/* Screen Header */}
      <div className="no-print flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Distribution &amp; Publishing <span aria-hidden="true">·</span> A4 Ready
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Print Sheets &amp; Student QR Link
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadMasterCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export Master CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            Print Current View
          </button>
        </div>
      </div>

      {/* Publishing & QR Panel */}
      <section className="no-print grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Publish Zero-Login Student Lookup</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Students scan the QR code or enter the exact share code to find their hall and bench without signing in.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <label className="sm:col-span-6">
              <span className="text-xs font-medium text-slate-600">Share Code (4–24 uppercase letters, numbers, or -)</span>
              <input
                type="text"
                value={shareCode}
                onChange={(e) =>
                  onUpdateDraft((prev) => ({
                    ...prev,
                    shareCode: sanitizeShareCode(e.target.value),
                  }))
                }
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
                placeholder="SF-EXAM01"
              />
            </label>
            <button
              type="button"
              onClick={() => onUpdateDraft((prev) => ({ ...prev, shareCode: generateShareCode() }))}
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" />
              New Code
            </button>
            <button
              type="button"
              disabled={!validCode || isPublishing || draft.allocations.length === 0}
              onClick={() => void onPublishPlan(shareCode, draft.hideNames)}
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
            >
              {isPublishing ? 'Publishing...' : isSignedIn ? 'Publish Live' : 'Sign In to Publish'}
            </button>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={draft.hideNames}
              onChange={(e) => onUpdateDraft((prev) => ({ ...prev, hideNames: e.target.checked }))}
              className="w-4 h-4 rounded border-slate-300 text-blue-800"
            />
            Hide student names on public QR link (show roll number, department, room, and bench only)
          </label>

          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              aria-label="Shareable student lookup URL"
              className="flex-1 px-3 py-2 text-xs font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-md"
            />
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy URL
            </button>
            <button
              type="button"
              onClick={() => onOpenStudentLookup(shareCode)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-800 bg-blue-50 rounded-md hover:bg-blue-100 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Preview Lookup
            </button>
          </div>

          {/* Manage Published Plans */}
          {isSignedIn && publishedPlans.length > 0 && (
            <div className="pt-4 border-t border-slate-100">
              <h3 className="text-xs font-semibold text-slate-700 mb-2">Your Published Links</h3>
              <div className="divide-y divide-slate-100">
                {publishedPlans.map((plan) => (
                  <div key={plan.shareCode} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        <span className="font-mono">{plan.shareCode}</span> <span className="text-slate-400">·</span> {plan.title}
                      </p>
                      <p className="text-xs text-slate-500">
                        {plan.date} · {plan.sessionType} · {plan.entries.length} seats ·{' '}
                        <span className={plan.isActive ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                          {plan.isActive ? 'Live' : 'Paused'}
                        </span>
                        {plan.hideNames ? ' · Names hidden' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onTogglePublishedActive(plan.shareCode, !plan.isActive)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                      >
                        {plan.isActive ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        {plan.isActive ? 'Pause' : 'Resume'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeletePublished(plan.shareCode)}
                        className="p-1.5 text-slate-400 hover:text-red-700"
                        aria-label={`Delete published plan ${plan.shareCode}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* QR Code Card */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-6 flex flex-col items-center text-center">
          <div ref={qrWrapperRef} className="p-3 bg-white border border-slate-200 rounded-md">
            <QRCodeCanvas value={shareUrl} size={184} level="M" includeMargin />
          </div>
          <p className="mt-3 text-sm font-mono font-semibold text-slate-900">{shareCode}</p>
          <p className="text-xs text-slate-500 mt-0.5">Scan to find hall &amp; bench</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2 w-full">
            <button
              type="button"
              onClick={handleDownloadQrPng}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              PNG
            </button>
            {isSignedIn && (
              <button
                type="button"
                disabled={archiving}
                onClick={() => void handleSaveQrToCloud()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                {archiving ? 'Saving...' : 'Archive'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Cloud Archives (Firebase Storage) */}
      {isSignedIn && (
        <section className="no-print bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Cloud Archives</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Stored CSV rosters, archived QR codes, and entrance poster images synced to Firebase Storage.
              </p>
            </div>
            <div>
              <input
                ref={posterInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  if (file.size > 5 * 1024 * 1024) {
                    notify('Poster image must be 5 MB or smaller.', 'warn');
                    return;
                  }
                  void onUploadPosterFile(file);
                }}
              />
              <button
                type="button"
                onClick={() => posterInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                Upload Poster Image
              </button>
            </div>
          </div>

          {uploads.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              No archived files yet. Archive a QR PNG, upload a student CSV, or upload a poster image above.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {uploads.map((item) => {
                const safeHref = item.downloadUrl.startsWith('https://') ? item.downloadUrl : '';
                const sizeKb = Math.max(1, Math.round(item.sizeBytes / 1024));
                return (
                  <div key={item.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">{item.fileName}</p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {item.kind.toUpperCase()} · {sizeKb} KB
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {safeHref && (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          Download
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => void onDeleteUpload(item)}
                        className="p-1.5 text-slate-400 hover:text-red-700"
                        aria-label={`Delete uploaded file ${item.fileName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Print Template Selector */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 pt-2">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {[
            { id: 'door' as const, label: 'Door Sheets' },
            { id: 'poster' as const, label: 'Entrance Poster' },
            { id: 'attendance' as const, label: 'Attendance Sheets' },
            { id: 'master' as const, label: 'Master Roster' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setPrintMode(m.id)}
              className={`px-3.5 py-1.5 text-sm font-medium rounded-md whitespace-nowrap ${
                printMode === m.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">
          Preview updates live below. Press Print Current View for clean A4 output.
        </p>
      </div>

      {/* Printable Sheets Preview Area */}
      <div className="space-y-6">
        {draft.allocations.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
            No seats allocated yet. Run Allocate Seats on the Allocate tab to generate printable sheets.
          </div>
        ) : (
          <>
            {printMode === 'door' &&
              draft.rooms.map((room) => {
                const roomAllocs = draft.allocations.filter((a) => a.roomId === room.id);
                const grid = new Map(roomAllocs.map((a) => [`${a.row}:${a.col}`, a]));
                const ranges = summarizeRollRanges(roomAllocs);
                const invigs = (draft.invigilatorAssignments[room.id] ?? [])
                  .map((id) => facMap.get(id))
                  .filter(Boolean) as FacultyMember[];

                return (
                  <article key={room.id} className="print-sheet bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
                    <header className="flex items-start justify-between gap-4 border-b border-slate-900 pb-4">
                      <div>
                        <p className="text-xs font-medium text-slate-600">{draft.institution || 'Examination Cell'}</p>
                        <h2 className="text-xl font-semibold text-slate-900 mt-0.5">{draft.title}</h2>
                        <p className="text-xs text-slate-600 mt-1">
                          {draft.date} · {draft.sessionType} · {draft.timeSlot}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-2xl font-bold font-mono text-slate-900">{room.name}</p>
                        <p className="text-xs text-slate-600">
                          {room.building} · {room.floor}
                        </p>
                      </div>
                    </header>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        {ranges.map((r) => (
                          <span key={r.department} className="font-mono tabular-nums">
                            <strong>{r.department}</strong>: {r.from}–{r.to} ({r.count})
                          </span>
                        ))}
                      </div>
                      <span className="font-mono tabular-nums">
                        Total: {roomAllocs.length} / {room.rows * room.cols}
                      </span>
                    </div>

                    <div className="mt-4 py-1.5 bg-slate-100 text-center text-[11px] font-medium text-slate-700 border border-slate-200">
                      Blackboard / Front of Hall
                    </div>

                    <div
                      className="mt-2 grid gap-1.5"
                      style={{ gridTemplateColumns: `repeat(${room.cols}, minmax(0, 1fr))` }}
                    >
                      {Array.from({ length: room.rows }).map((_, r) =>
                        Array.from({ length: room.cols }).map((__, c) => {
                          const alloc = grid.get(`${r}:${c}`);
                          const code = buildSeatCode(r, c);
                          const theme = alloc ? getDeptTheme(deptThemes, alloc.department) : null;
                          return (
                            <div
                              key={code}
                              className="p-2 border border-slate-300 rounded-sm text-center min-h-[54px] flex flex-col justify-center"
                              style={alloc && theme ? { backgroundColor: theme.printBg } : undefined}
                            >
                              <span className="text-[10px] font-mono text-slate-500">{code}</span>
                              {alloc ? (
                                <>
                                  <span className="text-xs font-mono font-semibold text-slate-900">{alloc.rollNo}</span>
                                  <span className="text-[10px] text-slate-600">{alloc.department}</span>
                                </>
                              ) : (
                                <span className="text-[10px] text-slate-400">—</span>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>

                    <footer className="mt-6 pt-3 border-t border-slate-200 flex flex-wrap justify-between gap-2 text-xs text-slate-600">
                      <span>
                        Invigilators:{' '}
                        {invigs.length > 0 ? invigs.map((f) => `${f.name} (${f.department})`).join(', ') : '________________'}
                      </span>
                      <span className="font-mono">Lookup Code: {shareCode}</span>
                    </footer>
                  </article>
                );
              })}

            {printMode === 'poster' && (
              <article className="print-sheet bg-white border border-slate-200 rounded-lg p-8 sm:p-10">
                <header className="text-center border-b-2 border-slate-900 pb-6">
                  <p className="text-sm font-medium text-slate-600">{draft.institution || 'Examination Cell'}</p>
                  <h2 className="text-3xl font-bold text-slate-900 mt-1">{draft.title}</h2>
                  <p className="text-base text-slate-700 mt-2 font-mono">
                    {draft.date} · {draft.sessionType} · {draft.timeSlot}
                  </p>
                </header>

                <div className="mt-8 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
                  <div className="md:col-span-8">
                    <h3 className="text-sm font-semibold text-slate-900 mb-3">Hall Directory &amp; Roll Number Ranges</h3>
                    <table className="w-full text-sm border border-slate-300">
                      <thead>
                        <tr className="bg-slate-100 text-left text-xs font-semibold text-slate-700 border-b border-slate-300">
                          <th className="py-2.5 px-3">Hall</th>
                          <th className="py-2.5 px-3">Location</th>
                          <th className="py-2.5 px-3">Roll Ranges</th>
                          <th className="py-2.5 px-3 text-right">Seats</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {draft.rooms.map((room) => {
                          const roomAllocs = draft.allocations.filter((a) => a.roomId === room.id);
                          const ranges = summarizeRollRanges(roomAllocs);
                          return (
                            <tr key={room.id}>
                              <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">{room.name}</td>
                              <td className="py-2.5 px-3 text-slate-700">{room.floor}</td>
                              <td className="py-2.5 px-3 text-xs font-mono text-slate-700">
                                {ranges.length > 0
                                  ? ranges.map((r) => `${r.department}: ${r.from}–${r.to} (${r.count})`).join(' · ')
                                  : 'Empty'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">{roomAllocs.length}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="md:col-span-4 flex flex-col items-center text-center border border-slate-200 rounded-lg p-5">
                    <QRCodeCanvas value={shareUrl} size={180} level="M" includeMargin />
                    <p className="mt-3 text-sm font-semibold text-slate-900">Scan to Find Your Seat</p>
                    <p className="mt-1 text-lg font-mono font-bold text-blue-800">{shareCode}</p>
                    <p className="mt-1 text-[11px] text-slate-500">Enter your roll number on your phone — no login needed.</p>
                  </div>
                </div>
              </article>
            )}

            {printMode === 'attendance' &&
              draft.rooms.map((room) => {
                const roomAllocs = sortedAllocations.filter((a) => a.roomId === room.id);
                const invigs = (draft.invigilatorAssignments[room.id] ?? [])
                  .map((id) => facMap.get(id))
                  .filter(Boolean) as FacultyMember[];
                return (
                  <article key={room.id} className="print-sheet bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
                    <header className="flex items-start justify-between gap-4 border-b border-slate-900 pb-3">
                      <div>
                        <p className="text-xs text-slate-600">{draft.institution}</p>
                        <h2 className="text-lg font-semibold text-slate-900">Door Attendance Sheet — {room.name}</h2>
                        <p className="text-xs text-slate-600">
                          {draft.title} · {draft.date} · {draft.sessionType} ({draft.timeSlot})
                        </p>
                        <p className="text-xs text-slate-900 font-medium mt-1.5">
                          Invigilator(s):{' '}
                          {invigs.length > 0
                            ? invigs.map((f) => `${f.name} (${f.department})`).join(', ')
                            : '____________________'}
                        </p>
                      </div>
                      <p className="text-xs font-mono text-slate-700 text-right shrink-0">
                        {room.floor}
                        <br />
                        Count: {roomAllocs.length}
                      </p>
                    </header>

                    <table className="mt-4 w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-400 text-left font-semibold text-slate-700">
                          <th className="py-2 pr-2">Seat</th>
                          <th className="py-2 pr-2">Roll No</th>
                          <th className="py-2 pr-2">Name</th>
                          <th className="py-2 pr-2">Dept</th>
                          <th className="py-2 pr-2">Booklet No</th>
                          <th className="py-2 w-32">Signature</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {roomAllocs.map((a) => (
                          <tr key={a.studentId}>
                            <td className="py-2.5 pr-2 font-mono font-medium">{a.seatCode}</td>
                            <td className="py-2.5 pr-2 font-mono font-semibold text-slate-900">{a.rollNo}</td>
                            <td className="py-2.5 pr-2 text-slate-800">{a.name}</td>
                            <td className="py-2.5 pr-2 text-slate-600">{a.department}</td>
                            <td className="py-2.5 pr-2 border-b border-slate-200" />
                            <td className="py-2.5 border-b border-slate-200" />
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <footer className="mt-6 pt-3 border-t border-slate-200 flex flex-wrap justify-between gap-4 text-xs text-slate-700">
                      <span>Invigilator(s): {invigs.map((f) => f.name).join(', ') || '____________________'}</span>
                      <span>Signature: ______________________</span>
                    </footer>
                  </article>
                );
              })}

            {printMode === 'master' && (
              <article className="print-sheet bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
                <header className="border-b border-slate-900 pb-3">
                  <p className="text-xs text-slate-600">{draft.institution}</p>
                  <h2 className="text-lg font-semibold text-slate-900">Master Seating Roster</h2>
                  <p className="text-xs text-slate-600">
                    {draft.title} · {draft.date} · {draft.sessionType} ({draft.timeSlot}) · {sortedAllocations.length} students
                  </p>
                </header>
                <table className="mt-4 w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-400 text-left font-semibold text-slate-700">
                      <th className="py-2 pr-3">Hall</th>
                      <th className="py-2 pr-3">Seat</th>
                      <th className="py-2 pr-3">Roll No</th>
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">Dept</th>
                      <th className="py-2">Subject</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedAllocations.map((a) => (
                      <tr key={a.studentId}>
                        <td className="py-1.5 pr-3 font-medium text-slate-900">{roomMap.get(a.roomId)?.name ?? a.roomId}</td>
                        <td className="py-1.5 pr-3 font-mono">{a.seatCode}</td>
                        <td className="py-1.5 pr-3 font-mono font-semibold text-slate-900">{a.rollNo}</td>
                        <td className="py-1.5 pr-3 text-slate-700">{a.name}</td>
                        <td className="py-1.5 pr-3 text-slate-600">{a.department}</td>
                        <td className="py-1.5 text-slate-600">{a.subject}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </article>
            )}
          </>
        )}
      </div>
    </div>
  );
}
