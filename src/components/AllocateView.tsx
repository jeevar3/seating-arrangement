import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  FolderOpen,
  Plus,
  Save,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import {
  LIMITS,
  type AllocationStrategy,
  type ConflictPair,
  type ExamSessionDraft,
  type ExamSessionRecord,
  type FacultyMember,
  type Room,
  type Student,
} from '../types';
import {
  buildDeptThemeMap,
  buildStudentsFromRollRange,
  computeCountFromRolls,
  computeEndRollNo,
  generateSafeId,
  getDeptTheme,
  parseCsvStudents,
  parseQuickFacultyList,
} from '../lib/allocator';

const STANDARD_DEPARTMENTS = [
  'CSE',
  'ECE',
  'EEE',
  'IT',
  'MECH',
  'CIVIL',
  'AI&DS',
  'AI&ML',
  'CSBS',
  'BME',
];

const DEPT_PREFIX_HINTS: Record<string, string> = {
  CSE: '24CS001',
  ECE: '24EC001',
  EEE: '24EE001',
  IT: '24IT001',
  MECH: '24ME001',
  CIVIL: '24CE001',
  'AI&DS': '24AD001',
  'AI&ML': '24AM001',
  CSBS: '24CB001',
  BME: '24BM001',
};

interface DeptBatch {
  department: string;
  count: number;
  startRoll: string;
  endRoll: string;
  subject: string;
}

interface AllocateViewProps {
  draft: ExamSessionDraft;
  faculty: FacultyMember[];
  onUpdateDraft: (updater: (prev: ExamSessionDraft) => ExamSessionDraft) => void;
  onGenerateArrangement: (studentsOverride: Student[], roomsOverride: Room[], autoAssignFaculty: boolean) => void;
  onAddQuickFaculty: (entries: Array<{ name: string; department: string }>) => Promise<void>;
  onUploadCsvToCloud?: (file: File) => Promise<void>;
  onSaveSession: () => Promise<void>;
  onLoadCloudSession: (record: ExamSessionRecord) => void;
  onDeleteCloudSession: (sessionId: string) => Promise<void>;
  onOpenLateStudent: () => void;
  savedSessions: ExamSessionRecord[];
  conflicts: ConflictPair[];
  unseatedCount: number;
  isSignedIn: boolean;
  isSavingSession: boolean;
  notify: (message: string, tone?: 'ok' | 'warn' | 'err') => void;
}

function deriveInitialBatches(students: Student[]): DeptBatch[] {
  const map = new Map<string, Student[]>();
  for (const s of students) {
    const dept = s.department.trim().toUpperCase();
    const list = map.get(dept) ?? [];
    list.push(s);
    map.set(dept, list);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dept, list]) => {
      const sorted = [...list].sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
      const startRoll = sorted[0]?.rollNo ?? DEPT_PREFIX_HINTS[dept] ?? `24${dept.slice(0, 2)}001`;
      const endRoll = sorted[sorted.length - 1]?.rollNo ?? computeEndRollNo(startRoll, sorted.length);
      return {
        department: dept,
        count: sorted.length,
        startRoll,
        endRoll,
        subject: sorted[0]?.subject ?? dept,
      };
    });
}

