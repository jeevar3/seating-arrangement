import { useState } from 'react';
import { Download, Plus, Trash2, UserCheck } from 'lucide-react';
import { LIMITS, type ExamSessionDraft, type FacultyMember } from '../types';
import { buildDutyRosterCsv, downloadTextFile, generateSafeId } from '../lib/allocator';

interface InvigilatorsViewProps {
  draft: ExamSessionDraft;
  faculty: FacultyMember[];
  onAddFaculty: (member: Omit<FacultyMember, 'ownerId' | 'createdAt'>) => Promise<void>;
  onDeleteFaculty: (facultyId: string) => Promise<void>;
  onAutoAssign: () => void;
  onToggleRoomFaculty: (roomId: string, facultyId: string) => void;
  isSignedIn: boolean;
  notify: (message: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export function InvigilatorsView({
  draft,
  faculty,
  onAddFaculty,
  onDeleteFaculty,
  onAutoAssign,
  onToggleRoomFaculty,
  isSignedIn,
  notify,
}: InvigilatorsViewProps) {
  const [customId, setCustomId] = useState('');
  const [name, setName] = useState('');
  const [dept, setDept] = useState('MATHS');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      notify('Enter a faculty name.', 'warn');
      return;
    }
    const cleanedId = customId
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, LIMITS.MAX_ID_LEN);
    setSubmitting(true);
    try {
      await onAddFaculty({
        id: cleanedId || generateSafeId('fac'),
        name: name.trim().slice(0, LIMITS.MAX_DISPLAY_NAME_LEN),
        department: dept.trim().toUpperCase().slice(0, LIMITS.MAX_DEPT_LEN) || 'GEN',
        phone: phone.trim().slice(0, LIMITS.MAX_PHONE_LEN) || undefined,
      });
      setCustomId('');
      setName('');
      setPhone('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportDuty = () => {
    const csv = buildDutyRosterCsv(draft.rooms, faculty, draft.invigilatorAssignments);
    downloadTextFile(`seatflow-invigilators-${draft.date}-${draft.sessionType}.csv`, csv);
    notify('Downloaded invigilator duty roster CSV.');
  };

  const getUsageCount = (facId: string) =>
    Object.values(draft.invigilatorAssignments).reduce(
      (count, ids) => count + (ids.includes(facId) ? 1 : 0),
      0
    );

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Staff Duty Roster <span aria-hidden="true">·</span> {isSignedIn ? 'Synced to your private account' : 'Stored locally'}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Invigilators &amp; Hall Duties
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Faculty contact details stay strictly private and are never included in public student QR links.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportDuty}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export Roster CSV
          </button>
          <button
            type="button"
            onClick={onAutoAssign}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap"
          >
            <UserCheck className="w-4 h-4" />
            Auto-Assign Duties
          </button>
        </div>
      </div>

      {/* Add Faculty Form */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">Faculty Directory</h2>
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <label>
            <span className="text-xs font-medium text-slate-600">Faculty ID (Optional)</span>
            <input
              type="text"
              value={customId}
              onChange={(e) => setCustomId(e.target.value)}
              placeholder="e.g., FAC09"
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
            />
          </label>
          <label>
            <span className="text-xs font-medium text-slate-600">Full Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Dr. R. Subramanian"
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </label>
          <label>
            <span className="text-xs font-medium text-slate-600">Department</span>
            <input
              type="text"
              value={dept}
              onChange={(e) => setDept(e.target.value)}
              placeholder="MATHS"
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md uppercase"
            />
          </label>
          <label>
            <span className="text-xs font-medium text-slate-600">Phone (Optional, Private)</span>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="98420-11201"
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
            />
          </label>
          <div className="sm:col-span-4 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {submitting ? 'Adding...' : 'Add Faculty Member'}
            </button>
          </div>
        </form>

        <div className="mt-5 overflow-x-auto">
          {faculty.length === 0 ? (
            <p className="py-6 text-sm text-slate-500 text-center">No faculty members added yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="py-2 pr-4">ID</th>
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Department</th>
                  <th className="py-2 pr-4">Phone</th>
                  <th className="py-2 pr-4 text-right">Assigned Halls</th>
                  <th className="py-2 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {faculty.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-700">{f.id}</td>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">{f.name}</td>
                    <td className="py-2.5 pr-4 text-slate-600">{f.department}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-600">{f.phone || '—'}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-900">{getUsageCount(f.id)}</td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => void onDeleteFaculty(f.id)}
                        className="p-1.5 text-slate-400 hover:text-red-700"
                        aria-label={`Remove ${f.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Room Duty Assignment Matrix */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">Hall Assignments</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Auto-assign distributes duties evenly and prefers faculty outside each hall&apos;s candidate departments. Click a faculty member to toggle assignment.
        </p>

        <div className="mt-5 divide-y divide-slate-200">
          {draft.rooms.map((room) => {
            const assignedIds = draft.invigilatorAssignments[room.id] ?? [];
            const roomDepts = Array.from(
              new Set(draft.allocations.filter((a) => a.roomId === room.id).map((a) => a.department))
            );
            return (
              <div key={room.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{room.name}</h3>
                    <p className="text-xs text-slate-500">
                      {room.building} <span aria-hidden="true">·</span> {room.floor}
                      {roomDepts.length > 0 && (
                        <>
                          {' '}
                          <span aria-hidden="true">·</span> Depts: {roomDepts.join(', ')}
                        </>
                      )}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-mono tabular-nums font-medium ${
                      assignedIds.length >= room.invigilatorsNeeded ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {assignedIds.length} / {room.invigilatorsNeeded} assigned
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {faculty.map((f) => {
                    const active = assignedIds.includes(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => onToggleRoomFaculty(room.id, f.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap ${
                          active
                            ? 'bg-blue-800 text-white border-blue-800'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {f.name} ({f.department})
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
