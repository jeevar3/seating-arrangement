import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  ClipboardCheck,
  GraduationCap,
  MapPin,
  Search,
  Shield,
} from 'lucide-react';
import type { ExamSessionDraft, FacultyMember, PublishedEntry, PublishedPlan } from '../types';
import {
  buildPublishedEntries,
  buildSeatCode,
  sanitizeShareCode,
  summarizeRollRanges,
} from '../lib/allocator';
import {
  friendlyAuthError,
  registerWithEmail,
  sendResetEmail,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase';
import {
  getStoredAdminInfo,
  registerLocalAdminCode,
  resetLocalAdminCode,
  verifyLocalAdminCode,
} from '../lib/adminCodeAuth';
import { getPublishedPlanByCode } from '../lib/firestoreService';

type PortalRole = 'admin' | 'student' | 'faculty';
type AdminAuthMode = 'login' | 'register' | 'reset';

interface PortalLoginPageProps {
  sessions: ExamSessionDraft[];
  faculty: FacultyMember[];
  isSignedIn: boolean;
  userDisplayName?: string;
  onEnterAdmin: (localAdminName?: string) => void;
  onAdminAuthSuccess: (message: string) => void;
}

interface StudentSearchHit {
  planTitle: string;
  institution: string;
  date: string;
  sessionType: 'FN' | 'AN';
  timeSlot: string;
  shareCode: string;
  hideNames: boolean;
  entry: PublishedEntry;
  roomRows: number;
  roomCols: number;
}

interface FacultyDutyHit {
  sessionTitle: string;
  date: string;
  sessionType: 'FN' | 'AN';
  timeSlot: string;
  roomName: string;
  building: string;
  floor: string;
  studentCount: number;
  ranges: Array<{ department: string; from: string; to: string; count: number }>;
  coInvigilators: string[];
}

export function PortalLoginPage({
  sessions,
  faculty,
  isSignedIn,
  userDisplayName,
  onEnterAdmin,
  onAdminAuthSuccess,
}: PortalLoginPageProps) {
  const [role, setRole] = useState<PortalRole>('student');

  // --- Admin Unique Code State (No Email Required) ---
  const [storedAdmin, setStoredAdmin] = useState<{ name: string } | null>(() => getStoredAdminInfo());
  const [adminView, setAdminView] = useState<'code' | 'cloud'>('code');
  const [adminCodeName, setAdminCodeName] = useState('');
  const [adminCodeInput, setAdminCodeInput] = useState('');
  const [adminCodeConfirm, setAdminCodeConfirm] = useState('');
  const [codeLoading, setCodeLoading] = useState(false);

  // --- Admin Cloud Auth State (Optional Google / Email Sync) ---
  const [authMode, setAuthMode] = useState<AdminAuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');

  // --- Student Lookup State ---
  const [regInput, setRegInput] = useState('');
  const [shareCodeInput, setShareCodeInput] = useState('');
  const [studentLoading, setStudentLoading] = useState(false);
  const [studentSearched, setStudentSearched] = useState(false);
  const [studentError, setStudentError] = useState('');
  const [studentHits, setStudentHits] = useState<StudentSearchHit[]>([]);

  // --- Faculty Lookup State ---
  const [facultyIdInput, setFacultyIdInput] = useState('');
  const [facultySearched, setFacultySearched] = useState(false);
  const [matchedFaculty, setMatchedFaculty] = useState<FacultyMember | null>(null);
  const [facultyDuties, setFacultyDuties] = useState<FacultyDutyHit[]>([]);

  const sampleRegNumbers = useMemo(() => {
    const firstSeated = sessions.find((s) => s.allocations.length > 0);
    return (firstSeated?.allocations ?? []).slice(0, 3).map((a) => a.rollNo);
  }, [sessions]);

  const sampleFacultyIds = useMemo(() => {
    const assignedSet = new Set<string>();
    for (const s of sessions) {
      for (const ids of Object.values(s.invigilatorAssignments)) {
        for (const id of ids) assignedSet.add(id);
      }
    }
    const assignedFirst = faculty.filter((f) => assignedSet.has(f.id));
    return (assignedFirst.length > 0 ? assignedFirst : faculty).slice(0, 3);
  }, [sessions, faculty]);

  // --- Admin Unique Code Handlers ---
  const handleAdminCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthInfo('');
    const cleanCode = adminCodeInput.trim();

    if (cleanCode.length < 4) {
      setAuthError('Unique code must be at least 4 characters.');
      return;
    }

    setCodeLoading(true);
    try {
      if (!storedAdmin) {
        if (!adminCodeName.trim()) {
          setAuthError('Please enter your name.');
          setCodeLoading(false);
          return;
        }
        if (cleanCode !== adminCodeConfirm.trim()) {
          setAuthError('Unique codes do not match.');
          setCodeLoading(false);
          return;
        }
        const registered = await registerLocalAdminCode(adminCodeName, cleanCode);
        setStoredAdmin(registered);
        onAdminAuthSuccess(`Admin registered (${registered.name}). You can now edit all data.`);
        onEnterAdmin(registered.name);
      } else {
        const result = await verifyLocalAdminCode(cleanCode);
        if (!result.ok) {
          setAuthError('Incorrect unique code. Please try again.');
          setCodeLoading(false);
          return;
        }
        const resolvedName = result.name || storedAdmin.name;
        onAdminAuthSuccess(`Welcome back, ${resolvedName}.`);
        onEnterAdmin(resolvedName);
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Unable to verify unique code.');
    } finally {
      setCodeLoading(false);
    }
  };

  const handleResetAdminCode = () => {
    resetLocalAdminCode();
    setStoredAdmin(null);
    setAdminCodeInput('');
    setAdminCodeConfirm('');
    setAuthError('');
    setAuthInfo('Local code cleared. Register a new unique code below.');
  };

  // --- Admin Cloud Auth Handlers ---
  const switchAuthMode = (next: AdminAuthMode) => {
    setAuthMode(next);
    setAuthError('');
    setAuthInfo('');
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthInfo('');
    if (!email.trim()) {
      setAuthError('Please enter your email address.');
      return;
    }
    setAuthLoading(true);
    try {
      if (authMode === 'login') {
        await signInWithEmail(email, password);
        onAdminAuthSuccess('Signed in as Admin. You can edit all seating data.');
        onEnterAdmin();
      } else if (authMode === 'register') {
        if (!displayName.trim()) {
          setAuthError('Please enter your full name.');
          setAuthLoading(false);
          return;
        }
        if (password.length < 6) {
          setAuthError('Password must be at least 6 characters long.');
          setAuthLoading(false);
          return;
        }
        if (password !== confirmPassword) {
          setAuthError('Passwords do not match.');
          setAuthLoading(false);
          return;
        }
        await registerWithEmail(displayName, email, password);
        onAdminAuthSuccess('Admin account created! Check your email to verify.');
        onEnterAdmin();
      } else {
        await sendResetEmail(email);
        setAuthInfo('Password reset link sent. Check your inbox (and spam folder).');
      }
    } catch (error) {
      setAuthError(friendlyAuthError(error));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAdminGoogle = async () => {
    setAuthError('');
    setAuthInfo('');
    setAuthLoading(true);
    try {
      await signInWithGoogle();
      onAdminAuthSuccess('Signed in with Google.');
      onEnterAdmin();
    } catch (error) {
      setAuthError(friendlyAuthError(error));
    } finally {
      setAuthLoading(false);
    }
  };

  // --- Student Lookup Handler ---
  const runStudentLookup = async (rawReg: string, rawCode = shareCodeInput) => {
    const cleanReg = rawReg.trim().toUpperCase();
    const cleanCode = sanitizeShareCode(rawCode);
    setRegInput(rawReg);
    setStudentSearched(true);
    setStudentError('');
    setStudentHits([]);

    if (!cleanReg) {
      setStudentError('Please enter your register number.');
      return;
    }

    setStudentLoading(true);
    try {
      const hits: StudentSearchHit[] = [];

      // 1. If a share code is supplied, check Firestore publishedPlans (cross-device zero-login)
      if (cleanCode.length >= 4) {
        const cloudPlan: PublishedPlan | null = await getPublishedPlanByCode(cleanCode);
        if (cloudPlan) {
          const match = cloudPlan.entries.find(
            (entry) => entry.rollNo.trim().toUpperCase() === cleanReg
          );
          if (match) {
            const room = cloudPlan.rooms.find((r) => r.id === match.roomId);
            hits.push({
              planTitle: cloudPlan.title,
              institution: cloudPlan.institution,
              date: cloudPlan.date,
              sessionType: cloudPlan.sessionType,
              timeSlot: cloudPlan.timeSlot,
              shareCode: cloudPlan.shareCode,
              hideNames: cloudPlan.hideNames,
              entry: match,
              roomRows: room?.rows ?? Math.max(match.row + 1, 1),
              roomCols: room?.cols ?? Math.max(match.col + 1, 1),
            });
          } else {
            setStudentError(`Register number ${cleanReg} was not found in published plan ${cleanCode}.`);
          }
          setStudentHits(hits);
          return;
        }
      }

      // 2. Search across prepared sessions on this device (FN & AN)
      for (const s of sessions) {
        if (s.allocations.length === 0) continue;
        const entries = buildPublishedEntries(s, s.hideNames);
        const match = entries.find((e) => e.rollNo.trim().toUpperCase() === cleanReg);
        if (match) {
          const room = s.rooms.find((r) => r.id === match.roomId);
          hits.push({
            planTitle: s.title,
            institution: s.institution,
            date: s.date,
            sessionType: s.sessionType,
            timeSlot: s.timeSlot,
            shareCode: s.shareCode || 'SESSION',
            hideNames: s.hideNames,
            entry: match,
            roomRows: room?.rows ?? Math.max(match.row + 1, 1),
            roomCols: room?.cols ?? Math.max(match.col + 1, 1),
          });
        }
      }

      setStudentHits(hits);
      if (hits.length === 0 && cleanCode.length >= 4) {
        setStudentError(`No hall allocation found for ${cleanReg} (share code ${cleanCode} not found or inactive).`);
      }
    } catch {
      setStudentError('Could not load seating data right now. Please try again.');
    } finally {
      setStudentLoading(false);
    }
  };

  // --- Faculty Supervision Lookup Handler ---
  const runFacultyLookup = (rawId: string) => {
    const clean = rawId.trim().toLowerCase();
    setFacultyIdInput(rawId);
    setFacultySearched(true);
    setMatchedFaculty(null);
    setFacultyDuties([]);

    if (!clean) return;

    const found =
      faculty.find((f) => f.id.toLowerCase() === clean) ??
      faculty.find((f) => f.name.toLowerCase() === clean) ??
      faculty.find(
        (f) => f.id.toLowerCase().includes(clean) || f.name.toLowerCase().includes(clean)
      ) ??
      null;

    if (!found) return;
    setMatchedFaculty(found);

    const facMap = new Map(faculty.map((f) => [f.id, f]));
    const duties: FacultyDutyHit[] = [];

    for (const session of sessions) {
      for (const room of session.rooms) {
        const assignedIds = session.invigilatorAssignments[room.id] ?? [];
        if (!assignedIds.includes(found.id)) continue;

        const roomAllocs = session.allocations.filter((a) => a.roomId === room.id);
        const coInvigs = assignedIds
          .filter((id) => id !== found.id)
          .map((id) => facMap.get(id))
          .filter(Boolean)
          .map((f) => `${(f as FacultyMember).name} (${(f as FacultyMember).department})`);

        duties.push({
          sessionTitle: session.title,
          date: session.date,
          sessionType: session.sessionType,
          timeSlot: session.timeSlot,
          roomName: room.name,
          building: room.building,
          floor: room.floor,
          studentCount: roomAllocs.length,
          ranges: summarizeRollRanges(roomAllocs),
          coInvigilators: coInvigs,
        });
      }
    }

    setFacultyDuties(duties);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Minimal Header */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div>
            <span className="text-lg font-bold tracking-tight text-slate-900">SeatFlow</span>
            <span className="hidden sm:inline text-xs text-slate-500 ml-3">
              Exam Hall &amp; Supervision Portal
            </span>
          </div>
          {isSignedIn && (
            <button
              type="button"
              onClick={() => onEnterAdmin()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap"
            >
              Open Admin Dashboard
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        {/* Heading */}
        <div className="text-center space-y-2">
          <p className="text-xs font-medium text-slate-500">
            {sessions[0]?.institution || 'Examination Cell'} <span aria-hidden="true">·</span> Role Login
          </p>
          <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-900">
            Sign in to SeatFlow
          </h1>
          <p className="text-sm text-slate-600 max-w-xl mx-auto">
            Choose your role below to edit exam allocations, find your exam hall and bench, or view your supervision duty.
          </p>
        </div>

        {/* 3 Role Selector Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            {
              id: 'student' as const,
              title: 'Student',
              subtitle: 'Enter register number to view hall & bench',
              icon: GraduationCap,
            },
            {
              id: 'faculty' as const,
              title: 'Faculty',
              subtitle: 'Enter faculty ID to view supervision duty',
              icon: ClipboardCheck,
            },
            {
              id: 'admin' as const,
              title: 'Admin',
              subtitle: 'Sign in to edit rooms, students & duties',
              icon: Shield,
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = role === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setRole(item.id)}
                className={`text-left p-5 rounded-lg border transition-colors ${
                  active
                    ? 'bg-white border-blue-800 ring-1 ring-blue-800'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'text-blue-800' : 'text-slate-500'}`} />
                <p className="mt-3 text-base font-semibold text-slate-900">{item.title}</p>
                <p className="mt-0.5 text-xs text-slate-500">{item.subtitle}</p>
              </button>
            );
          })}
        </div>

        {/* --- STUDENT PANEL --- */}
        {role === 'student' && (
          <section className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Student Hall Allocation</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter your register number to see your assigned exam hall, floor, and bench seat.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runStudentLookup(regInput, shareCodeInput);
              }}
              className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
            >
              <label className="sm:col-span-6">
                <span className="text-xs font-medium text-slate-600">Register Number</span>
                <div className="mt-1 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    value={regInput}
                    onChange={(e) => setRegInput(e.target.value)}
                    placeholder={sampleRegNumbers[0] ? `e.g., ${sampleRegNumbers[0]}` : 'e.g., 24CS001'}
                    className="w-full pl-9 pr-3 py-2.5 text-sm font-mono uppercase border border-slate-300 rounded-md"
                    autoFocus
                  />
                </div>
              </label>
              <label className="sm:col-span-3">
                <span className="text-xs font-medium text-slate-600">Share Code (Optional)</span>
                <input
                  type="text"
                  value={shareCodeInput}
                  onChange={(e) => setShareCodeInput(sanitizeShareCode(e.target.value))}
                  placeholder="SF-DEMO26"
                  className="mt-1 w-full px-3 py-2.5 text-sm font-mono uppercase border border-slate-200 rounded-md"
                />
              </label>
              <button
                type="submit"
                disabled={studentLoading}
                className="sm:col-span-3 py-2.5 px-4 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
              >
                {studentLoading ? 'Searching...' : 'View My Hall'}
              </button>
            </form>

            {sampleRegNumbers.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Quick try:</span>
                {sampleRegNumbers.map((roll) => (
                  <button
                    key={roll}
                    type="button"
                    onClick={() => void runStudentLookup(roll, shareCodeInput)}
                    className="font-mono font-medium text-blue-800 hover:underline"
                  >
                    {roll}
                  </button>
                ))}
              </div>
            )}

            {studentError && (
              <div className="px-4 py-3 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-md">
                {studentError}
              </div>
            )}

            {studentSearched && !studentLoading && !studentError && studentHits.length === 0 && (
              <div className="p-6 text-center bg-slate-50 border border-slate-200 rounded-md">
                <p className="text-sm font-medium text-slate-900">
                  No hall allocation found for &ldquo;{regInput.trim().toUpperCase()}&rdquo;
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Double-check your register number, or ask the exam cell for your session&apos;s share code.
                </p>
              </div>
            )}

            {studentHits.length > 0 && (
              <div className="space-y-5">
                {studentHits.map((hit) => (
                  <article
                    key={`${hit.shareCode}-${hit.sessionType}-${hit.entry.rollNo}-${hit.entry.roomId}`}
                    className="border border-slate-200 rounded-lg overflow-hidden"
                  >
                    <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white">
                      <div>
                        <p className="text-xs font-medium text-slate-500">
                          {hit.institution || 'Examination Cell'} · {hit.date} · {hit.sessionType} · {hit.timeSlot}
                        </p>
                        <p className="mt-1 text-2xl font-mono font-bold text-slate-900">
                          {hit.entry.rollNo}
                        </p>
                        {!hit.hideNames && hit.entry.name && (
                          <p className="text-sm text-slate-700 mt-0.5">{hit.entry.name}</p>
                        )}
                        <p className="text-xs text-slate-500 mt-1">
                          {hit.entry.department} <span aria-hidden="true">·</span> {hit.entry.subject}
                        </p>
                      </div>
                      <div className="sm:text-right">
                        <p className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                          <MapPin className="w-3.5 h-3.5 text-blue-800" />
                          Assigned Hall &amp; Bench
                        </p>
                        <p className="mt-1 text-3xl font-mono font-bold text-blue-800">
                          {hit.entry.roomName} · {hit.entry.seatCode}
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {hit.entry.building} · {hit.entry.floor} · Row {hit.entry.row + 1}, Col {hit.entry.col + 1}
                        </p>
                      </div>
                    </div>

                    <div className="p-5 bg-slate-50/80 border-t border-slate-100">
                      <p className="text-[11px] font-medium text-slate-600 mb-2.5 text-center">
                        Blackboard / Front of {hit.entry.roomName}
                      </p>
                      <div
                        className="grid gap-1.5 max-w-md mx-auto"
                        style={{ gridTemplateColumns: `repeat(${hit.roomCols}, minmax(0, 1fr))` }}
                      >
                        {Array.from({ length: hit.roomRows }).map((_, r) =>
                          Array.from({ length: hit.roomCols }).map((__, c) => {
                            const isMine = r === hit.entry.row && c === hit.entry.col;
                            const code = buildSeatCode(r, c);
                            return (
                              <div
                                key={code}
                                className={`py-1.5 text-center text-[10px] font-mono rounded border ${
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
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* --- FACULTY PANEL --- */}
        {role === 'faculty' && (
          <section className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Faculty Supervision Allocation</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter your faculty ID (or full name) to view your assigned exam hall(s), timings, and co-invigilators.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runFacultyLookup(facultyIdInput);
              }}
              className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
            >
              <label className="sm:col-span-9">
                <span className="text-xs font-medium text-slate-600">Faculty ID or Name</span>
                <div className="mt-1 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    value={facultyIdInput}
                    onChange={(e) => setFacultyIdInput(e.target.value)}
                    placeholder={sampleFacultyIds[0] ? `e.g., ${sampleFacultyIds[0].id}` : 'e.g., fac_01'}
                    className="w-full pl-9 pr-3 py-2.5 text-sm font-mono border border-slate-300 rounded-md"
                    autoFocus
                  />
                </div>
              </label>
              <button
                type="submit"
                className="sm:col-span-3 py-2.5 px-4 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap"
              >
                View My Duty
              </button>
            </form>

            {sampleFacultyIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span>Quick try:</span>
                {sampleFacultyIds.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => runFacultyLookup(f.id)}
                    className="font-medium text-blue-800 hover:underline"
                  >
                    <span className="font-mono">{f.id}</span> ({f.name})
                  </button>
                ))}
              </div>
            )}

            {facultySearched && !matchedFaculty && (
              <div className="p-6 text-center bg-slate-50 border border-slate-200 rounded-md">
                <p className="text-sm font-medium text-slate-900">
                  No faculty member found for &ldquo;{facultyIdInput.trim()}&rdquo;
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Check your Faculty ID with the exam cell admin.
                </p>
              </div>
            )}

            {matchedFaculty && (
              <div className="space-y-4">
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-base font-semibold text-slate-900">{matchedFaculty.name}</p>
                    <p className="text-xs text-slate-600">
                      {matchedFaculty.department}
                      {matchedFaculty.phone ? ` · ${matchedFaculty.phone}` : ''}
                    </p>
                  </div>
                  <p className="text-xs font-mono font-medium text-slate-700">
                    ID: {matchedFaculty.id}
                  </p>
                </div>

                {facultyDuties.length === 0 ? (
                  <div className="p-6 text-center border border-slate-200 rounded-md text-sm text-slate-600">
                    You are registered in the directory, but no hall supervision duty is assigned to you yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {facultyDuties.map((duty, idx) => (
                      <article
                        key={`${duty.sessionType}-${duty.roomName}-${idx}`}
                        className="border border-slate-200 rounded-lg p-5 bg-white space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div>
                            <p className="text-xs font-medium text-slate-500">
                              {duty.date} · {duty.sessionType} · {duty.timeSlot}
                            </p>
                            <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                              {duty.sessionTitle}
                            </h3>
                          </div>
                          <div className="sm:text-right">
                            <p className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                              <Building2 className="w-3.5 h-3.5 text-blue-800" />
                              Supervision Hall
                            </p>
                            <p className="text-2xl font-mono font-bold text-blue-800">{duty.roomName}</p>
                            <p className="text-xs text-slate-600">
                              {duty.building} · {duty.floor}
                            </p>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600">
                          <div>
                            <p className="font-medium text-slate-800">
                              Students Seated: <span className="font-mono tabular-nums">{duty.studentCount}</span>
                            </p>
                            {duty.ranges.length > 0 && (
                              <p className="font-mono mt-0.5">
                                {duty.ranges.map((r) => `${r.department}: ${r.from}–${r.to}`).join(' · ')}
                              </p>
                            )}
                          </div>
                          <div>
                            <p className="font-medium text-slate-800">Co-Invigilator(s)</p>
                            <p className="mt-0.5">
                              {duty.coInvigilators.length > 0 ? duty.coInvigilators.join(', ') : 'Solo supervision'}
                            </p>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* --- ADMIN PANEL --- */}
        {role === 'admin' && (
          <section className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 max-w-lg mx-auto w-full space-y-5">
            {isSignedIn ? (
              <div className="text-center space-y-4 py-2">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Already Signed In</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Signed in as {userDisplayName || 'Admin'}. Open the dashboard to edit all exam data, rooms, students, and faculty duties.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onEnterAdmin()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900"
                >
                  Open Admin Dashboard
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                  <button
                    type="button"
                    onClick={() => {
                      setAdminView('code');
                      setAuthError('');
                      setAuthInfo('');
                    }}
                    className={`py-1.5 text-xs font-medium rounded ${
                      adminView === 'code'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Unique Code (No Email)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdminView('cloud');
                      setAuthError('');
                      setAuthInfo('');
                    }}
                    className={`py-1.5 text-xs font-medium rounded ${
                      adminView === 'cloud'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Cloud Sync (Optional)
                  </button>
                </div>

                {authError && (
                  <div className="px-3 py-2 text-xs text-red-900 bg-red-50 border border-red-200 rounded-md">
                    {authError}
                  </div>
                )}
                {authInfo && (
                  <div className="px-3 py-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md">
                    {authInfo}
                  </div>
                )}

                {adminView === 'code' ? (
                  <>
                    <div>
                      <h2 className="text-lg font-semibold text-slate-900">
                        {storedAdmin ? 'Admin Code Login' : 'Register Admin Unique Code'}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {storedAdmin
                          ? `Enter the unique code registered for ${storedAdmin.name} to edit all exam data.`
                          : 'No email needed. Create a unique admin code to unlock editing for rooms, students, faculty, and QR sheets.'}
                      </p>
                    </div>

                    <form onSubmit={(e) => void handleAdminCodeSubmit(e)} className="space-y-3.5">
                      {!storedAdmin && (
                        <label className="block">
                          <span className="text-xs font-medium text-slate-600">Admin Name</span>
                          <input
                            type="text"
                            required
                            maxLength={80}
                            value={adminCodeName}
                            onChange={(e) => setAdminCodeName(e.target.value)}
                            placeholder="e.g., Exam Cell Head"
                            className="mt-1 w-full px-3 py-2.5 text-sm border border-slate-200 rounded-md"
                            autoFocus
                          />
                        </label>
                      )}

                      <label className="block">
                        <span className="text-xs font-medium text-slate-600">
                          {storedAdmin ? 'Enter Unique Code' : 'Create Unique Code (min 4 characters)'}
                        </span>
                        <input
                          type="password"
                          required
                          minLength={4}
                          maxLength={32}
                          value={adminCodeInput}
                          onChange={(e) => setAdminCodeInput(e.target.value)}
                          placeholder={storedAdmin ? 'Enter your code' : 'e.g., EXAM2026'}
                          className="mt-1 w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-md"
                          autoFocus={Boolean(storedAdmin)}
                        />
                      </label>

                      {!storedAdmin && (
                        <label className="block">
                          <span className="text-xs font-medium text-slate-600">Confirm Unique Code</span>
                          <input
                            type="password"
                            required
                            minLength={4}
                            maxLength={32}
                            value={adminCodeConfirm}
                            onChange={(e) => setAdminCodeConfirm(e.target.value)}
                            placeholder="Re-enter your unique code"
                            className="mt-1 w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-md"
                          />
                        </label>
                      )}

                      <button
                        type="submit"
                        disabled={codeLoading}
                        className="w-full py-2.5 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50"
                      >
                        {codeLoading
                          ? 'Please wait...'
                          : storedAdmin
                          ? 'Enter Admin Dashboard'
                          : 'Register & Enter Admin'}
                      </button>
                    </form>

                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 pt-1">
                      <span>Saved securely on this device</span>
                      {storedAdmin && (
                        <button
                          type="button"
                          onClick={handleResetAdminCode}
                          className="text-blue-800 font-medium hover:underline whitespace-nowrap"
                        >
                          Reset / Change Code
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <h2 className="text-lg font-semibold text-slate-900">
                        {authMode === 'login'
                          ? 'Cloud Admin Sign In'
                          : authMode === 'register'
                          ? 'Create Cloud Account'
                          : 'Reset Password'}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Sign in with Google or Email to back up sessions to Firebase and publish live cross-device QR links.
                      </p>
                    </div>

                    {authMode !== 'reset' && (
                      <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                        <button
                          type="button"
                          onClick={() => switchAuthMode('login')}
                          className={`py-1.5 text-xs font-medium rounded ${
                            authMode === 'login'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Sign In
                        </button>
                        <button
                          type="button"
                          onClick={() => switchAuthMode('register')}
                          className={`py-1.5 text-xs font-medium rounded ${
                            authMode === 'register'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Register
                        </button>
                      </div>
                    )}

                    <form onSubmit={(e) => void handleAdminSubmit(e)} className="space-y-3.5">
                      {authMode === 'register' && (
                        <label className="block">
                          <span className="text-xs font-medium text-slate-600">Full Name</span>
                          <input
                            type="text"
                            required
                            maxLength={100}
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            placeholder="Dr. A. Prakash"
                            className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                          />
                        </label>
                      )}

                      <label className="block">
                        <span className="text-xs font-medium text-slate-600">Email Address</span>
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="admin@college.edu"
                          className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                        />
                      </label>

                      {authMode !== 'reset' && (
                        <label className="block">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-600">Password</span>
                            {authMode === 'login' && (
                              <button
                                type="button"
                                onClick={() => switchAuthMode('reset')}
                                className="text-xs font-medium text-blue-800 hover:underline"
                              >
                                Forgot password?
                              </button>
                            )}
                          </div>
                          <input
                            type="password"
                            required
                            minLength={6}
                            autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="At least 6 characters"
                            className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                          />
                        </label>
                      )}

                      {authMode === 'register' && (
                        <label className="block">
                          <span className="text-xs font-medium text-slate-600">Confirm Password</span>
                          <input
                            type="password"
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Re-enter password"
                            className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                          />
                        </label>
                      )}

                      <button
                        type="submit"
                        disabled={authLoading}
                        className="w-full py-2.5 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50"
                      >
                        {authLoading
                          ? 'Please wait...'
                          : authMode === 'login'
                          ? 'Sign In'
                          : authMode === 'register'
                          ? 'Create Account'
                          : 'Send Reset Link'}
                      </button>
                    </form>

                    {authMode === 'reset' ? (
                      <button
                        type="button"
                        onClick={() => switchAuthMode('login')}
                        className="w-full text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Back to Sign In
                      </button>
                    ) : (
                      <>
                        <div className="flex items-center gap-3">
                          <div className="h-px flex-1 bg-slate-200" />
                          <span className="text-xs text-slate-400">or</span>
                          <div className="h-px flex-1 bg-slate-200" />
                        </div>
                        <button
                          type="button"
                          disabled={authLoading}
                          onClick={() => void handleAdminGoogle()}
                          className="w-full py-2.5 px-4 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                          </svg>
                          Continue with Google
                        </button>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>SeatFlow · Exam Seating &amp; Supervision Portal</span>
          <span>Admin · Student · Faculty</span>
        </div>
      </footer>
    </div>
  );
}
