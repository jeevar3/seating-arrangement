import {
  LIMITS,
  type AllocationResult,
  type AllocationStrategy,
  type ConflictPair,
  type ExamSessionDraft,
  type FacultyMember,
  type PublishedEntry,
  type Room,
  type SeatAllocation,
  type Student,
} from '../types';

export interface DeptTheme {
  bg: string;
  text: string;
  border: string;
  swatch: string;
  printBg: string;
}

const DEPT_PALETTE: DeptTheme[] = [
  { bg: 'bg-blue-50', text: 'text-blue-900', border: 'border-blue-200', swatch: '#1d4ed8', printBg: '#eff6ff' },
  { bg: 'bg-emerald-50', text: 'text-emerald-900', border: 'border-emerald-200', swatch: '#047857', printBg: '#ecfdf5' },
  { bg: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-200', swatch: '#b45309', printBg: '#fffbeb' },
  { bg: 'bg-rose-50', text: 'text-rose-900', border: 'border-rose-200', swatch: '#be123c', printBg: '#fff1f2' },
  { bg: 'bg-indigo-50', text: 'text-indigo-900', border: 'border-indigo-200', swatch: '#4338ca', printBg: '#eef2ff' },
  { bg: 'bg-teal-50', text: 'text-teal-900', border: 'border-teal-200', swatch: '#0f766e', printBg: '#f0fdfa' },
  { bg: 'bg-orange-50', text: 'text-orange-900', border: 'border-orange-200', swatch: '#c2410c', printBg: '#fff7ed' },
  { bg: 'bg-slate-100', text: 'text-slate-900', border: 'border-slate-300', swatch: '#334155', printBg: '#f1f5f9' },
];

export function buildDeptThemeMap(departments: string[]): Record<string, DeptTheme> {
  const unique = Array.from(new Set(departments.map((d) => d.trim().toUpperCase()).filter(Boolean))).sort();
  const map: Record<string, DeptTheme> = {};
  unique.forEach((dept, idx) => {
    map[dept] = DEPT_PALETTE[idx % DEPT_PALETTE.length];
  });
  return map;
}

export function getDeptTheme(map: Record<string, DeptTheme>, dept: string): DeptTheme {
  return map[dept.trim().toUpperCase()] ?? DEPT_PALETTE[DEPT_PALETTE.length - 1];
}

export function buildSeatCode(row: number, col: number): string {
  // Row A..Z, AA.. then 1-indexed column
  let r = row;
  let label = '';
  do {
    label = String.fromCharCode(65 + (r % 26)) + label;
    r = Math.floor(r / 26) - 1;
  } while (r >= 0);
  return `${label}${col + 1}`;
}

export function generateSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'id';
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  return `${cleanPrefix}_${ts}_${rand}`.slice(0, LIMITS.MAX_ID_LEN);
}

export function generateShareCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `SF-${suffix}`;
}

export function sanitizeShareCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, LIMITS.MAX_SHARE_CODE_LEN);
}

export function isValidShareCode(code: string): boolean {
  return (
    code.length >= LIMITS.MIN_SHARE_CODE_LEN &&
    code.length <= LIMITS.MAX_SHARE_CODE_LEN &&
    LIMITS.SHARE_CODE_PATTERN.test(code)
  );
}

function groupByDepartment(students: Student[]): Map<string, Student[]> {
  const map = new Map<string, Student[]>();
  const sorted = [...students].sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
  for (const s of sorted) {
    const key = (s.department || 'GEN').trim().toUpperCase();
    const list = map.get(key) ?? [];
    list.push({ ...s, department: key });
    map.set(key, list);
  }
  return map;
}

