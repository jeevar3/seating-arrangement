import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  LIMITS,
  type AdminGrant,
  type ExamSessionDraft,
  type ExamSessionRecord,
  type FacultyMember,
  type PublishedPlan,
  type UploadRecord,
  type UserProfile,
} from '../types';
import { buildPublishedEntries, generateSafeId, isValidShareCode, sanitizeShareCode } from './allocator';
import { db, handleFirestoreError, OperationType } from './firebase';

function clampString(val: string | undefined, maxLen: number, fallback = ''): string {
  return (val ?? fallback).trim().slice(0, maxLen);
}

function sanitizeId(id: string | undefined, prefix: string): string {
  if (id && LIMITS.ID_PATTERN.test(id) && id.length >= 1 && id.length <= LIMITS.MAX_ID_LEN) {
    return id;
  }
  return generateSafeId(prefix);
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = clampString(user.displayName || user.email?.split('@')[0], LIMITS.MAX_DISPLAY_NAME_LEN, 'Staff');
  const email = clampString(user.email || '', LIMITS.MAX_EMAIL_LEN, 'staff@example.com');

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function checkIsAdmin(user: User): Promise<boolean> {
  const verifiedBootstrap =
    (user.email === 'jeevarcse25_29@ksrce.ac.in' || user.email === 'jeevaraja2209@gmail.com') &&
    user.emailVerified;
  if (verifiedBootstrap) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

// --- Faculty CRUD ---

export async function listFaculty(uid: string): Promise<FacultyMember[]> {
  const path = `users/${uid}/faculty`;
  try {
    const q = query(collection(db, 'users', uid, 'faculty'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        name: String(data.name ?? ''),
        department: String(data.department ?? ''),
        phone: typeof data.phone === 'string' ? data.phone : undefined,
        createdAt: data.createdAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFacultyMember(
  uid: string,
  member: Omit<FacultyMember, 'ownerId' | 'createdAt'>
): Promise<FacultyMember> {
  const facultyId = sanitizeId(member.id, 'fac');
  const path = `users/${uid}/faculty/${facultyId}`;
  const ref = doc(db, 'users', uid, 'faculty', facultyId);

  const name = clampString(member.name, LIMITS.MAX_DISPLAY_NAME_LEN);
  const department = clampString(member.department.toUpperCase(), LIMITS.MAX_DEPT_LEN, 'GEN');
  const phone = member.phone ? clampString(member.phone, LIMITS.MAX_PHONE_LEN) : undefined;

  if (!name) {
    throw new Error('Faculty name is required.');
  }

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const payload: Record<string, unknown> = { name, department };
      if (phone) payload.phone = phone;
      await updateDoc(ref, payload);
    } else {
      const payload: Record<string, unknown> = {
        ownerId: uid,
        name,
        department,
        createdAt: serverTimestamp(),
      };
      if (phone) payload.phone = phone;
      await setDoc(ref, payload);
    }
    return { id: facultyId, ownerId: uid, name, department, phone };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFacultyMember(uid: string, facultyId: string): Promise<void> {
  const path = `users/${uid}/faculty/${facultyId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'faculty', facultyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Exam Sessions CRUD ---

export async function listExamSessions(uid: string): Promise<ExamSessionRecord[]> {
  const path = `users/${uid}/examSessions`;
  try {
    const q = query(collection(db, 'users', uid, 'examSessions'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? 'Untitled Session'),
        sessionType: data.sessionType === 'AN' ? 'AN' : 'FN',
        date: String(data.date ?? ''),
        timeSlot: String(data.timeSlot ?? ''),
        institution: String(data.institution ?? ''),
        strategy: data.strategy === 'column' || data.strategy === 'row' ? data.strategy : 'zigzag',
        rooms: Array.isArray(data.rooms) ? data.rooms : [],
        students: Array.isArray(data.students) ? data.students : [],
        allocations: Array.isArray(data.allocations) ? data.allocations : [],
        invigilatorAssignments:
          data.invigilatorAssignments && typeof data.invigilatorAssignments === 'object'
            ? (data.invigilatorAssignments as Record<string, string[]>)
            : {},
        shareCode: typeof data.shareCode === 'string' ? data.shareCode : undefined,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveExamSession(uid: string, draft: ExamSessionDraft): Promise<string> {
  const sessionId = sanitizeId(draft.id, 'session');
  const path = `users/${uid}/examSessions/${sessionId}`;
  const ref = doc(db, 'users', uid, 'examSessions', sessionId);

  const shareCodeCandidate = draft.shareCode ? sanitizeShareCode(draft.shareCode) : '';
  const validShareCode = isValidShareCode(shareCodeCandidate) ? shareCodeCandidate : undefined;

  const basePayload: Record<string, unknown> = {
    title: clampString(draft.title, LIMITS.MAX_TITLE_LEN, 'Untitled Exam Session'),
    sessionType: draft.sessionType === 'AN' ? 'AN' : 'FN',
    date: clampString(draft.date, LIMITS.MAX_DATE_LEN, new Date().toISOString().slice(0, 10)),
    timeSlot: clampString(draft.timeSlot, LIMITS.MAX_TIME_SLOT_LEN, '09:30 AM – 12:30 PM'),
    institution: clampString(draft.institution, LIMITS.MAX_INSTITUTION_LEN, ''),
    strategy: draft.strategy === 'column' || draft.strategy === 'row' ? draft.strategy : 'zigzag',
    rooms: draft.rooms.slice(0, LIMITS.MAX_ROOMS),
    students: draft.students.slice(0, LIMITS.MAX_STUDENTS),
    allocations: draft.allocations.slice(0, LIMITS.MAX_ALLOCATIONS),
    invigilatorAssignments: draft.invigilatorAssignments ?? {},
    updatedAt: serverTimestamp(),
  };

  if (validShareCode) {
    basePayload.shareCode = validShareCode;
  }

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, basePayload);
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...basePayload,
        createdAt: serverTimestamp(),
      });
    }
    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteExamSession(uid: string, sessionId: string): Promise<void> {
  const path = `users/${uid}/examSessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'examSessions', sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Uploads Metadata ---

export async function listUploads(uid: string): Promise<UploadRecord[]> {
  const path = `users/${uid}/uploads`;
  try {
    const q = query(collection(db, 'users', uid, 'uploads'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        kind: data.kind === 'qr' || data.kind === 'poster' ? data.kind : 'csv',
        fileName: String(data.fileName ?? ''),
        storagePath: String(data.storagePath ?? ''),
        downloadUrl: String(data.downloadUrl ?? ''),
        contentType: String(data.contentType ?? ''),
        sizeBytes: Number(data.sizeBytes ?? 0),
        createdAt: data.createdAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// --- Published Plans (Exact Share Code Lookup) ---

export async function publishPlan(
  uid: string,
  draft: ExamSessionDraft,
  shareCodeRaw: string,
  hideNames: boolean,
  isActive = true
): Promise<PublishedPlan> {
  const shareCode = sanitizeShareCode(shareCodeRaw);
  if (!isValidShareCode(shareCode)) {
    throw new Error('Share code must be 4–24 uppercase letters, numbers, or hyphens.');
  }

  const path = `publishedPlans/${shareCode}`;
  const ref = doc(db, 'publishedPlans', shareCode);

  const rooms = draft.rooms.slice(0, LIMITS.MAX_ROOMS).map((r) => ({
    id: r.id,
    name: r.name,
    building: r.building,
    floor: r.floor,
    rows: r.rows,
    cols: r.cols,
  }));

  const entries = buildPublishedEntries(draft, hideNames);

  const mutableFields = {
    isActive,
    hideNames,
    title: clampString(draft.title, LIMITS.MAX_TITLE_LEN, 'Untitled Exam Session'),
    sessionType: draft.sessionType === 'AN' ? ('AN' as const) : ('FN' as const),
    date: clampString(draft.date, LIMITS.MAX_DATE_LEN, new Date().toISOString().slice(0, 10)),
    timeSlot: clampString(draft.timeSlot, LIMITS.MAX_TIME_SLOT_LEN, '09:30 AM – 12:30 PM'),
    institution: clampString(draft.institution, LIMITS.MAX_INSTITUTION_LEN, ''),
    rooms,
    entries,
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const existingData = existing.data();
      if (existingData.ownerId !== uid) {
        throw new Error(`Share code ${shareCode} is already used by another account. Generate a new code.`);
      }
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, {
        shareCode,
        ownerId: uid,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }

    return {
      shareCode,
      ownerId: uid,
      isActive,
      hideNames,
      title: mutableFields.title,
      sessionType: mutableFields.sessionType,
      date: mutableFields.date,
      timeSlot: mutableFields.timeSlot,
      institution: mutableFields.institution,
      rooms,
      entries,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('already used by another account')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function togglePublishedPlanActive(shareCodeRaw: string, isActive: boolean): Promise<void> {
  const shareCode = sanitizeShareCode(shareCodeRaw);
  const path = `publishedPlans/${shareCode}`;
  try {
    await updateDoc(doc(db, 'publishedPlans', shareCode), {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePublishedPlan(shareCodeRaw: string): Promise<void> {
  const shareCode = sanitizeShareCode(shareCodeRaw);
  const path = `publishedPlans/${shareCode}`;
  try {
    await deleteDoc(doc(db, 'publishedPlans', shareCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listMyPublishedPlans(uid: string): Promise<PublishedPlan[]> {
  const path = 'publishedPlans';
  try {
    const q = query(
      collection(db, 'publishedPlans'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapPublishedPlanDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getPublishedPlanByCode(shareCodeRaw: string): Promise<PublishedPlan | null> {
  const shareCode = sanitizeShareCode(shareCodeRaw);
  if (!isValidShareCode(shareCode)) return null;

  try {
    const snap = await getDoc(doc(db, 'publishedPlans', shareCode));
    if (!snap.exists()) return null;
    return mapPublishedPlanDoc(snap.id, snap.data());
  } catch (error) {
    // Inactive plans or nonexistent docs return permission-denied for anonymous users by design.
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      return null;
    }
    throw error;
  }
}

function mapPublishedPlanDoc(id: string, data: Record<string, unknown>): PublishedPlan {
  return {
    shareCode: String(data.shareCode ?? id),
    ownerId: String(data.ownerId ?? ''),
    isActive: Boolean(data.isActive),
    hideNames: Boolean(data.hideNames),
    title: String(data.title ?? 'Exam Seating Plan'),
    sessionType: data.sessionType === 'AN' ? 'AN' : 'FN',
    date: String(data.date ?? ''),
    timeSlot: String(data.timeSlot ?? ''),
    institution: String(data.institution ?? ''),
    rooms: Array.isArray(data.rooms) ? data.rooms : [],
    entries: Array.isArray(data.entries) ? data.entries : [],
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

// --- Admin Role-Based Queries & Moderation ---

export async function listAllUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, 'users'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid ?? d.id),
        displayName: String(data.displayName ?? ''),
        email: String(data.email ?? ''),
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listAllPublishedPlans(): Promise<PublishedPlan[]> {
  const path = 'publishedPlans';
  try {
    const q = query(collection(db, 'publishedPlans'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapPublishedPlanDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listAdminGrants(): Promise<AdminGrant[]> {
  const path = 'admins';
  try {
    const q = query(collection(db, 'admins'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid ?? d.id),
        email: String(data.email ?? ''),
        grantedBy: String(data.grantedBy ?? ''),
        createdAt: data.createdAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function grantAdminRole(actorUid: string, targetUid: string, email: string): Promise<void> {
  const cleanTarget = targetUid.trim();
  const cleanEmail = email.trim().slice(0, LIMITS.MAX_EMAIL_LEN);
  if (!cleanTarget || !LIMITS.ID_PATTERN.test(cleanTarget)) {
    throw new Error('Invalid user UID.');
  }
  const path = `admins/${cleanTarget}`;
  try {
    await setDoc(doc(db, 'admins', cleanTarget), {
      uid: cleanTarget,
      email: cleanEmail,
      grantedBy: actorUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeAdminRole(targetUid: string): Promise<void> {
  const cleanTarget = targetUid.trim();
  const path = `admins/${cleanTarget}`;
  try {
    await deleteDoc(doc(db, 'admins', cleanTarget));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

