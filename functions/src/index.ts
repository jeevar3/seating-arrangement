import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

initializeApp();

const DATABASE_ID = 'ai-studio-seatflow-1326fb0c-c9a2-4cd0-9d47-922f4d84f276';
const db = getFirestore(DATABASE_ID);

const BOOTSTRAP_ADMIN_EMAILS = new Set([
  'jeevarcse25_29@ksrce.ac.in',
  'jeevaraja2209@gmail.com',
]);

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const SHARE_CODE_PATTERN = /^[A-Z0-9-]{4,24}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AuthLike {
  uid: string;
  token: Record<string, unknown>;
}

async function isCallerAdmin(auth: AuthLike | undefined): Promise<boolean> {
  if (!auth) return false;
  const email = typeof auth.token.email === 'string' ? auth.token.email.toLowerCase() : '';
  const emailVerified = auth.token.email_verified === true;
  if (emailVerified && BOOTSTRAP_ADMIN_EMAILS.has(email)) {
    return true;
  }
  const snap = await db.doc(`admins/${auth.uid}`).get();
  return snap.exists;
}

/**
 * Grants or revokes an admin role entry in /admins/{targetUid}.
 * Callable only by an existing verified admin.
 */
export const setAdminRole = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  const allowed = await isCallerAdmin(request.auth);
  if (!allowed) {
    throw new HttpsError('permission-denied', 'Verified admin privileges required.');
  }

  const data = (request.data ?? {}) as Record<string, unknown>;
  const targetUid = typeof data.targetUid === 'string' ? data.targetUid.trim() : '';
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  const grant = data.grant === true;

  if (!ID_PATTERN.test(targetUid)) {
    throw new HttpsError('invalid-argument', 'Invalid target user UID.');
  }

  const ref = db.doc(`admins/${targetUid}`);
  if (grant) {
    if (!EMAIL_PATTERN.test(email) || email.length > 160) {
      throw new HttpsError('invalid-argument', 'A valid target email address is required.');
    }
    await ref.set({
      uid: targetUid,
      email,
      grantedBy: request.auth.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { status: 'granted', targetUid };
  }

  await ref.delete();
  return { status: 'revoked', targetUid };
});

/**
 * Returns server-side document counts for the authenticated staff member.
 */
export const getStaffSummary = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  const uid = request.auth.uid;

  const [sessionsCount, facultyCount, uploadsCount, plansCount] = await Promise.all([
    db.collection(`users/${uid}/examSessions`).count().get(),
    db.collection(`users/${uid}/faculty`).count().get(),
    db.collection(`users/${uid}/uploads`).count().get(),
    db.collection('publishedPlans').where('ownerId', '==', uid).count().get(),
  ]);

  return {
    examSessions: sessionsCount.data().count,
    faculty: facultyCount.data().count,
    uploads: uploadsCount.data().count,
    publishedPlans: plansCount.data().count,
  };
});

/**
 * Public exact-code + roll-number lookup returning only the matching student's seat card.
 * Respects isActive and hideNames flags.
 */
export const lookupSeatByRoll = onCall(async (request) => {
  const data = (request.data ?? {}) as Record<string, unknown>;
  const shareCode = typeof data.shareCode === 'string' ? data.shareCode.trim().toUpperCase() : '';
  const rollNo = typeof data.rollNo === 'string' ? data.rollNo.trim().toUpperCase() : '';

  if (!SHARE_CODE_PATTERN.test(shareCode)) {
    throw new HttpsError('invalid-argument', 'Share code must be 4–24 uppercase characters.');
  }
  if (!rollNo || rollNo.length > 48) {
    throw new HttpsError('invalid-argument', 'Please provide a valid roll number.');
  }

  const snap = await db.doc(`publishedPlans/${shareCode}`).get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'No active seating plan found for this share code.');
  }

  const plan = snap.data() as Record<string, unknown>;
  if (plan.isActive !== true) {
    throw new HttpsError('permission-denied', 'This seating link has been paused by the exam cell.');
  }

  const entries = Array.isArray(plan.entries) ? (plan.entries as Array<Record<string, unknown>>) : [];
  const match = entries.find(
    (entry) => typeof entry.rollNo === 'string' && entry.rollNo.trim().toUpperCase() === rollNo
  );

  if (!match) {
    throw new HttpsError('not-found', `Roll number ${rollNo} was not found in plan ${shareCode}.`);
  }

  const hideNames = plan.hideNames === true;
  return {
    shareCode,
    title: String(plan.title ?? 'Exam Seating Plan'),
    institution: String(plan.institution ?? ''),
    date: String(plan.date ?? ''),
    sessionType: plan.sessionType === 'AN' ? 'AN' : 'FN',
    timeSlot: String(plan.timeSlot ?? ''),
    seat: {
      roomName: String(match.roomName ?? match.roomId ?? ''),
      building: String(match.building ?? ''),
      floor: String(match.floor ?? ''),
      seatCode: String(match.seatCode ?? ''),
      rollNo: String(match.rollNo ?? rollNo),
      department: String(match.department ?? ''),
      subject: String(match.subject ?? ''),
      ...(hideNames ? {} : { name: typeof match.name === 'string' ? match.name : undefined }),
    },
  };
});

/**
 * Scheduled weekly cleanup that pauses active published plans older than 180 days.
 */
export const deactivateExpiredPlans = onSchedule('every sunday 02:00', async () => {
  const cutoffMs = Date.now() - 180 * 24 * 60 * 60 * 1000;
  const cutoff = Timestamp.fromMillis(cutoffMs);

  const snap = await db
    .collection('publishedPlans')
    .where('isActive', '==', true)
    .where('updatedAt', '<', cutoff)
    .limit(200)
    .get();

  if (snap.empty) {
    return;
  }

  const batch = db.batch();
  for (const docSnap of snap.docs) {
    batch.update(docSnap.ref, {
      isActive: false,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();
});