function orderedSeatsForRoom(room: Room, strategy: AllocationStrategy): Array<{ row: number; col: number }> {
  const seats: Array<{ row: number; col: number }> = [];
  if (strategy === 'column') {
    for (let c = 0; c < room.cols; c++) {
      for (let r = 0; r < room.rows; r++) {
        seats.push({ row: r, col: c });
      }
    }
  } else if (strategy === 'zigzag') {
    for (let r = 0; r < room.rows; r++) {
      if (r % 2 === 0) {
        for (let c = 0; c < room.cols; c++) {
          seats.push({ row: r, col: c });
        }
      } else {
        for (let c = room.cols - 1; c >= 0; c--) {
          seats.push({ row: r, col: c });
        }
      }
    }
  } else {
    for (let r = 0; r < room.rows; r++) {
      for (let c = 0; c < room.cols; c++) {
        seats.push({ row: r, col: c });
      }
    }
  }
  return seats;
}

export function detectConflicts(rooms: Room[], allocations: SeatAllocation[]): ConflictPair[] {
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const gridMap = new Map<string, SeatAllocation>();

  for (const alloc of allocations) {
    gridMap.set(`${alloc.roomId}:${alloc.row}:${alloc.col}`, alloc);
  }

  const conflicts: ConflictPair[] = [];
  for (const alloc of allocations) {
    const room = roomMap.get(alloc.roomId);
    const roomName = room?.name ?? alloc.roomId;
    const dept = alloc.department.toUpperCase();

    const right = gridMap.get(`${alloc.roomId}:${alloc.row}:${alloc.col + 1}`);
    if (right && right.department.toUpperCase() === dept) {
      conflicts.push({
        roomId: alloc.roomId,
        roomName,
        seatA: alloc.seatCode,
        seatB: right.seatCode,
        rollA: alloc.rollNo,
        rollB: right.rollNo,
        department: dept,
        type: 'horizontal',
      });
    }

    const below = gridMap.get(`${alloc.roomId}:${alloc.row + 1}:${alloc.col}`);
    if (below && below.department.toUpperCase() === dept) {
      conflicts.push({
        roomId: alloc.roomId,
        roomName,
        seatA: alloc.seatCode,
        seatB: below.seatCode,
        rollA: alloc.rollNo,
        rollB: below.rollNo,
        department: dept,
        type: 'vertical',
      });
    }
  }

  return conflicts;
}

export function allocateSeats(
  rooms: Room[],
  students: Student[],
  strategy: AllocationStrategy
): AllocationResult {
  const totalSeats = rooms.reduce((sum, r) => sum + Math.max(0, r.rows * r.cols), 0);
  const deptPools = groupByDepartment(students);
  const allocations: SeatAllocation[] = [];
  const placedIds = new Set<string>();

  for (const room of rooms) {
    const seatOrder = orderedSeatsForRoom(room, strategy);
    const roomGrid = new Map<string, string>(); // "r:c" -> dept

    for (const { row, col } of seatOrder) {
      // Find available departments sorted by largest remaining count
      const available = Array.from(deptPools.entries())
        .filter(([, list]) => list.length > 0)
        .sort((a, b) => b[1].length - a[1].length);

      if (available.length === 0) break;

      const orthogonalNeighbors = [
        roomGrid.get(`${row - 1}:${col}`),
        roomGrid.get(`${row + 1}:${col}`),
        roomGrid.get(`${row}:${col - 1}`),
        roomGrid.get(`${row}:${col + 1}`),
      ].filter(Boolean) as string[];

      const diagonalNeighbors = [
        roomGrid.get(`${row - 1}:${col - 1}`),
        roomGrid.get(`${row - 1}:${col + 1}`),
        roomGrid.get(`${row + 1}:${col - 1}`),
        roomGrid.get(`${row + 1}:${col + 1}`),
      ].filter(Boolean) as string[];

      let chosenDept = available[0][0];

      if (strategy === 'zigzag' || strategy === 'column') {
        // Score each available dept: strongly penalize orthogonal match, mildly penalize diagonal match,
        // and prefer larger remaining pools to avoid leftover single-dept clumping at the end.
        let bestScore = Number.POSITIVE_INFINITY;
        for (const [dept, list] of available) {
          const orthoHits = orthogonalNeighbors.filter((n) => n === dept).length;
          const diagHits = diagonalNeighbors.filter((n) => n === dept).length;
          const score = orthoHits * 100 + diagHits * 10 - list.length * 0.5;
          if (score < bestScore) {
            bestScore = score;
            chosenDept = dept;
          }
        }
      } else {
        // Simple round-robin row strategy: pick largest pool that doesn't match left neighbor if possible
        const leftDept = roomGrid.get(`${row}:${col - 1}`);
        const nonMatching = available.find(([dept]) => dept !== leftDept);
        chosenDept = nonMatching ? nonMatching[0] : available[0][0];
      }

      const pool = deptPools.get(chosenDept);
      const student = pool?.shift();
      if (!student) continue;

      roomGrid.set(`${row}:${col}`, chosenDept);
      placedIds.add(student.id);

      allocations.push({
        roomId: room.id,
        row,
        col,
        seatCode: buildSeatCode(row, col),
        studentId: student.id,
        rollNo: student.rollNo,
        name: student.name,
        department: chosenDept,
        subject: student.subject || chosenDept,
      });
    }
  }

  const unseated = students.filter((s) => !placedIds.has(s.id));
  const conflicts = detectConflicts(rooms, allocations);

  return { allocations, unseated, conflicts, totalSeats };
}

