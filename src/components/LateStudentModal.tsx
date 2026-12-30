import { useMemo, useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import { LIMITS, type ExamSessionDraft, type Student } from '../types';
import { findNearestValidEmptyBench, generateSafeId } from '../lib/allocator';

interface LateStudentModalProps {
  open: boolean;
  draft: ExamSessionDraft;
  onClose: () => void;
  onAddLateStudent: (student: Student) => void;
}

export function LateStudentModal({
  open,
  draft,
  onClose,
  onAddLateStudent,
}: LateStudentModalProps) {
  const existingDepts = useMemo(() => {
    const depts = new Set<string>();
    draft.students.forEach((s) => depts.add(s.department.toUpperCase()));
    draft.allocations.forEach((a) => depts.add(a.department.toUpperCase()));
    return Array.from(depts).sort();
  }, [draft.students, draft.allocations]);

  const [rollNo, setRollNo] = useState('');
  const [name, setName] = useState('');
  const [department, setDepartment] = useState(existingDepts[0] || 'CSE');
  const [subject, setSubject] = useState('');

  const previewBench = useMemo(() => {
    if (!department.trim()) return null;
    return findNearestValidEmptyBench(draft.rooms, draft.allocations, department);
  }, [draft.rooms, draft.allocations, department]);

  const isDuplicate = useMemo(() => {
    const clean = rollNo.trim().toUpperCase();
    if (!clean) return false;
    return draft.students.some((s) => s.rollNo.toUpperCase() === clean) ||
      draft.allocations.some((a) => a.rollNo.toUpperCase() === clean);
  }, [rollNo, draft.students, draft.allocations]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRoll = rollNo.trim().toUpperCase();
    if (!cleanRoll || isDuplicate || !previewBench) return;
    const cleanDept = department.trim().toUpperCase().slice(0, LIMITS.MAX_DEPT_LEN) || 'GEN';
    const student: Student = {
      id: generateSafeId('late'),
      rollNo: cleanRoll.slice(0, 32),
      name: name.trim().slice(0, 80) || cleanRoll,
      department: cleanDept,
      subject: subject.trim().slice(0, 64) || cleanDept,
    };
    onAddLateStudent(student);
    setRollNo('');
    setName('');
    setSubject('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="late-entry-title">
      <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 shadow-lg">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="late-entry-title" className="text-lg font-semibold text-slate-900">
              Add Late Student
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Places the student into the nearest valid empty bench without reshuffling anyone else.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-900 rounded"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Roll No *</span>
              <input
                type="text"
                required
                autoFocus
                value={rollNo}
                onChange={(e) => setRollNo(e.target.value)}
                placeholder="24CS099"
                className="mt-1 w-full px-3 py-2 text-sm font-mono uppercase border border-slate-200 rounded-md"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Department *</span>
              <input
                type="text"
                required
                list="late-dept-list"
                value={department}
                onChange={(e) => setDepartment(e.target.value.toUpperCase())}
                placeholder="CSE"
                className="mt-1 w-full px-3 py-2 text-sm uppercase border border-slate-200 rounded-md"
              />
              <datalist id="late-dept-list">
                {existingDepts.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Student Name (optional)</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Subject (optional)</span>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </label>
          </div>

          {isDuplicate && (
            <p className="text-xs text-red-700 font-medium">
              That roll number is already seated or in the roster.
            </p>
          )}

          <div className={`p-3 rounded-md border text-xs ${
            previewBench
              ? 'bg-blue-50/70 border-blue-200 text-blue-950'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}>
            {previewBench ? (
              <p>
                Next valid bench:{' '}
                <strong className="font-mono">
                  {previewBench.room.name} · {previewBench.seatCode}
                </strong>{' '}
                (Row {previewBench.row + 1}, Col {previewBench.col + 1} ·{' '}
                {previewBench.orthoConflicts === 0
                  ? 'no same-dept neighbors'
                  : `${previewBench.orthoConflicts} same-dept neighbor`}
                )
              </p>
            ) : (
              <p>No empty benches available in the current rooms. Add a room first.</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!rollNo.trim() || isDuplicate || !previewBench}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              Seat Late Student
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
