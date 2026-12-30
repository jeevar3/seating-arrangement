import { Plus, Trash2 } from 'lucide-react';
import type { ExamSessionDraft, SessionType } from '../types';

interface SessionSwitcherBarProps {
  sessions: ExamSessionDraft[];
  activeSessionId: string;
  syncStatusLabel?: string;
  onSelectSession: (sessionId: string) => void;
  onCreateSession: (type: SessionType) => void;
  onDeleteSession: (sessionId: string) => void;
}

export function SessionSwitcherBar({
  sessions,
  activeSessionId,
  syncStatusLabel,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
}: SessionSwitcherBarProps) {
  return (
    <div className="no-print bg-slate-100/80 border-b border-slate-200">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3 overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-medium text-slate-500 mr-1 whitespace-nowrap shrink-0">Sessions:</span>
          {sessions.map((sess) => {
            const active = sess.id === activeSessionId;
            return (
              <div
                key={sess.id}
                className={`inline-flex items-center rounded-md border shrink-0 ${
                  active
                    ? 'bg-white border-slate-300 text-slate-900 shadow-xs'
                    : 'bg-transparent border-transparent text-slate-600 hover:bg-white/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSession(sess.id)}
                  className="px-2.5 py-1 text-xs font-medium whitespace-nowrap flex items-center gap-1.5"
                  title={`${sess.title} (${sess.date})`}
                >
                  <span className={`font-mono font-semibold ${active ? 'text-blue-800' : 'text-slate-500'}`}>
                    {sess.sessionType}
                  </span>
                  <span className="max-w-[130px] truncate">{sess.title}</span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {sess.allocations.length}
                  </span>
                </button>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteSession(sess.id)}
                    className="pr-2 pl-0.5 py-1 text-slate-400 hover:text-red-700"
                    aria-label={`Delete session ${sess.title}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {syncStatusLabel && (
            <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap mr-1">
              {syncStatusLabel}
            </span>
          )}
          <button
            type="button"
            onClick={() => onCreateSession('FN')}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <Plus className="w-3 h-3" />
            New FN
          </button>
          <button
            type="button"
            onClick={() => onCreateSession('AN')}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <Plus className="w-3 h-3" />
            New AN
          </button>
        </div>
      </div>
    </div>
  );
}