export function AllocateView({
  draft,
  faculty,
  onUpdateDraft,
  onGenerateArrangement,
  onAddQuickFaculty,
  onUploadCsvToCloud,
  onSaveSession,
  onLoadCloudSession,
  onDeleteCloudSession,
  onOpenLateStudent,
  savedSessions,
  conflicts,
  unseatedCount,
  isSignedIn,
  isSavingSession,
  notify,
}: AllocateViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [batches, setBatches] = useState<DeptBatch[]>(() => deriveInitialBatches(draft.students));
  const [customDept, setCustomDept] = useState('');
  const [roomCountInput, setRoomCountInput] = useState<number>(Math.max(1, draft.rooms.length));
  const [quickFacultyText, setQuickFacultyText] = useState('');
  const [autoAssignInvig, setAutoAssignInvig] = useState(true);
  const [showSaved, setShowSaved] = useState(false);
  const [showCsvPanel, setShowCsvPanel] = useState(false);

  // Sync batches & room count when switching sessions
  useEffect(() => {
    setBatches(deriveInitialBatches(draft.students));
    setRoomCountInput(Math.max(1, draft.rooms.length));
  }, [draft.id]);

  const allDeptOptions = useMemo(() => {
    const set = new Set<string>(STANDARD_DEPARTMENTS);
    batches.forEach((b) => set.add(b.department));
    return Array.from(set);
  }, [batches]);

  const deptThemes = useMemo(
    () => buildDeptThemeMap(allDeptOptions),
    [allDeptOptions]
  );

  const selectedDeptSet = useMemo(
    () => new Set(batches.map((b) => b.department)),
    [batches]
  );

  const totalStudentsFromBatches = useMemo(
    () => batches.reduce((sum, b) => sum + Math.max(0, b.count), 0),
    [batches]
  );

  const totalBenchCapacity = useMemo(
    () => draft.rooms.reduce((sum, r) => sum + Math.max(0, r.rows * r.cols), 0),
    [draft.rooms]
  );

  const toggleDepartment = (deptRaw: string) => {
    const dept = deptRaw.trim().toUpperCase().slice(0, LIMITS.MAX_DEPT_LEN);
    if (!dept) return;
    setBatches((prev) => {
      if (prev.some((b) => b.department === dept)) {
        return prev.filter((b) => b.department !== dept);
      }
      const startRoll = DEPT_PREFIX_HINTS[dept] ?? `24${dept.replace(/[^A-Z]/g, '').slice(0, 2) || 'ST'}001`;
      const defaultCount = 20;
      return [
        ...prev,
        {
          department: dept,
          count: defaultCount,
          startRoll,
          endRoll: computeEndRollNo(startRoll, defaultCount),
          subject: '',
        },
      ];
    });
  };

  const handleAddCustomDept = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = customDept.trim().toUpperCase().slice(0, LIMITS.MAX_DEPT_LEN);
    if (!clean) return;
    if (!selectedDeptSet.has(clean)) {
      toggleDepartment(clean);
    }
    setCustomDept('');
  };

  const updateBatchCount = (dept: string, nextCountRaw: number) => {
    const count = Math.max(1, Math.min(LIMITS.MAX_STUDENTS, Math.floor(nextCountRaw) || 1));
    setBatches((prev) =>
      prev.map((b) => {
        if (b.department !== dept) return b;
        const computedEnd = computeEndRollNo(b.startRoll, count);
        return {
          ...b,
          count,
          endRoll: computedEnd || b.endRoll,
        };
      })
    );
  };

  const updateBatchStart = (dept: string, nextStart: string) => {
    const startRoll = nextStart.toUpperCase().slice(0, 32);
    setBatches((prev) =>
      prev.map((b) => {
        if (b.department !== dept) return b;
        const computedEnd = computeEndRollNo(startRoll, b.count);
        return {
          ...b,
          startRoll,
          endRoll: computedEnd || b.endRoll,
        };
      })
    );
  };

  const updateBatchEnd = (dept: string, nextEnd: string) => {
    const endRoll = nextEnd.toUpperCase().slice(0, 32);
    setBatches((prev) =>
      prev.map((b) => {
        if (b.department !== dept) return b;
        const computedCount = computeCountFromRolls(b.startRoll, endRoll);
        return {
          ...b,
          endRoll,
          count: computedCount !== null ? computedCount : b.count,
        };
      })
    );
  };

  const updateBatchSubject = (dept: string, subject: string) => {
    setBatches((prev) =>
      prev.map((b) => (b.department === dept ? { ...b, subject: subject.slice(0, 64) } : b))
    );
  };

  const handleRoomCountChange = (rawCount: number) => {
    const count = Math.max(1, Math.min(LIMITS.MAX_ROOMS, Math.floor(rawCount) || 1));
    setRoomCountInput(count);
    onUpdateDraft((prev) => {
      const nextRooms = [...prev.rooms];
      if (count > nextRooms.length) {
        for (let i = nextRooms.length; i < count; i++) {
          nextRooms.push({
            id: generateSafeId(`room_${i}`),
            name: `LH-${101 + i}`,
            building: 'Main Block',
            floor: '1st Floor',
            rows: 5,
            cols: 6,
            invigilatorsNeeded: 2,
          });
        }
      } else if (count < nextRooms.length) {
        nextRooms.length = count;
      }
      return { ...prev, rooms: nextRooms };
    });
  };

  const updateRoomField = (
    roomId: string,
    field: 'name' | 'floor' | 'rows' | 'cols' | 'invigilatorsNeeded',
    value: string | number
  ) => {
    onUpdateDraft((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) => {
        if (r.id !== roomId) return r;
        if (field === 'name') return { ...r, name: String(value).slice(0, 60) };
        if (field === 'floor') return { ...r, floor: String(value).slice(0, 40) };
        const max = field === 'invigilatorsNeeded' ? 2 : 20;
        const num = Math.max(1, Math.min(max, Math.floor(Number(value)) || 1));
        return { ...r, [field]: num };
      }),
    }));
  };

  const handleQuickFacultySubmit = async () => {
    const parsed = parseQuickFacultyList(quickFacultyText);
    if (parsed.length === 0) {
      notify('Enter at least one faculty name (one per line or comma-separated).', 'warn');
      return;
    }
    await onAddQuickFaculty(parsed);
    setQuickFacultyText('');
  };

  const handleCsvUpload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > LIMITS.MAX_CSV_BYTES) {
      notify('CSV file must be 2 MB or smaller.', 'err');
      return;
    }
    const text = await file.text();
    const { students } = parseCsvStudents(text);
    if (students.length === 0) {
      notify('No valid student rows found in CSV.', 'warn');
      return;
    }
    setBatches(deriveInitialBatches(students));
    onUpdateDraft((prev) => ({ ...prev, students, allocations: [] }));
    if (isSignedIn && onUploadCsvToCloud) {
      try {
        await onUploadCsvToCloud(file);
        notify(`Imported ${students.length} students from CSV and saved backup to cloud.`);
      } catch {
        notify(`Imported ${students.length} students locally.`);
      }
    } else {
      notify(`Imported ${students.length} students from CSV.`);
    }
    setShowCsvPanel(false);
  };

  const handleStartProcessing = (e: React.FormEvent) => {
    e.preventDefault();
    if (batches.length === 0) {
      notify('Step 1: Select at least one department first.', 'warn');
      return;
    }
    for (const b of batches) {
      if (!b.startRoll.trim() || !b.endRoll.trim()) {
        notify(`Enter Start and End roll numbers for ${b.department}.`, 'warn');
        return;
      }
    }
    if (draft.rooms.length === 0) {
      notify('Step 2: Enter at least one available room.', 'warn');
      return;
    }
    for (const r of draft.rooms) {
      if (!r.name.trim()) {
        notify('Please enter a room number for every available room.', 'warn');
        return;
      }
    }

    const builtStudents: Student[] = [];
    const seenRolls = new Set<string>();
    for (const b of batches) {
      const rangeList = buildStudentsFromRollRange(b.startRoll, b.endRoll, b.department, b.subject);
      for (const s of rangeList) {
        if (!seenRolls.has(s.rollNo)) {
          seenRolls.add(s.rollNo);
          builtStudents.push(s);
        }
        if (builtStudents.length >= LIMITS.MAX_STUDENTS) break;
      }
    }

    if (builtStudents.length === 0) {
      notify('Could not generate student roll numbers. Check your Start and End values (e.g., 24CS001 to 24CS030).', 'warn');
      return;
    }

    onGenerateArrangement(builtStudents, draft.rooms, autoAssignInvig);
  };

  const capacityShortfall = Math.max(0, totalStudentsFromBatches - totalBenchCapacity);

  return (
    <form onSubmit={handleStartProcessing} className="space-y-8">
      {/* Header & Session Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-slate-500">
            1 Bench Per Person <span aria-hidden="true">·</span> {draft.date} <span aria-hidden="true">·</span> {draft.sessionType}
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Quick Exam Seating Setup
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Select departments, enter student counts &amp; roll number ranges, specify available rooms, and generate the seating arrangement with a shareable QR code.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {draft.allocations.length > 0 && (
            <button
              type="button"
              onClick={onOpenLateStudent}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              Add Late Student
            </button>
          )}
          {isSignedIn && (
            <button
              type="button"
              onClick={() => setShowSaved((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <FolderOpen className="w-4 h-4" />
              Cloud ({savedSessions.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => void onSaveSession()}
            disabled={isSavingSession}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            {isSavingSession ? 'Saving...' : isSignedIn ? 'Save Cloud' : 'Save'}
          </button>
        </div>
      </div>

      {/* Saved Cloud Sessions */}
      {showSaved && isSignedIn && (
        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">Saved Cloud Sessions</h2>
            <button type="button" onClick={() => setShowSaved(false)} className="text-xs text-slate-500 hover:text-slate-900">
              Close
            </button>
          </div>
          {savedSessions.length === 0 ? (
            <p className="py-4 text-sm text-slate-500">No cloud sessions saved yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {savedSessions.map((sess) => (
                <div key={sess.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{sess.title}</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {sess.date} · {sess.sessionType} · {sess.rooms.length} rooms · {sess.students.length} students
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onLoadCloudSession(sess);
                        setShowSaved(false);
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 rounded-md hover:bg-blue-100"
                    >
                      Load
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteCloudSession(sess.id)}
                      className="p-1.5 text-slate-400 hover:text-red-700"
                      aria-label={`Delete ${sess.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Session Info Row */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
          <label className="sm:col-span-5">
            <span className="text-xs font-medium text-slate-600">Exam Name</span>
            <input
              type="text"
              maxLength={LIMITS.MAX_TITLE_LEN}
              value={draft.title}
              onChange={(e) => onUpdateDraft((p) => ({ ...p, title: e.target.value }))}
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              placeholder="e.g., Internal Assessment I"
            />
          </label>
          <label className="sm:col-span-3">
            <span className="text-xs font-medium text-slate-600">Date</span>
            <input
              type="date"
              value={draft.date}
              onChange={(e) => onUpdateDraft((p) => ({ ...p, date: e.target.value }))}
              className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
            />
          </label>
          <div className="sm:col-span-2">
            <span className="text-xs font-medium text-slate-600">Session</span>
            <div className="mt-1 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
              {(['FN', 'AN'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() =>
                    onUpdateDraft((p) => ({
                      ...p,
                      sessionType: s,
                      timeSlot: s === 'FN' ? '09:30 AM – 12:30 PM' : '01:30 PM – 04:30 PM',
                    }))
                  }
                  className={`py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                    draft.sessionType === s ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <label className="sm:col-span-2">
            <span className="text-xs font-medium text-slate-600">Pattern</span>
            <select
              value={draft.strategy}
              onChange={(e) =>
                onUpdateDraft((p) => ({ ...p, strategy: e.target.value as AllocationStrategy }))
              }
              className="mt-1 w-full px-2.5 py-2 text-sm border border-slate-200 rounded-md bg-white"
            >
              <option value="zigzag">Zigzag Mix</option>
              <option value="column">Column Mix</option>
              <option value="row">Row Mix</option>
            </select>
          </label>
        </div>
      </section>

      {/* STEP 1: SELECT DEPARTMENTS */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">1. Select Departments</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tap every department writing this exam session. For each selected department, enter student count and roll number range.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCsvPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            {showCsvPanel ? 'Hide CSV Upload' : 'Or import CSV'}
          </button>
        </div>

        {showCsvPanel && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              Upload a CSV with columns <span className="font-mono">rollNo, name, department, subject</span> (max 2 MB).
            </p>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv,text/plain"
                className="hidden"
                onChange={(e) => {
                  void handleCsvUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap"
              >
                Choose CSV File
              </button>
            </div>
          </div>
        )}

        {/* Department Toggle Grid */}
        <div className="flex flex-wrap gap-2">
          {allDeptOptions.map((dept) => {
            const active = selectedDeptSet.has(dept);
            const theme = getDeptTheme(deptThemes, dept);
            return (
              <button
                key={dept}
                type="button"
                onClick={() => toggleDepartment(dept)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-md border whitespace-nowrap ${
                  active
                    ? 'bg-blue-800 text-white border-blue-800'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {active ? (
                  <Check className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: theme.swatch }}
                    aria-hidden="true"
                  />
                )}
                {dept}
              </button>
            );
          })}

          <div className="inline-flex items-center gap-1.5 ml-1">
            <input
              type="text"
              value={customDept}
              onChange={(e) => setCustomDept(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomDept(e);
                }
              }}
              placeholder="Other dept..."
              className="w-28 px-2.5 py-2 text-xs uppercase border border-slate-200 rounded-md"
            />
            <button
              type="button"
              onClick={handleAddCustomDept}
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
        </div>

        {/* Per-Department Inputs: Count, Start Roll, End Roll */}
        {batches.length === 0 ? (
          <div className="py-6 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-md">
            Select one or more departments above to enter student count and roll number range.
          </div>
        ) : (
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <div className="hidden md:grid grid-cols-12 gap-3 text-xs font-medium text-slate-500 px-1">
              <span className="col-span-2">Department</span>
              <span className="col-span-2">No. of Students</span>
              <span className="col-span-3">Roll No Start</span>
              <span className="col-span-3">Roll No End</span>
              <span className="col-span-1">Subject</span>
              <span className="col-span-1 text-right">Remove</span>
            </div>
            {batches.map((batch) => {
              const theme = getDeptTheme(deptThemes, batch.department);
              return (
                <div
                  key={batch.department}
                  className="grid grid-cols-2 md:grid-cols-12 gap-3 items-center py-2.5 px-3 bg-slate-50/70 border border-slate-200 rounded-md"
                >
                  <div className="col-span-2 md:col-span-2 flex items-center gap-2 font-semibold text-sm text-slate-900">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: theme.swatch }}
                      aria-hidden="true"
                    />
                    {batch.department}
                  </div>
                  <label className="col-span-1 md:col-span-2">
                    <span className="md:hidden text-[11px] font-medium text-slate-500">Students</span>
                    <input
                      type="number"
                      min={1}
                      max={LIMITS.MAX_STUDENTS}
                      value={batch.count}
                      onChange={(e) => updateBatchCount(batch.department, Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded"
                    />
                  </label>
                  <label className="col-span-1 md:col-span-3">
                    <span className="md:hidden text-[11px] font-medium text-slate-500">Start Roll</span>
                    <input
                      type="text"
                      value={batch.startRoll}
                      onChange={(e) => updateBatchStart(batch.department, e.target.value)}
                      placeholder="24CS001"
                      className="w-full px-2.5 py-1.5 text-sm font-mono uppercase bg-white border border-slate-200 rounded"
                    />
                  </label>
                  <label className="col-span-1 md:col-span-3">
                    <span className="md:hidden text-[11px] font-medium text-slate-500">End Roll</span>
                    <input
                      type="text"
                      value={batch.endRoll}
                      onChange={(e) => updateBatchEnd(batch.department, e.target.value)}
                      placeholder="24CS030"
                      className="w-full px-2.5 py-1.5 text-sm font-mono uppercase bg-white border border-slate-200 rounded"
                    />
                  </label>
                  <label className="col-span-1 md:col-span-1">
                    <span className="md:hidden text-[11px] font-medium text-slate-500">Subject</span>
                    <input
                      type="text"
                      value={batch.subject}
                      onChange={(e) => updateBatchSubject(batch.department, e.target.value)}
                      placeholder="Opt."
                      className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded"
                    />
                  </label>
                  <div className="col-span-2 md:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => toggleDepartment(batch.department)}
                      className="p-1.5 text-slate-400 hover:text-red-700"
                      aria-label={`Remove ${batch.department}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
            <p className="text-xs text-slate-600 pt-1 tabular-nums">
              Total selected: <strong className="font-mono text-slate-900">{totalStudentsFromBatches}</strong> students across{' '}
              <strong className="font-mono text-slate-900">{batches.length}</strong> departments.
            </p>
          </div>
        )}
      </section>

      {/* STEP 2: AVAILABLE ROOMS & ROOM NUMBERS */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">2. Available Rooms &amp; Room Numbers</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter how many rooms are available, then fill each room number and bench layout (1 student per bench).
            </p>
          </div>
          <label className="flex items-center gap-2.5 shrink-0">
            <span className="text-xs font-medium text-slate-700 whitespace-nowrap">How many rooms?</span>
            <input
              type="number"
              min={1}
              max={LIMITS.MAX_ROOMS}
              value={roomCountInput}
              onChange={(e) => handleRoomCountChange(Number(e.target.value))}
              className="w-20 px-3 py-2 text-sm font-mono tabular-nums font-semibold border border-slate-300 rounded-md text-center"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {draft.rooms.map((room, index) => {
            const benches = room.rows * room.cols;
            return (
              <div key={room.id} className="p-4 bg-slate-50/70 border border-slate-200 rounded-md space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">Room {index + 1}</span>
                  <span className="text-xs font-mono tabular-nums text-slate-600">{benches} benches</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="col-span-2">
                    <span className="text-[11px] font-medium text-slate-600">Room No / Hall Name</span>
                    <input
                      type="text"
                      value={room.name}
                      onChange={(e) => updateRoomField(room.id, 'name', e.target.value)}
                      placeholder={`LH-${101 + index}`}
                      className="mt-0.5 w-full px-2.5 py-1.5 text-sm font-mono font-medium bg-white border border-slate-200 rounded"
                    />
                  </label>
                  <label>
                    <span className="text-[11px] font-medium text-slate-600">Rows</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={room.rows}
                      onChange={(e) => updateRoomField(room.id, 'rows', Number(e.target.value))}
                      className="mt-0.5 w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded"
                    />
                  </label>
                  <label>
                    <span className="text-[11px] font-medium text-slate-600">Cols</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={room.cols}
                      onChange={(e) => updateRoomField(room.id, 'cols', Number(e.target.value))}
                      className="mt-0.5 w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded"
                    />
                  </label>
                  <label>
                    <span className="text-[11px] font-medium text-slate-600">Floor</span>
                    <input
                      type="text"
                      value={room.floor}
                      onChange={(e) => updateRoomField(room.id, 'floor', e.target.value)}
                      className="mt-0.5 w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded"
                    />
                  </label>
                  <label>
                    <span className="text-[11px] font-medium text-slate-600">Invigilators</span>
                    <select
                      value={Math.min(2, Math.max(1, room.invigilatorsNeeded))}
                      onChange={(e) => updateRoomField(room.id, 'invigilatorsNeeded', Number(e.target.value))}
                      className="mt-0.5 w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded"
                    >
                      <option value={1}>1 / room</option>
                      <option value={2}>2 / room</option>
                    </select>
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        <p className={`text-xs tabular-nums ${capacityShortfall > 0 ? 'text-amber-800 font-medium' : 'text-slate-600'}`}>
          Total bench capacity: <strong className="font-mono">{totalBenchCapacity}</strong> seats for{' '}
          <strong className="font-mono">{totalStudentsFromBatches}</strong> students
          {capacityShortfall > 0
            ? ` — add ${capacityShortfall} more benches or increase room count.`
            : ' — enough capacity for 1 bench per student.'}
        </p>
      </section>

      {/* STEP 3: QUICK FACULTY LIST FOR INVIGILATORS */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">3. Quick Faculty List (Invigilators)</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Auto-assign 1–2 invigilators per room and print their names directly on door attendance sheets.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={autoAssignInvig}
              onChange={(e) => setAutoAssignInvig(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-800"
            />
            Auto-assign 1–2 per room on generate
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={quickFacultyText}
            onChange={(e) => setQuickFacultyText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleQuickFacultySubmit();
              }
            }}
            placeholder="Quick add: Dr. Kumar (MATHS), Prof. Priya (PHYSICS)..."
            className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-md"
          />
          <button
            type="button"
            onClick={() => void handleQuickFacultySubmit()}
            className="px-4 py-2 text-sm font-medium text-slate-800 bg-slate-100 rounded-md hover:bg-slate-200 whitespace-nowrap"
          >
            Add to List
          </button>
        </div>

        <p className="text-xs text-slate-500">
          Ready: <strong className="font-mono text-slate-800">{faculty.length}</strong> faculty members
          {faculty.length > 0 && (
            <>
              {' '}
              — {faculty.slice(0, 6).map((f) => f.name).join(', ')}
              {faculty.length > 6 ? ` +${faculty.length - 6} more` : ''}
            </>
          )}
        </p>
      </section>

      {/* Final Action Bar */}
      <div className="bg-slate-900 text-white rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-base font-semibold">
            Ready to arrange {totalStudentsFromBatches} students in {draft.rooms.length} rooms
          </p>
          <p className="text-xs text-slate-300 mt-0.5 tabular-nums">
            1 bench per student · Anti-cheating {draft.strategy} interleaving · Instant QR code &amp; link generated
            {draft.allocations.length > 0 && (
              <>
                {' '}
                · Last run: {draft.allocations.length} seated, {conflicts.length} adjacencies
                {unseatedCount > 0 ? `, ${unseatedCount} unseated` : ''}
              </>
            )}
          </p>
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold bg-white text-slate-900 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
        >
          Generate Seating Arrangement
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </form>
  );
}
