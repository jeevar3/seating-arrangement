export type SessionType = 'FN' | 'AN';
export type AllocationStrategy = 'zigzag' | 'column' | 'row';
export type AppTab = 'allocate' | 'rooms' | 'invigilators' | 'print' | 'lookup' | 'admin';
export type UploadKind = 'csv' | 'qr' | 'poster';
export type PrintMode = 'door' | 'poster' | 'attendance' | 'master';

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const LIMITS = {
  MAX_ROOMS: 30,
  MAX_STUDENTS: 1000,
  MAX_ALLOCATIONS: 1000,
  MAX_ENTRIES: 1000,
  MAX_ID_LEN: 128,
  MAX_SHARE_CODE_LEN: 24,
  MIN_SHARE_CODE_LEN: 4,
  MAX_TITLE_LEN: 160,
  MAX_DATE_LEN: 60,
  MAX_TIME_SLOT_LEN: 80,
  MAX_INSTITUTION_LEN: 160,
  MAX_DISPLAY_NAME_LEN: 100,
  MAX_EMAIL_LEN: 160,
  MAX_DEPT_LEN: 24,
  MAX_PHONE_LEN: 32,
  MAX_FILENAME_LEN: 160,
  MAX_STORAGE_PATH_LEN: 320,
  MAX_DOWNLOAD_URL_LEN: 1000,
  MAX_CONTENT_TYPE_LEN: 80,
  MAX_CSV_BYTES: 2 * 1024 * 1024,
  MAX_IMAGE_BYTES: 5 * 1024 * 1024,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  SHARE_CODE_PATTERN: /^[A-Z0-9-]+$/,
} as const;

export interface Room {
  id: string;
  name: string;
  building: string;
  floor: string;
  rows: number;
  cols: number;
  invigilatorsNeeded: number;
}

export interface Student {
  id: string;
  rollNo: string;
  name: string;
  department: string;
  subject: string;
}

export interface SeatAllocation {
  roomId: string;
  row: number; // 0-indexed
  col: number; // 0-indexed
  seatCode: string; // e.g., A1
  studentId: string;
  rollNo: string;
  name: string;
  department: string;
  subject: string;
}

export interface FacultyMember {
  id: string;
  ownerId: string;
  name: string;
  department: string;
  phone?: string;
  createdAt?: unknown;
}

export interface ExamSessionDraft {
  id: string;
  title: string;
  sessionType: SessionType;
  date: string;
  timeSlot: string;
  institution: string;
  strategy: AllocationStrategy;
  rooms: Room[];
  students: Student[];
  allocations: SeatAllocation[];
  invigilatorAssignments: Record<string, string[]>;
  shareCode?: string;
  hideNames: boolean;
  updatedAtIso?: string;
}

export interface ExamSessionRecord {
  id: string;
  ownerId: string;
  title: string;
  sessionType: SessionType;
  date: string;
  timeSlot: string;
  institution: string;
  strategy: AllocationStrategy;
  rooms: Room[];
  students: Student[];
  allocations: SeatAllocation[];
  invigilatorAssignments: Record<string, string[]>;
  shareCode?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublishedRoom {
  id: string;
  name: string;
  building: string;
  floor: string;
  rows: number;
  cols: number;
}

export interface PublishedEntry {
  roomId: string;
  roomName: string;
  floor: string;
  building: string;
  row: number;
  col: number;
  seatCode: string;
  rollNo: string;
  name?: string;
  department: string;
  subject: string;
}

export interface PublishedPlan {
  shareCode: string;
  ownerId: string;
  isActive: boolean;
  hideNames: boolean;
  title: string;
  sessionType: SessionType;
  date: string;
  timeSlot: string;
  institution: string;
  rooms: PublishedRoom[];
  entries: PublishedEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminGrant {
  uid: string;
  email: string;
  grantedBy: string;
  createdAt?: unknown;
}

export interface UploadRecord {
  id: string;
  ownerId: string;
  kind: UploadKind;
  fileName: string;
  storagePath: string;
  downloadUrl: string;
  contentType: string;
  sizeBytes: number;
  createdAt?: unknown;
}

export interface ConflictPair {
  roomId: string;
  roomName: string;
  seatA: string;
  seatB: string;
  rollA: string;
  rollB: string;
  department: string;
  type: 'horizontal' | 'vertical';
}

export interface AllocationResult {
  allocations: SeatAllocation[];
  unseated: Student[];
  conflicts: ConflictPair[];
  totalSeats: number;
}
