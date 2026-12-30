import type { ExamSessionDraft, FacultyMember, Room, Student } from '../types';

export const SAMPLE_ROOMS: Room[] = [
  {
    id: 'room_lh_101',
    name: 'LH-101',
    building: 'Main Block',
    floor: '1st Floor',
    rows: 5,
    cols: 5,
    invigilatorsNeeded: 2,
  },
  {
    id: 'room_lh_102',
    name: 'LH-102',
    building: 'Main Block',
    floor: '1st Floor',
    rows: 5,
    cols: 5,
    invigilatorsNeeded: 2,
  },
  {
    id: 'room_sem_a',
    name: 'Seminar Hall A',
    building: 'Academic Block',
    floor: '2nd Floor',
    rows: 4,
    cols: 6,
    invigilatorsNeeded: 2,
  },
];

function makeBatch(
  dept: string,
  subject: string,
  prefix: string,
  count: number,
  names: string[]
): Student[] {
  return Array.from({ length: count }, (_, i) => {
    const num = String(i + 1).padStart(3, '0');
    const rollNo = `${prefix}${num}`;
    return {
      id: `stu_${rollNo.toLowerCase()}`,
      rollNo,
      name: names[i % names.length],
      department: dept,
      subject,
    };
  });
}

const CSE_NAMES = [
  'Arjun Karthik', 'Divya Nair', 'Pranav Menon', 'Keerthana S', 'Rohan Verma',
  'Nithya Balasubramanian', 'Siddharth Rao', 'Harini Krishnan', 'Karthikeyan M', 'Meenakshi P',
  'Abinav Raj', 'Shruti Kulkarni', 'Vigneshwaran T', 'Ananya Iyer', 'Deepak Kumar',
  'Sneha Sundaram', 'Varun Prakash', 'Pavithra R',
];

const ECE_NAMES = [
  'Gokulnath V', 'Priya Dharshini', 'Naveen Kumar', 'Lavanya G', 'Rakesh Babu',
  'Sowmya Ramesh', 'Dinesh Shankar', 'Aishwarya N', 'Surya Prakash', 'Kaviya S',
  'Manoj Kumar', 'Janani V', 'Harish K', 'Revathi M', 'Ashwin Dev',
  'Swathi B', 'Kishore P', 'Bhavani R',
];

const MECH_NAMES = [
  'Senthil Nathan', 'Bala Murugan', 'Pradeep Kumar', 'Vasanth S', 'Gowtham R',
  'Aravindhan K', 'Santhosh M', 'Rajeshwaran P', 'Jeevan T', 'Muthu Kumar',
  'Saravanan V', 'Nirmal Raj', 'Vijay Anand', 'Sudharsan K', 'Tharun G',
  'Yogeshwaran B', 'Hariharan D',
];

const IT_NAMES = [
  'Soundarya K', 'Rithika M', 'Adithya S', 'Ishwarya R', 'Srinivas V',
  'Tejaswini P', 'Akash N', 'Monisha D', 'Rohith G', 'Vaishnavi B',
  'Nandha Kumar', 'Pooja S', 'Kavin Raj', 'Hema Latha', 'Shyam Prasad',
];

export const SAMPLE_STUDENTS: Student[] = [
  ...makeBatch('CSE', 'Data Structures', '24CS', 18, CSE_NAMES),
  ...makeBatch('ECE', 'Digital Circuits', '24EC', 18, ECE_NAMES),
  ...makeBatch('MECH', 'Thermodynamics', '24ME', 17, MECH_NAMES),
  ...makeBatch('IT', 'Operating Systems', '24IT', 15, IT_NAMES),
];

export const SAMPLE_FACULTY: FacultyMember[] = [
  { id: 'fac_01', ownerId: 'local', name: 'Dr. R. Subramanian', department: 'PHYSICS', phone: '98420-11201' },
  { id: 'fac_02', ownerId: 'local', name: 'Prof. K. Kavitha', department: 'MATHS', phone: '98420-11202' },
  { id: 'fac_03', ownerId: 'local', name: 'Prof. M. Senthil', department: 'ENGLISH', phone: '98420-11203' },
  { id: 'fac_04', ownerId: 'local', name: 'Dr. S. Padmapriya', department: 'CHEM', phone: '98420-11204' },
  { id: 'fac_05', ownerId: 'local', name: 'Prof. A. Arvind', department: 'CIVIL', phone: '98420-11205' },
  { id: 'fac_06', ownerId: 'local', name: 'Prof. L. Gayathri', department: 'EEE', phone: '98420-11206' },
  { id: 'fac_07', ownerId: 'local', name: 'Dr. N. Prakash', department: 'MBA', phone: '98420-11207' },
  { id: 'fac_08', ownerId: 'local', name: 'Prof. V. Deepa', department: 'CSE', phone: '98420-11208' },
];

export function createSampleDraft(): ExamSessionDraft {
  return {
    id: 'session_sample_fn',
    title: 'End-Semester Examination — Cycle II',
    sessionType: 'FN',
    date: new Date().toISOString().slice(0, 10),
    timeSlot: '09:30 AM – 12:30 PM',
    institution: 'K.S.R. College of Engineering',
    strategy: 'zigzag',
    rooms: SAMPLE_ROOMS.map((r) => ({ ...r })),
    students: SAMPLE_STUDENTS.map((s) => ({ ...s })),
    allocations: [],
    invigilatorAssignments: {},
    shareCode: 'SF-DEMO26',
    hideNames: false,
    updatedAtIso: new Date().toISOString(),
  };
}
