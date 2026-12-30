import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { LogOut } from 'lucide-react';
import type {
  AppTab,
  ExamSessionDraft,
  ExamSessionRecord,
  FacultyMember,
  PublishedPlan,
  Room,
  SeatAllocation,
  SessionType,
  Student,
  UploadRecord,
} from './types';
import {
  allocateSeats,
  autoAssignInvigilators,
  buildSeatCode,
  detectConflicts,
  findNearestValidEmptyBench,
  generateSafeId,
  generateShareCode,
} from './lib/allocator';
import {
  auth,
  isQuotaError,
  resendVerificationEmail,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  checkIsAdmin,
  deleteExamSession,
  deleteFacultyMember,
  deletePublishedPlan,
  ensureUserProfile,
  listExamSessions,
  listFaculty,
  listMyPublishedPlans,
  listUploads,
  publishPlan,
  saveExamSession,
  saveFacultyMember,
  togglePublishedPlanActive,
} from './lib/firestoreService';
import { deleteStaffUpload, uploadStaffFile } from './lib/storageService';
import { clearLocalAdminSession, getLocalAdminSession } from './lib/adminCodeAuth';
import { createSampleDraft, SAMPLE_FACULTY } from './lib/sampleData';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthModal } from './components/AuthModal';
import { AdminPanel } from './components/AdminPanel';
import { PortalLoginPage } from './components/PortalLoginPage';
import { SessionSwitcherBar } from './components/SessionSwitcherBar';
import { LateStudentModal } from './components/LateStudentModal';
import { AllocateView } from './components/AllocateView';
import { RoomMapView } from './components/RoomMapView';
import { InvigilatorsView } from './components/InvigilatorsView';
import { PrintAndQrView } from './components/PrintAndQrView';
import { StudentLookupView } from './components/StudentLookupView';

const SESSIONS_STORAGE_KEY = 'seatflow_sessions_v2';
const ACTIVE_SESSION_KEY = 'seatflow_active_session_v2';
const FACULTY_STORAGE_KEY = 'seatflow_faculty_v1';

function createInitialSessions(): ExamSessionDraft[] {
  const fnSample = createSampleDraft();
  const res = allocateSeats(fnSample.rooms, fnSample.students, fnSample.strategy);
  fnSample.allocations = res.allocations;
  fnSample.invigilatorAssignments = autoAssignInvigilators(fnSample.rooms, SAMPLE_FACULTY, res.allocations);

  const anSample: ExamSessionDraft = {
    id: 'session_sample_an',
    title: 'Afternoon Session — Cycle II',
    sessionType: 'AN',
    date: new Date().toISOString().slice(0, 10),
    timeSlot: '01:30 PM – 04:30 PM',
    institution: fnSample.institution,
    strategy: 'zigzag',
    rooms: [
      { id: 'room_an_1', name: 'LH-201', building: 'Main Block', floor: '2nd Floor', rows: 5, cols: 6, invigilatorsNeeded: 2 },
      { id: 'room_an_2', name: 'LH-202', building: 'Main Block', floor: '2nd Floor', rows: 5, cols: 6, invigilatorsNeeded: 2 },
    ],
    students: [],
    allocations: [],
    invigilatorAssignments: {},
    shareCode: generateShareCode(),
    hideNames: false,
    updatedAtIso: new Date().toISOString(),
  };

  return [fnSample, anSample];
}

function loadInitialSessions(): ExamSessionDraft[] {
  try {
    const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ExamSessionDraft[];
      if (Array.isArray(parsed) && parsed.length > 0 && Array.isArray(parsed[0].rooms)) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt localStorage
  }
  return createInitialSessions();
}

function loadInitialFaculty(): FacultyMember[] {
  try {
    const raw = localStorage.getItem(FACULTY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as FacultyMember[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return SAMPLE_FACULTY;
}

function formatErrorMessage(error: unknown): string {
  if (isQuotaError(error)) {
    return 'Daily cloud quota reached. Changes remain saved locally and quota resets at midnight Pacific.';
  }
  if (error instanceof Error) {
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed?.error) return parsed.error;
    } catch {
      return error.message;
    }
    return error.message;
  }
  return 'Operation failed. Please try again.';
}

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: 'allocate', label: 'Setup' },
  { id: 'rooms', label: 'Room Maps' },
  { id: 'invigilators', label: 'Invigilators' },
  { id: 'print', label: 'Print & QR' },
  { id: 'lookup', label: 'Student Lookup' },
];

