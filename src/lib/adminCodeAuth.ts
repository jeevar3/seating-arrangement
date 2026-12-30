const ADMIN_CRED_KEY = 'seatflow_local_admin_cred_v1';
const ADMIN_SESSION_KEY = 'seatflow_local_admin_session_v1';

interface StoredAdminCred {
  name: string;
  saltHex: string;
  hashHex: string;
  createdAtIso: string;
}

interface StoredAdminSession {
  name: string;
  signedInAtIso: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashCodeWithSalt(code: string, saltHex: string): Promise<string> {
  const normalized = code.trim();
  const encoder = new TextEncoder();
  const data = encoder.encode(`${saltHex}:${normalized}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return bytesToHex(new Uint8Array(digest));
  }
  throw new Error('Secure hashing is not supported in this browser.');
}

function generateSaltHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function getStoredAdminInfo(): { name: string } | null {
  try {
    const raw = localStorage.getItem(ADMIN_CRED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAdminCred>;
    if (typeof parsed.hashHex === 'string' && typeof parsed.saltHex === 'string') {
      return { name: typeof parsed.name === 'string' && parsed.name ? parsed.name : 'Admin' };
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}

export function hasLocalAdminCode(): boolean {
  return getStoredAdminInfo() !== null;
}

export async function registerLocalAdminCode(name: string, code: string): Promise<{ name: string }> {
  const cleanName = name.trim().slice(0, 80) || 'Admin';
  const cleanCode = code.trim();
  if (cleanCode.length < 4 || cleanCode.length > 32) {
    throw new Error('Unique code must be between 4 and 32 characters.');
  }
  const saltHex = generateSaltHex();
  const hashHex = await hashCodeWithSalt(cleanCode, saltHex);
  const cred: StoredAdminCred = {
    name: cleanName,
    saltHex,
    hashHex,
    createdAtIso: new Date().toISOString(),
  };
  localStorage.setItem(ADMIN_CRED_KEY, JSON.stringify(cred));
  const session: StoredAdminSession = { name: cleanName, signedInAtIso: new Date().toISOString() };
  localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
  return { name: cleanName };
}

export async function verifyLocalAdminCode(code: string): Promise<{ ok: boolean; name?: string }> {
  try {
    const raw = localStorage.getItem(ADMIN_CRED_KEY);
    if (!raw) return { ok: false };
    const parsed = JSON.parse(raw) as StoredAdminCred;
    if (!parsed.saltHex || !parsed.hashHex) return { ok: false };
    const candidateHash = await hashCodeWithSalt(code, parsed.saltHex);
    if (candidateHash !== parsed.hashHex) {
      return { ok: false };
    }
    const cleanName = parsed.name || 'Admin';
    const session: StoredAdminSession = { name: cleanName, signedInAtIso: new Date().toISOString() };
    localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
    return { ok: true, name: cleanName };
  } catch {
    return { ok: false };
  }
}

export function getLocalAdminSession(): { name: string } | null {
  try {
    const raw = localStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAdminSession>;
    if (typeof parsed.name === 'string' && parsed.name.trim()) {
      return { name: parsed.name };
    }
  } catch {
    // ignore
  }
  return null;
}

export function clearLocalAdminSession(): void {
  try {
    localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // ignore
  }
}

export function resetLocalAdminCode(): void {
  try {
    localStorage.removeItem(ADMIN_CRED_KEY);
    localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // ignore
  }
}