export function autoAssignInvigilators(
  rooms: Room[],
  faculty: FacultyMember[],
  allocations: SeatAllocation[]
): Record<string, string[]> {
  const assignments: Record<string, string[]> = {};
  if (faculty.length === 0) return assignments;

  const usageCount = new Map<string, number>();
  faculty.forEach((f) => usageCount.set(f.id, 0));

  for (const room of rooms) {
    const needed = Math.max(0, Math.min(4, room.invigilatorsNeeded || 1));
    const roomDepts = new Set(
      allocations.filter((a) => a.roomId === room.id).map((a) => a.department.toUpperCase())
    );

    const chosen: string[] = [];
    for (let i = 0; i < needed; i++) {
      const candidates = faculty
        .filter((f) => !chosen.includes(f.id))
        .sort((a, b) => {
          const aSameDept = roomDepts.has(a.department.toUpperCase()) ? 1 : 0;
          const bSameDept = roomDepts.has(b.department.toUpperCase()) ? 1 : 0;
          const aUse = usageCount.get(a.id) ?? 0;
          const bUse = usageCount.get(b.id) ?? 0;
          if (aUse !== bUse) return aUse - bUse;
          if (aSameDept !== bSameDept) return aSameDept - bSameDept;
          return a.name.localeCompare(b.name);
        });

      const pick = candidates[0];
      if (!pick) break;
      chosen.push(pick.id);
      usageCount.set(pick.id, (usageCount.get(pick.id) ?? 0) + 1);
    }
    assignments[room.id] = chosen;
  }

  return assignments;
}

export function parseCsvStudents(rawText: string): { students: Student[]; skipped: number } {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return { students: [], skipped: 0 };

  const parseLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const firstCells = parseLine(lines[0]).map((c) => c.toLowerCase());
  const looksLikeHeader = firstCells.some(
    (h) =>
      h.includes('roll') ||
      h.includes('reg') ||
      h.includes('name') ||
      h.includes('dept') ||
      h.includes('department') ||
      h.includes('branch') ||
      h.includes('subject')
  );

  let rollIdx = 0;
  let nameIdx = 1;
  let deptIdx = 2;
  let subjIdx = 3;
  let startRow = 0;

  if (looksLikeHeader) {
    startRow = 1;
    const findIdx = (terms: string[]) => firstCells.findIndex((h) => terms.some((t) => h.includes(t)));
    const foundRoll = findIdx(['roll', 'reg', 'id', 'usn']);
    const foundName = findIdx(['name', 'student']);
    const foundDept = findIdx(['dept', 'department', 'branch', 'program']);
    const foundSubj = findIdx(['subject', 'course', 'paper']);
    rollIdx = foundRoll >= 0 ? foundRoll : 0;
    nameIdx = foundName >= 0 ? foundName : -1;
    deptIdx = foundDept >= 0 ? foundDept : -1;
    subjIdx = foundSubj >= 0 ? foundSubj : -1;
  }

  const students: Student[] = [];
  const seenRolls = new Set<string>();
  let skipped = 0;

  for (let i = startRow; i < lines.length; i++) {
    const cols = parseLine(lines[i]);
    const rollNo = (cols[rollIdx] ?? '').trim().toUpperCase().slice(0, 32);
    if (!rollNo || seenRolls.has(rollNo)) {
      skipped++;
      continue;
    }
    seenRolls.add(rollNo);

    const name = (nameIdx >= 0 ? cols[nameIdx] ?? '' : '').trim().slice(0, 80) || rollNo;
    const rawDept = (deptIdx >= 0 ? cols[deptIdx] ?? '' : '').trim().toUpperCase();
    const inferredDept = rawDept || rollNo.replace(/[^A-Z]/g, '').slice(0, 6) || 'GEN';
    const department = inferredDept.slice(0, LIMITS.MAX_DEPT_LEN);
    const subject = (subjIdx >= 0 ? cols[subjIdx] ?? '' : '').trim().slice(0, 64) || department;

    students.push({
      id: generateSafeId(`stu_${i}`),
      rollNo,
      name,
      department,
      subject,
    });

    if (students.length >= LIMITS.MAX_STUDENTS) break;
  }

  return { students, skipped };
}