function SeatFlowApp() {
  const initialPlanParam = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('plan')?.trim() || '';
  }, []);

  const [tab, setTab] = useState<AppTab>(initialPlanParam ? 'lookup' : 'allocate');
  const [localAdminName, setLocalAdminName] = useState<string | null>(() => getLocalAdminSession()?.name ?? null);
  const [showPortal, setShowPortal] = useState<boolean>(
    !initialPlanParam && !getLocalAdminSession()
  );
  const [sessions, setSessions] = useState<ExamSessionDraft[]>(() => loadInitialSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(ACTIVE_SESSION_KEY);
      if (saved) return saved;
    } catch {
      // ignore
    }
    return '';
  });
  const [faculty, setFaculty] = useState<FacultyMember[]>(() => loadInitialFaculty());
  const [lateModalOpen, setLateModalOpen] = useState(false);
  const [highlightedRollNo, setHighlightedRollNo] = useState<string>('');

  // Firebase Auth & Cloud State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isCloudLoading, setIsCloudLoading] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [sendingVerification, setSendingVerification] = useState(false);
  const [savedSessions, setSavedSessions] = useState<ExamSessionRecord[]>([]);
  const [publishedPlans, setPublishedPlans] = useState<PublishedPlan[]>([]);
  const [uploads, setUploads] = useState<UploadRecord[]>([]);
  const [isSavingSession, setIsSavingSession] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [lookupShareCode, setLookupShareCode] = useState(initialPlanParam);

  const hydratedUidRef = useRef<string | null>(null);
  const lastSyncedSnapshotRef = useRef<string>('');

  // Toast notice
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'warn' | 'err' } | null>(null);

  const notify = useCallback((message: string, tone: 'ok' | 'warn' | 'err' = 'ok') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const draft = useMemo(() => {
    return sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  }, [sessions, activeSessionId]);

  const updateActiveDraft = useCallback(
    (updater: (prev: ExamSessionDraft) => ExamSessionDraft) => {
      setSessions((prevList) => {
        const targetId = prevList.some((s) => s.id === activeSessionId)
          ? activeSessionId
          : prevList[0]?.id;
        return prevList.map((s) => (s.id === targetId ? updater(s) : s));
      });
    },
    [activeSessionId]
  );

  // Persist local sessions & faculty
  useEffect(() => {
    try {
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
    } catch {
      // ignore storage quota errors
    }
  }, [sessions]);

  useEffect(() => {
    if (!draft?.id) return;
    try {
      localStorage.setItem(ACTIVE_SESSION_KEY, draft.id);
    } catch {
      // ignore
    }
  }, [draft?.id]);

  useEffect(() => {
    if (user) return;
    try {
      localStorage.setItem(FACULTY_STORAGE_KEY, JSON.stringify(faculty));
    } catch {
      // ignore
    }
  }, [faculty, user]);

  // Startup Firestore connectivity test + Auth listener
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && !initialPlanParam) {
        setShowPortal(false);
      }
    });
    return unsub;
  }, [initialPlanParam]);

  // Load cloud records when signed in (never seeds dummy data to Firestore)
  useEffect(() => {
    if (!authReady || !user) {
      hydratedUidRef.current = null;
      lastSyncedSnapshotRef.current = '';
      setIsAdmin(false);
      setIsCloudLoading(false);
      setSyncStatus('idle');
      setSavedSessions([]);
      setPublishedPlans([]);
      setUploads([]);
      setTab((prev) => (prev === 'admin' ? 'allocate' : prev));
      return;
    }

    let cancelled = false;
    setIsCloudLoading(true);
    setSyncStatus('idle');

    const hydrate = async () => {
      try {
        await ensureUserProfile(user);
        const [adminFlag, cloudSessions, cloudFaculty, cloudPlans, cloudUploads] = await Promise.all([
          checkIsAdmin(user),
          listExamSessions(user.uid),
          listFaculty(user.uid),
          listMyPublishedPlans(user.uid),
          listUploads(user.uid),
        ]);
        if (cancelled) return;

        setIsAdmin(adminFlag);
        setSavedSessions(cloudSessions);
        setPublishedPlans(cloudPlans);
        setUploads(cloudUploads);

        if (cloudFaculty.length > 0) {
          setFaculty(cloudFaculty);
        }

        if (cloudSessions.length > 0) {
          const mapped: ExamSessionDraft[] = cloudSessions.map((record) => ({
            id: record.id,
            title: record.title,
            sessionType: record.sessionType,
            date: record.date,
            timeSlot: record.timeSlot,
            institution: record.institution,
            strategy: record.strategy,
            rooms: record.rooms,
            students: record.students,
            allocations: record.allocations,
            invigilatorAssignments: record.invigilatorAssignments,
            shareCode: record.shareCode || generateShareCode(),
            hideNames: false,
            updatedAtIso: new Date().toISOString(),
          }));
          setSessions(mapped);
          const preferred = mapped.find((s) => s.id === activeSessionId) ?? mapped[0];
          setActiveSessionId(preferred.id);
          const { updatedAtIso: _u, ...snapPayload } = preferred;
          void _u;
          lastSyncedSnapshotRef.current = JSON.stringify(snapPayload);
        } else {
          // Keep current draft purely local until the user creates/edits data
          const current = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
          if (current) {
            const { updatedAtIso: _u, ...snapPayload } = current;
            void _u;
            lastSyncedSnapshotRef.current = JSON.stringify(snapPayload);
          }
        }

        hydratedUidRef.current = user.uid;
      } catch (error) {
        if (!cancelled) {
          notify(formatErrorMessage(error), 'warn');
        }
      } finally {
        if (!cancelled) {
          setIsCloudLoading(false);
        }
      }
    };
    void hydrate();
    return () => {
      cancelled = true;
    };
    // Intentionally keyed on authReady & user only to avoid re-hydrating on every draft change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, notify]);

  // Debounced auto-sync active session to Firestore (skips no-op writes & waits for hydration)
  useEffect(() => {
    if (!authReady || !user || isCloudLoading || hydratedUidRef.current !== user.uid || !draft) {
      return;
    }
    const { updatedAtIso: _u, ...snapPayload } = draft;
    void _u;
    const serialized = JSON.stringify(snapPayload);
    if (serialized === lastSyncedSnapshotRef.current) {
      return;
    }

    const timer = setTimeout(() => {
      setSyncStatus('saving');
      void saveExamSession(user.uid, draft)
        .then((savedId) => {
          lastSyncedSnapshotRef.current = serialized;
          setSyncStatus('saved');
          setSavedSessions((prev) => {
            const nextRec: ExamSessionRecord = {
              id: savedId,
              ownerId: user.uid,
              title: draft.title,
              sessionType: draft.sessionType,
              date: draft.date,
              timeSlot: draft.timeSlot,
              institution: draft.institution,
              strategy: draft.strategy,
              rooms: draft.rooms,
              students: draft.students,
              allocations: draft.allocations,
              invigilatorAssignments: draft.invigilatorAssignments,
              shareCode: draft.shareCode,
            };
            const exists = prev.some((s) => s.id === savedId);
            return exists ? prev.map((s) => (s.id === savedId ? nextRec : s)) : [nextRec, ...prev];
          });
        })
        .catch((error) => {
          setSyncStatus('error');
          if (isQuotaError(error)) {
            notify(formatErrorMessage(error), 'warn');
          }
        });
    }, 1500);

    return () => clearTimeout(timer);
  }, [authReady, user, isCloudLoading, draft, notify]);

  const conflicts = useMemo(
    () => detectConflicts(draft.rooms, draft.allocations),
    [draft.rooms, draft.allocations]
  );

  const unseatedCount = useMemo(() => {
    const seatedIds = new Set(draft.allocations.map((a) => a.studentId));
    return draft.students.filter((s) => !seatedIds.has(s.id)).length;
  }, [draft.students, draft.allocations]);

  const handleOpenAuth = () => {
    setAuthModalOpen(true);
  };

  const handleResendVerification = async () => {
    setSendingVerification(true);
    try {
      await resendVerificationEmail();
      notify('Verification email sent. Check your inbox and refresh once verified.');
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    } finally {
      setSendingVerification(false);
    }
  };

  const handleSignOut = async () => {
    try {
      clearLocalAdminSession();
      setLocalAdminName(null);
      if (user) {
        await signOutUser();
      }
      setFaculty(loadInitialFaculty());
      setShowPortal(true);
      notify('Signed out.');
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    }
  };

  const handleCreateSession = (type: SessionType) => {
    const countOfType = sessions.filter((s) => s.sessionType === type).length + 1;
    const next: ExamSessionDraft = {
      id: generateSafeId(`session_${type.toLowerCase()}`),
      title: `Exam Session ${countOfType}`,
      sessionType: type,
      date: draft.date,
      timeSlot: type === 'FN' ? '09:30 AM – 12:30 PM' : '01:30 PM – 04:30 PM',
      institution: draft.institution,
      strategy: draft.strategy,
      rooms: draft.rooms.map((r, i) => ({
        ...r,
        id: generateSafeId(`room_${i}`),
      })),
      students: [],
      allocations: [],
      invigilatorAssignments: {},
      shareCode: generateShareCode(),
      hideNames: draft.hideNames,
      updatedAtIso: new Date().toISOString(),
    };
    setSessions((prev) => [...prev, next]);
    setActiveSessionId(next.id);
    setTab('allocate');
    setHighlightedRollNo('');
    notify(`Created new ${type} session.`);
  };

  const handleDeleteLocalSession = (sessionId: string) => {
    if (sessions.length <= 1) return;
    const remaining = sessions.filter((s) => s.id !== sessionId);
    setSessions(remaining);
    if (activeSessionId === sessionId || draft.id === sessionId) {
      setActiveSessionId(remaining[0].id);
    }
    if (user) {
      void deleteExamSession(user.uid, sessionId)
        .then(() => setSavedSessions((prev) => prev.filter((s) => s.id !== sessionId)))
        .catch((error) => notify(formatErrorMessage(error), 'warn'));
    }
    notify('Removed session.');
  };

  const handleGenerateArrangement = useCallback(
    (studentsOverride: Student[], roomsOverride: Room[], autoAssignFaculty: boolean) => {
      const result = allocateSeats(roomsOverride, studentsOverride, draft.strategy);
      const nextAssignments =
        autoAssignFaculty && faculty.length > 0
          ? autoAssignInvigilators(roomsOverride, faculty, result.allocations)
          : draft.invigilatorAssignments;
      const nextShareCode = draft.shareCode || generateShareCode();

      updateActiveDraft((prev) => ({
        ...prev,
        rooms: roomsOverride,
        students: studentsOverride,
        allocations: result.allocations,
        invigilatorAssignments: nextAssignments,
        shareCode: nextShareCode,
        updatedAtIso: new Date().toISOString(),
      }));

      setHighlightedRollNo('');
      setTab('rooms');

      if (result.unseated.length > 0) {
        notify(
          `Seated ${result.allocations.length} students. ${result.unseated.length} unseated — add more rooms or benches.`,
          'warn'
        );
      } else if (result.conflicts.length > 0) {
        notify(
          `Arrangement ready (${result.allocations.length} seated, ${result.conflicts.length} same-dept adjacencies). QR code generated.`
        );
      } else {
        notify(`Arrangement ready! All ${result.allocations.length} students seated with zero conflicts. Download QR below.`);
      }
    },
    [draft.strategy, draft.invigilatorAssignments, draft.shareCode, faculty, updateActiveDraft, notify]
  );

  const handleRunAllocation = useCallback(() => {
    if (draft.rooms.length === 0 || draft.students.length === 0) {
      setTab('allocate');
      notify('Select departments and rooms on Setup first.', 'warn');
      return;
    }
    handleGenerateArrangement(draft.students, draft.rooms, true);
  }, [draft.rooms, draft.students, handleGenerateArrangement, notify]);

  const handleAddLateStudent = useCallback(
    (student: Student) => {
      const candidate = findNearestValidEmptyBench(draft.rooms, draft.allocations, student.department);
      if (!candidate) {
        notify('No empty bench available. Add a room first.', 'warn');
        return;
      }
      const newAlloc: SeatAllocation = {
        roomId: candidate.room.id,
        row: candidate.row,
        col: candidate.col,
        seatCode: candidate.seatCode,
        studentId: student.id,
        rollNo: student.rollNo,
        name: student.name,
        department: student.department,
        subject: student.subject,
      };
      updateActiveDraft((prev) => ({
        ...prev,
        students: [...prev.students, student],
        allocations: [...prev.allocations, newAlloc],
        updatedAtIso: new Date().toISOString(),
      }));
      setHighlightedRollNo(student.rollNo);
      setTab('rooms');
      notify(
        `Seated late student ${student.rollNo} at ${candidate.room.name} · ${candidate.seatCode} without reshuffling.`
      );
    },
    [draft.rooms, draft.allocations, updateActiveDraft, notify]
  );

  const handleSwapSeats = useCallback(
    (roomId: string, rowA: number, colA: number, rowB: number, colB: number) => {
      updateActiveDraft((prev) => {
        const next = prev.allocations.map((a) => {
          if (a.roomId === roomId && a.row === rowA && a.col === colA) {
            return { ...a, row: rowB, col: colB, seatCode: buildSeatCode(rowB, colB) };
          }
          if (a.roomId === roomId && a.row === rowB && a.col === colB) {
            return { ...a, row: rowA, col: colA, seatCode: buildSeatCode(rowA, colA) };
          }
          return a;
        });
        return { ...prev, allocations: next, updatedAtIso: new Date().toISOString() };
      });
      notify(`Swapped benches ${buildSeatCode(rowA, colA)} ↔ ${buildSeatCode(rowB, colB)}.`);
    },
    [updateActiveDraft, notify]
  );

  const handleSaveSession = async () => {
    if (!user) {
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
      notify('All sessions saved locally. Sign in to back up to the cloud.');
      return;
    }
    setIsSavingSession(true);
    setSyncStatus('saving');
    try {
      const savedId = await saveExamSession(user.uid, draft);
      const { updatedAtIso: _u, ...snapPayload } = { ...draft, id: savedId };
      void _u;
      lastSyncedSnapshotRef.current = JSON.stringify(snapPayload);
      updateActiveDraft((p) => ({ ...p, id: savedId, updatedAtIso: new Date().toISOString() }));
      const list = await listExamSessions(user.uid);
      setSavedSessions(list);
      setSyncStatus('saved');
      notify('Session saved to cloud.');
    } catch (error) {
      setSyncStatus('error');
      notify(formatErrorMessage(error), 'err');
    } finally {
      setIsSavingSession(false);
    }
  };

  const handleLoadCloudSession = (record: ExamSessionRecord) => {
    const loaded: ExamSessionDraft = {
      id: record.id,
      title: record.title,
      sessionType: record.sessionType,
      date: record.date,
      timeSlot: record.timeSlot,
      institution: record.institution,
      strategy: record.strategy,
      rooms: record.rooms,
      students: record.students,
      allocations: record.allocations,
      invigilatorAssignments: record.invigilatorAssignments,
      shareCode: record.shareCode || generateShareCode(),
      hideNames: false,
      updatedAtIso: new Date().toISOString(),
    };
    setSessions((prev) => {
      const exists = prev.some((s) => s.id === loaded.id);
      return exists ? prev.map((s) => (s.id === loaded.id ? loaded : s)) : [...prev, loaded];
    });
    setActiveSessionId(loaded.id);
    notify(`Loaded "${record.title}".`);
  };

  const handleDeleteCloudSession = async (sessionId: string) => {
    if (!user) return;
    try {
      await deleteExamSession(user.uid, sessionId);
      setSavedSessions((prev) => prev.filter((s) => s.id !== sessionId));
      notify('Deleted cloud session.');
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    }
  };

  const handleAddFaculty = async (member: Omit<FacultyMember, 'ownerId' | 'createdAt'>) => {
    if (!user) {
      setFaculty((prev) => [...prev, { ...member, ownerId: 'local' }]);
      notify(`Added ${member.name} locally.`);
      return;
    }
    try {
      const saved = await saveFacultyMember(user.uid, member);
      setFaculty((prev) => [...prev, saved]);
      notify(`Added ${saved.name} to cloud faculty list.`);
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    }
  };

  const handleAddQuickFaculty = async (entries: Array<{ name: string; department: string }>) => {
    if (!user) {
      const created = entries.map((e) => ({
        id: generateSafeId('fac'),
        ownerId: 'local',
        name: e.name,
        department: e.department,
      }));
      setFaculty((prev) => [...prev, ...created]);
      notify(`Added ${created.length} faculty members.`);
      return;
    }
    try {
      const savedList: FacultyMember[] = [];
      for (const e of entries) {
        const saved = await saveFacultyMember(user.uid, {
          id: generateSafeId('fac'),
          name: e.name,
          department: e.department,
        });
        savedList.push(saved);
      }
      setFaculty((prev) => [...prev, ...savedList]);
      notify(`Added ${savedList.length} faculty members to cloud.`);
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    }
  };

  const handleDeleteFaculty = async (facultyId: string) => {
    if (user) {
      try {
        await deleteFacultyMember(user.uid, facultyId);
      } catch (error) {
        notify(formatErrorMessage(error), 'err');
        return;
      }
    }
    setFaculty((prev) => prev.filter((f) => f.id !== facultyId));
    setSessions((prevList) =>
      prevList.map((s) => {
        const nextAssignments: Record<string, string[]> = {};
        for (const [roomId, ids] of Object.entries(s.invigilatorAssignments)) {
          nextAssignments[roomId] = ids.filter((id) => id !== facultyId);
        }
        return { ...s, invigilatorAssignments: nextAssignments };
      })
    );
    notify('Removed faculty member.');
  };

  const handleAutoAssignInvigilators = () => {
    if (faculty.length === 0) {
      notify('Add faculty members before auto-assigning.', 'warn');
      return;
    }
    const assignments = autoAssignInvigilators(draft.rooms, faculty, draft.allocations);
    updateActiveDraft((prev) => ({ ...prev, invigilatorAssignments: assignments }));
    notify('Auto-assigned 1–2 invigilators per room.');
  };

  const handleToggleRoomFaculty = (roomId: string, facultyId: string) => {
    updateActiveDraft((prev) => {
      const current = prev.invigilatorAssignments[roomId] ?? [];
      const next = current.includes(facultyId)
        ? current.filter((id) => id !== facultyId)
        : [...current, facultyId];
      return {
        ...prev,
        invigilatorAssignments: { ...prev.invigilatorAssignments, [roomId]: next },
      };
    });
  };

  const handlePublishPlan = async (shareCode: string, hideNames: boolean) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setIsPublishing(true);
    try {
      const published = await publishPlan(user.uid, draft, shareCode, hideNames, true);
      setPublishedPlans((prev) => {
        const rest = prev.filter((p) => p.shareCode !== published.shareCode);
        return [published, ...rest];
      });
      updateActiveDraft((prev) => ({ ...prev, shareCode: published.shareCode }));
      notify(`Published live student link for code ${published.shareCode}.`);
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleTogglePublishedActive = async (shareCode: string, nextActive: boolean) => {
    try {
      await togglePublishedPlanActive(shareCode, nextActive);
      setPublishedPlans((prev) =>
        prev.map((p) => (p.shareCode === shareCode ? { ...p, isActive: nextActive } : p))
      );
      notify(nextActive ? `Resumed link ${shareCode}.` : `Paused link ${shareCode}.`);
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    }
  };

  const handleDeletePublished = async (shareCode: string) => {
    try {
      await deletePublishedPlan(shareCode);
      setPublishedPlans((prev) => prev.filter((p) => p.shareCode !== shareCode));
      notify(`Deleted published link ${shareCode}.`);
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    }
  };

  const handleUploadCsvToCloud = async (file: File) => {
    if (!user) return;
    const record = await uploadStaffFile(user.uid, 'csv', file.name, file, file.type || 'text/csv');
    setUploads((prev) => [record, ...prev]);
  };

  const handleArchiveQrPng = async (blob: Blob, filename: string) => {
    if (!user) return;
    try {
      const record = await uploadStaffFile(user.uid, 'qr', filename, blob, 'image/png');
      setUploads((prev) => [record, ...prev]);
      notify('Saved QR code PNG to cloud archive.');
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    }
  };

  const handleUploadPosterFile = async (file: File) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const record = await uploadStaffFile(user.uid, 'poster', file.name, file, file.type || 'image/png');
      setUploads((prev) => [record, ...prev]);
      notify('Uploaded poster image to cloud archive.');
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    }
  };

  const handleDeleteUpload = async (record: UploadRecord) => {
    if (!user) return;
    try {
      await deleteStaffUpload(user.uid, record);
      setUploads((prev) => prev.filter((item) => item.id !== record.id));
      notify('Deleted file from cloud archive.');
    } catch (error) {
      notify(formatErrorMessage(error), 'err');
    }
  };

  const visibleNavItems = useMemo(
    () => (isAdmin && user ? [...NAV_ITEMS, { id: 'admin' as AppTab, label: 'Admin' }] : NAV_ITEMS),
    [isAdmin, user]
  );

  const syncStatusLabel = !user
    ? undefined
    : isCloudLoading
    ? 'Loading cloud...'
    : syncStatus === 'saving'
    ? 'Saving...'
    : syncStatus === 'saved'
    ? 'Saved to cloud'
    : syncStatus === 'error'
    ? 'Sync paused'
    : undefined;

  if (showPortal) {
    return (
      <>
        <PortalLoginPage
          sessions={sessions}
          faculty={faculty}
          isSignedIn={Boolean(user) || Boolean(localAdminName)}
          userDisplayName={user?.displayName || user?.email || localAdminName || undefined}
          onEnterAdmin={(adminName) => {
            if (adminName) {
              setLocalAdminName(adminName);
            }
            setShowPortal(false);
            setTab('allocate');
          }}
          onAdminAuthSuccess={(msg) => notify(msg)}
        />
        {toast && (
          <div
            role="status"
            className={`no-print fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 text-sm rounded-md border shadow-sm ${
              toast.tone === 'err'
                ? 'bg-red-50 text-red-900 border-red-200'
                : toast.tone === 'warn'
                ? 'bg-amber-50 text-amber-900 border-amber-200'
                : 'bg-slate-900 text-white border-slate-900'
            }`}
          >
            {toast.message}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="no-print bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setTab('allocate')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            SeatFlow
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {visibleNavItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    active
                      ? 'text-blue-800 border-blue-800'
                      : 'text-slate-600 border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowPortal(true)}
              className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              title="Switch between Admin, Student, and Faculty login"
            >
              Portal
            </button>
            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                title={user.email ?? 'Signed in'}
              >
                <span className="max-w-[120px] truncate">{user.displayName?.split(' ')[0] || 'Account'}</span>
                <LogOut className="w-3.5 h-3.5" />
              </button>
            ) : localAdminName ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                title={`Signed in as ${localAdminName} (Unique Code)`}
              >
                <span className="max-w-[120px] truncate">{localAdminName}</span>
                <LogOut className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenAuth}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Cloud Sync
              </button>
            )}
          </div>
        </div>

        <nav className="md:hidden flex items-center gap-4 px-4 pb-2.5 overflow-x-auto text-xs font-medium border-t border-slate-100 pt-2">
          {visibleNavItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
                  active ? 'text-blue-800 border-blue-800' : 'text-slate-600 border-transparent'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Non-blocking email verification reminder */}
      {user && !user.emailVerified && (
        <div className="no-print bg-amber-50 border-b border-amber-200">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <span>
              Please verify your email address ({user.email}) to unlock full verified admin permissions.
            </span>
            <button
              type="button"
              disabled={sendingVerification}
              onClick={() => void handleResendVerification()}
              className="font-medium underline hover:text-amber-950 disabled:opacity-50 whitespace-nowrap"
            >
              {sendingVerification ? 'Sending...' : 'Resend verification email'}
            </button>
          </div>
        </div>
      )}

      {/* One-Click FN / AN Session Switcher */}
      {tab !== 'lookup' && tab !== 'admin' && (
        <SessionSwitcherBar
          sessions={sessions}
          activeSessionId={draft.id}
          syncStatusLabel={syncStatusLabel}
          onSelectSession={(id) => {
            setActiveSessionId(id);
            setHighlightedRollNo('');
          }}
          onCreateSession={handleCreateSession}
          onDeleteSession={handleDeleteLocalSession}
        />
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8">
        {tab === 'allocate' && (
          <AllocateView
            draft={draft}
            faculty={faculty}
            onUpdateDraft={updateActiveDraft}
            onGenerateArrangement={handleGenerateArrangement}
            onAddQuickFaculty={handleAddQuickFaculty}
            onUploadCsvToCloud={handleUploadCsvToCloud}
            onSaveSession={handleSaveSession}
            onLoadCloudSession={handleLoadCloudSession}
            onDeleteCloudSession={handleDeleteCloudSession}
            onOpenLateStudent={() => setLateModalOpen(true)}
            savedSessions={savedSessions}
            conflicts={conflicts}
            unseatedCount={unseatedCount}
            isSignedIn={Boolean(user)}
            isSavingSession={isSavingSession}
            notify={notify}
          />
        )}

        {tab === 'rooms' && (
          <RoomMapView
            draft={draft}
            faculty={faculty}
            conflicts={conflicts}
            highlightedRollNo={highlightedRollNo}
            isSignedIn={Boolean(user)}
            isPublishing={isPublishing}
            onSwapSeats={handleSwapSeats}
            onRunAllocation={handleRunAllocation}
            onOpenLateStudent={() => setLateModalOpen(true)}
            onPublishPlan={handlePublishPlan}
            onOpenStudentLookup={(code) => {
              setLookupShareCode(code);
              setTab('lookup');
            }}
            onJumpToPrint={() => setTab('print')}
            notify={notify}
          />
        )}

        {tab === 'invigilators' && (
          <InvigilatorsView
            draft={draft}
            faculty={faculty}
            onAddFaculty={handleAddFaculty}
            onDeleteFaculty={handleDeleteFaculty}
            onAutoAssign={handleAutoAssignInvigilators}
            onToggleRoomFaculty={handleToggleRoomFaculty}
            isSignedIn={Boolean(user)}
            notify={notify}
          />
        )}

        {tab === 'print' && (
          <PrintAndQrView
            draft={draft}
            faculty={faculty}
            publishedPlans={publishedPlans}
            uploads={uploads}
            isSignedIn={Boolean(user)}
            isPublishing={isPublishing}
            onUpdateDraft={updateActiveDraft}
            onPublishPlan={handlePublishPlan}
            onTogglePublishedActive={handleTogglePublishedActive}
            onDeletePublished={handleDeletePublished}
            onArchiveQrPng={handleArchiveQrPng}
            onUploadPosterFile={handleUploadPosterFile}
            onDeleteUpload={handleDeleteUpload}
            onOpenStudentLookup={(code) => {
              setLookupShareCode(code);
              setTab('lookup');
            }}
            notify={notify}
          />
        )}

        {tab === 'lookup' && (
          <StudentLookupView draft={draft} initialShareCode={lookupShareCode} />
        )}

        {tab === 'admin' && isAdmin && user && (
          <AdminPanel currentUserId={user.uid} notify={notify} />
        )}
      </main>

      <footer className="no-print border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>SeatFlow · Exam Seating Allocator</span>
          <span>1-bench-per-student · FN / AN sessions · Instant QR lookup</span>
        </div>
      </footer>

      {/* Auth Modal (Email/Password + Google + Reset) */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(msg) => notify(msg)}
      />

      {/* Late-Entry Student Modal */}
      <LateStudentModal
        open={lateModalOpen}
        draft={draft}
        onClose={() => setLateModalOpen(false)}
        onAddLateStudent={handleAddLateStudent}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`no-print fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 text-sm rounded-md border shadow-sm ${
            toast.tone === 'err'
              ? 'bg-red-50 text-red-900 border-red-200'
              : toast.tone === 'warn'
              ? 'bg-amber-50 text-amber-900 border-amber-200'
              : 'bg-slate-900 text-white border-slate-900'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SeatFlowApp />
    </ErrorBoundary>
  );
}
