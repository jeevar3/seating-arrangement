import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { LIMITS, type UploadKind, type UploadRecord } from '../types';
import { generateSafeId } from './allocator';
import { db, handleFirestoreError, OperationType, storage } from './firebase';

function sanitizeFileName(name: string, fallbackExt: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, LIMITS.MAX_FILENAME_LEN);
  if (cleaned.length > 0) return cleaned;
  return `file_${Date.now()}.${fallbackExt}`;
}

export async function uploadStaffFile(
  uid: string,
  kind: UploadKind,
  fileName: string,
  blob: Blob,
  contentType: string
): Promise<UploadRecord> {
  const maxBytes = kind === 'csv' ? LIMITS.MAX_CSV_BYTES : LIMITS.MAX_IMAGE_BYTES;
  if (blob.size <= 0 || blob.size > maxBytes) {
    throw new Error(
      `File exceeds maximum size (${kind === 'csv' ? '2 MB' : '5 MB'}).`
    );
  }

  const folder = kind === 'csv' ? 'csv' : 'posters';
  const ext = kind === 'csv' ? 'csv' : 'png';
  const safeName = `${Date.now()}_${sanitizeFileName(fileName, ext)}`.slice(0, LIMITS.MAX_FILENAME_LEN);
  const storagePath = `users/${uid}/${folder}/${safeName}`.slice(0, LIMITS.MAX_STORAGE_PATH_LEN);

  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, blob, { contentType });
  const downloadUrl = await getDownloadURL(storageRef);

  const uploadId = generateSafeId('upl');
  const firestorePath = `users/${uid}/uploads/${uploadId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'uploads', uploadId), {
      ownerId: uid,
      kind,
      fileName: safeName,
      storagePath,
      downloadUrl: downloadUrl.slice(0, LIMITS.MAX_DOWNLOAD_URL_LEN),
      contentType: contentType.slice(0, LIMITS.MAX_CONTENT_TYPE_LEN),
      sizeBytes: Math.round(blob.size),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, firestorePath);
  }

  return {
    id: uploadId,
    ownerId: uid,
    kind,
    fileName: safeName,
    storagePath,
    downloadUrl,
    contentType,
    sizeBytes: Math.round(blob.size),
  };
}

export async function deleteStaffUpload(uid: string, record: UploadRecord): Promise<void> {
  try {
    await deleteObject(ref(storage, record.storagePath));
  } catch {
    // Ignore missing object so metadata record can still be cleaned up
  }
  const path = `users/${uid}/uploads/${record.id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'uploads', record.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