export function generateRollRangeStudents(
  prefix: string,
  startNum: number,
  endNum: number,
  department: string,
  subject: string,
  padWidth = 3
): Student[] {
  const cleanPrefix = prefix.trim().toUpperCase().slice(0, 20);
  const cleanDept = department.trim().toUpperCase().slice(0, LIMITS.MAX_DEPT_LEN) || 'GEN';
  const cleanSubj = subject.trim().slice(0, 64) || cleanDept;
  const from = Math.max(0, Math.min(startNum, endNum));
  const to = Math.max(startNum, endNum);
  const count = Math.min(to - from + 1, LIMITS.MAX_STUDENTS);

  const out: Student[] = [];
  for (let i = 0; i < count; i++) {
    const num = String(from + i).padStart(Math.max(1, padWidth), '0');
    const rollNo = `${cleanPrefix}${num}`.slice(0, 32);
    out.push({
      id: generateSafeId(`rng_${i}`),
      rollNo,
      name: rollNo,
      department: cleanDept,
      subject: cleanSubj,
    });
  }
  return out;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildMasterCsv(draft: ExamSessionDraft): string {
  const roomMap = new Map(draft.rooms.map((r) => [r.id, r]));
  const header = ['Room', 'Building', 'Floor', 'Seat', 'Row', 'Column', 'Roll No', 'Name', 'Department', 'Subject'];
  const rows = [...draft.allocations]
    .sort((a, b) => {
      const ra = roomMap.get(a.roomId)?.name ?? a.roomId;
      const rb = roomMap.get(b.roomId)?.name ?? b.roomId;
      if (ra !== rb) return ra.localeCompare(rb, undefined, { numeric: true });
      if (a.row !== b.row) return a.row - b.row;
      return a.col - b.col;
    })
    .map((a) => {
      const room = roomMap.get(a.roomId);
      return [
        room?.name ?? a.roomId,
        room?.building ?? '',
        room?.floor ?? '',
        a.seatCode,
        a.row + 1,
        a.col + 1,
        a.rollNo,
        a.name,
        a.department,
        a.subject,
      ].map(escapeCsvCell).join(',');
    });
  return [header.join(','), ...rows].join('\n');
}

export function buildDutyRosterCsv(
  rooms: Room[],
  faculty: FacultyMember[],
  assignments: Record<string, string[]>
): string {
  const facMap = new Map(faculty.map((f) => [f.id, f]));
  const header = ['Room', 'Building', 'Floor', 'Required', 'Invigilator Name', 'Department', 'Phone'];
  const rows: string[] = [];
  for (const room of rooms) {
    const ids = assignments[room.id] ?? [];
    if (ids.length === 0) {
      rows.push([room.name, room.building, room.floor, room.invigilatorsNeeded, 'Unassigned', '', ''].map(escapeCsvCell).join(','));
    } else {
      for (const id of ids) {
        const f = facMap.get(id);
        rows.push([
          room.name,
          room.building,
          room.floor,
          room.invigilatorsNeeded,
          f?.name ?? id,
          f?.department ?? '',
          f?.phone ?? '',
        ].map(escapeCsvCell).join(','));
      }
    }
  }
  return [header.join(','), ...rows].join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/csv;charset=utf-8;'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildPublishedEntries(draft: ExamSessionDraft, hideNames: boolean): PublishedEntry[] {
  const roomMap = new Map(draft.rooms.map((r) => [r.id, r]));
  return draft.allocations.slice(0, LIMITS.MAX_ENTRIES).map((a) => {
    const room = roomMap.get(a.roomId);
    const entry: PublishedEntry = {
      roomId: a.roomId,
      roomName: (room?.name ?? a.roomId).slice(0, 60),
      floor: (room?.floor ?? '').slice(0, 40),
      building: (room?.building ?? '').slice(0, 60),
      row: a.row,
      col: a.col,
      seatCode: a.seatCode,
      rollNo: a.rollNo,
      department: a.department,
      subject: a.subject,
    };
    if (!hideNames) {
      entry.name = a.name;
    }
    return entry;
  });
}

export function summarizeRollRanges(allocations: SeatAllocation[]): Array<{ department: string; count: number; from: string; to: string }> {
  const grouped = new Map<string, string[]>();
  for (const a of allocations) {
    const list = grouped.get(a.department) ?? [];
    list.push(a.rollNo);
    grouped.set(a.department, list);
  }
  return Array.from(grouped.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([department, rolls]) => {
      const sorted = [...rolls].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      return {
        department,
        count: sorted.length,
        from: sorted[0] ?? '',
        to: sorted[sorted.length - 1] ?? '',
      };
    });
}

// --- Guided Department Roll Range Helpers ---

export interface RollParts {
  prefix: string;
  num: number;
  padWidth: number;
}

export function parseRollParts(rawRoll: string): RollParts | null {
  const clean = rawRoll.trim().toUpperCase();
  const match = clean.match(/^(.*?)(\d+)$/);
  if (!match) return null;
  const prefix = match[1];
  const digits = match[2];
  const num = Number.parseInt(digits, 10);
  if (!Number.isFinite(num)) return null;
  return { prefix, num, padWidth: digits.length };
}

export function computeEndRollNo(startRoll: string, count: number): string {
  const parts = parseRollParts(startRoll);
  if (!parts || count < 1) return '';
  const endNum = parts.num + Math.max(0, Math.floor(count) - 1);
  return `${parts.prefix}${String(endNum).padStart(parts.padWidth, '0')}`;
}

export function computeCountFromRolls(startRoll: string, endRoll: string): number | null {
  const s = parseRollParts(startRoll);
  const e = parseRollParts(endRoll);
  if (!s || !e || s.prefix !== e.prefix) return null;
  if (e.num < s.num) return null;
  return Math.min(LIMITS.MAX_STUDENTS, e.num - s.num + 1);
}

export function buildStudentsFromRollRange(
  startRoll: string,
  endRoll: string,
  department: string,
  subject = ''
): Student[] {
  const cleanDept = department.trim().toUpperCase().slice(0, LIMITS.MAX_DEPT_LEN) || 'GEN';
  const cleanSubj = subject.trim().slice(0, 64) || cleanDept;
  const s = parseRollParts(startRoll);
  const e = parseRollParts(endRoll);
  if (!s) return [];
  const finalEnd = e && e.prefix === s.prefix && e.num >= s.num ? e.num : s.num;
  const width = Math.max(s.padWidth, e?.padWidth ?? 1);
  const count = Math.min(finalEnd - s.num + 1, LIMITS.MAX_STUDENTS);

  const students: Student[] = [];
  for (let i = 0; i < count; i++) {
    const rollNo = `${s.prefix}${String(s.num + i).padStart(width, '0')}`.slice(0, 32);
    students.push({
      id: generateSafeId(`stu_${cleanDept.toLowerCase()}_${i}`),
      rollNo,
      name: rollNo,
      department: cleanDept,
      subject: cleanSubj,
    });
  }
  return students;
}

// --- Late-Entry Nearest Valid Bench (Zero Reshuffle) ---

export interface EmptyBenchCandidate {
  room: Room;
  row: number;
  col: number;
  seatCode: string;
  orthoConflicts: number;
  diagConflicts: number;
}

export function findNearestValidEmptyBench(
  rooms: Room[],
  allocations: SeatAllocation[],
  department: string
): EmptyBenchCandidate | null {
  const cleanDept = department.trim().toUpperCase();
  const occupied = new Map<string, SeatAllocation>();
  for (const a of allocations) {
    occupied.set(`${a.roomId}:${a.row}:${a.col}`, a);
  }

  let best: EmptyBenchCandidate | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let roomIdx = 0; roomIdx < rooms.length; roomIdx++) {
    const room = rooms[roomIdx];
    for (let row = 0; row < room.rows; row++) {
      for (let col = 0; col < room.cols; col++) {
        if (occupied.has(`${room.id}:${row}:${col}`)) continue;

        const orthoNeighbors = [
          occupied.get(`${room.id}:${row - 1}:${col}`),
          occupied.get(`${room.id}:${row + 1}:${col}`),
          occupied.get(`${room.id}:${row}:${col - 1}`),
          occupied.get(`${room.id}:${row}:${col + 1}`),
        ].filter(Boolean) as SeatAllocation[];

        const diagNeighbors = [
          occupied.get(`${room.id}:${row - 1}:${col - 1}`),
          occupied.get(`${room.id}:${row - 1}:${col + 1}`),
          occupied.get(`${room.id}:${row + 1}:${col - 1}`),
          occupied.get(`${room.id}:${row + 1}:${col + 1}`),
        ].filter(Boolean) as SeatAllocation[];

        const orthoConflicts = orthoNeighbors.filter((n) => n.department.toUpperCase() === cleanDept).length;
        const diagConflicts = diagNeighbors.filter((n) => n.department.toUpperCase() === cleanDept).length;

        // Heavily prioritize benches with zero orthogonal same-department neighbors,
        // then minimal diagonal overlap, then earliest room/row/col.
        const score = orthoConflicts * 10000 + diagConflicts * 1000 + roomIdx * 50 + row * 5 + col;
        if (score < bestScore) {
          bestScore = score;
          best = {
            room,
            row,
            col,
            seatCode: buildSeatCode(row, col),
            orthoConflicts,
            diagConflicts,
          };
        }
      }
    }
  }

  return best;
}

export function parseQuickFacultyList(rawText: string, defaultDept = 'GEN'): Array<{ name: string; department: string }> {
  const entries = rawText
    .split(/[\n,;]+/)
    .map((line) => line.trim())
    .filter(Boolean);

  return entries
    .map((entry) => {
      // Supports "Dr. Kumar (MATHS)" or "Dr. Kumar - MATHS" or "Dr. Kumar"
      const parenMatch = entry.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      if (parenMatch) {
        return {
          name: parenMatch[1].trim().slice(0, LIMITS.MAX_DISPLAY_NAME_LEN),
          department: parenMatch[2].trim().toUpperCase().slice(0, LIMITS.MAX_DEPT_LEN) || defaultDept,
        };
      }
      const dashMatch = entry.match(/^(.+?)\s+-\s+([A-Za-z0-9&]{2,12})$/);
      if (dashMatch) {
        return {
          name: dashMatch[1].trim().slice(0, LIMITS.MAX_DISPLAY_NAME_LEN),
          department: dashMatch[2].trim().toUpperCase().slice(0, LIMITS.MAX_DEPT_LEN) || defaultDept,
        };
      }
      return {
        name: entry.slice(0, LIMITS.MAX_DISPLAY_NAME_LEN),
        department: defaultDept.toUpperCase().slice(0, LIMITS.MAX_DEPT_LEN) || 'GEN',
      };
    })
    .filter((f) => f.name.length > 0);
}

