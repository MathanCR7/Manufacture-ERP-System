const ExcelJS = require('exceljs');
const prisma = require('../../database/prisma');
const {
  USER_MINI_SELECT,
  toIstDateStr,
  toIstTimeStr,
  getDateRangeArray,
  getDayOfWeek,
  parseJsonArray,
  isHolidayApplicableToEmployee,
  buildError,
} = require('./hrm.helpers');
const employeesService = require('./hrm.employees.service');

const REPORT_CATALOG = [
  { key: 'employees', name: 'Employee Master Report', description: 'Synced User Management + HRM Profile, access control, department, shift & statutory data' },
  { key: 'attendance', name: 'Attendance Logs Report', description: 'Check-in/out times, GPS locations, shift, late & overtime minutes, work mode and notes' },
  { key: 'muster-roll', name: 'Monthly Muster Roll', description: 'Employee × Day matrix (P / L / A / LV / H / WO) with payable days summary' },
  { key: 'shift-roster', name: 'Shift Roster Report', description: 'Assigned shifts across employees and selected date range' },
  { key: 'leave-balances', name: 'Leave Balance Report', description: 'Allocated, carry forward, used, pending & available leave quota per employee' },
  { key: 'leave-requests', name: 'Leave Requests Report', description: 'Full history of leave applications, approvals, rejections and reasons' },
  { key: 'time-logs', name: 'Time Logs & Timesheets Report', description: 'Project/job hours logged, billable breakdown and approval status' },
  { key: 'onboarding', name: 'Onboarding Tracker Report', description: 'Access type, onboarding checklist completion %, BGV status and offer details' },
  { key: 'login-sessions', name: 'Login Sessions Report', description: 'ERP login/logout session timeline and IP addresses' },
];

function fmtMins(mins) {
  if (mins === null || mins === undefined) return '—';
  const m = Math.max(0, Number(mins) || 0);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}h ${String(rem).padStart(2, '0')}m`;
}

function fmtDateOnly(val) {
  if (!val) return '';
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '' : toIstDateStr(d);
}

async function generateReportData(reportKey, query = {}) {
  const today = toIstDateStr();
  const monthStart = `${today.slice(0, 7)}-01`;
  const fromDate = query.fromDate || monthStart;
  const toDate = query.toDate || today;
  const year = Number(query.year) || Number(fromDate.slice(0, 4)) || new Date().getFullYear();
  const access = query.access || 'ALL';
  const department = query.department || 'ALL';
  const userId = query.userId || 'ALL';

  if (reportKey === 'employees') {
    const items = await employeesService.listEmployees({ includeInactive: 'true', access, department });
    const columns = [
      { key: 'empId', header: 'Emp ID', width: 12 },
      { key: 'name', header: 'Full Name', width: 24 },
      { key: 'accessType', header: 'Access Control', width: 18 },
      { key: 'role', header: 'Role', width: 20 },
      { key: 'department', header: 'Department', width: 20 },
      { key: 'designation', header: 'Designation', width: 24 },
      { key: 'shift', header: 'Default Shift', width: 18 },
      { key: 'manager', header: 'Reporting Manager', width: 22 },
      { key: 'employmentType', header: 'Employment Type', width: 16 },
      { key: 'workLocation', header: 'Work Location', width: 16 },
      { key: 'contactNo', header: 'Phone', width: 16 },
      { key: 'email', header: 'Email', width: 26 },
      { key: 'doj', header: 'Date of Joining', width: 14 },
      { key: 'dob', header: 'Date of Birth', width: 14 },
      { key: 'gender', header: 'Gender', width: 10 },
      { key: 'bloodGroup', header: 'Blood Group', width: 12 },
      { key: 'aadhar', header: 'Aadhaar', width: 18 },
      { key: 'pan', header: 'PAN', width: 14 },
      { key: 'epfoNo', header: 'EPFO No', width: 18 },
      { key: 'esiNo', header: 'ESI No', width: 16 },
      { key: 'bankName', header: 'Bank Name', width: 20 },
      { key: 'bankAccountNo', header: 'Bank Account No', width: 20 },
      { key: 'bankIfsc', header: 'IFSC', width: 14 },
      { key: 'grossPay', header: 'Gross Pay', width: 14 },
      { key: 'yearlyCtc', header: 'Yearly CTC', width: 14 },
      { key: 'onboardingStatus', header: 'Onboarding Status', width: 18 },
      { key: 'status', header: 'Active', width: 10 },
    ];
    const rows = items.map((e) => ({
      empId: e.empId || '—',
      name: e.name,
      accessType: e.hasAppAccess ? 'With App Access' : 'Without App Access',
      role: String(e.role || '').replace(/_/g, ' '),
      department: e.profile?.department || '',
      designation: e.profile?.designation || '',
      shift: e.profile?.defaultShift ? `${e.profile.defaultShift.name} (${e.profile.defaultShift.startTime}-${e.profile.defaultShift.endTime})` : '',
      manager: e.profile?.reportingManager?.name || '',
      employmentType: e.profile?.employmentType || 'FULL_TIME',
      workLocation: e.profile?.workLocation || 'Main Plant',
      contactNo: e.contactNo || '',
      email: e.email || '',
      doj: fmtDateOnly(e.doj),
      dob: fmtDateOnly(e.dob),
      gender: e.gender || '',
      bloodGroup: e.bloodGroup || '',
      aadhar: e.aadhar || '',
      pan: e.pan || '',
      epfoNo: e.epfoNo || '',
      esiNo: e.esiNo || '',
      bankName: e.bankName || '',
      bankAccountNo: e.bankAccountNo || '',
      bankIfsc: e.bankIfsc || '',
      grossPay: e.grossPay ?? '',
      yearlyCtc: e.yearlyCtc ?? '',
      onboardingStatus: e.profile?.onboardingStatus || '',
      status: e.isActive ? 'Active' : 'Inactive',
    }));
    return { key: reportKey, title: 'Employee Master Report', columns, rows };
  }

  if (reportKey === 'attendance') {
    const where = {
      checkIn: {
        gte: new Date(`${fromDate}T00:00:00`),
        lte: new Date(`${toDate}T23:59:59`),
      },
    };
    if (userId && userId !== 'ALL') where.userId = userId;
    const logs = await prisma.attendanceLog.findMany({
      where,
      include: { user: { select: { ...USER_MINI_SELECT, hrmProfile: true } }, shift: true },
      orderBy: { checkIn: 'desc' },
    });
    const columns = [
      { key: 'workDate', header: 'Date', width: 13 },
      { key: 'empId', header: 'Emp ID', width: 12 },
      { key: 'name', header: 'Employee', width: 22 },
      { key: 'accessType', header: 'Access', width: 14 },
      { key: 'department', header: 'Department', width: 18 },
      { key: 'shift', header: 'Shift', width: 18 },
      { key: 'checkInTime', header: 'Check-In Time', width: 14 },
      { key: 'checkInLocation', header: 'Check-In Location', width: 32 },
      { key: 'checkOutTime', header: 'Check-Out Time', width: 14 },
      { key: 'checkOutLocation', header: 'Check-Out Location', width: 32 },
      { key: 'duration', header: 'Worked Duration', width: 15 },
      { key: 'lateMinutes', header: 'Late (min)', width: 12 },
      { key: 'overtimeMinutes', header: 'OT (min)', width: 12 },
      { key: 'workMode', header: 'Work Mode', width: 12 },
      { key: 'status', header: 'Status', width: 12 },
      { key: 'source', header: 'Source', width: 14 },
      { key: 'note', header: 'Note', width: 26 },
    ];
    const filtered = logs.filter((l) => {
      if (access === 'WITH_ACCESS' && l.user?.hasAppAccess === false) return false;
      if (access === 'WITHOUT_ACCESS' && l.user?.hasAppAccess !== false) return false;
      if (department !== 'ALL' && String(l.user?.hrmProfile?.department || '').toLowerCase() !== department.toLowerCase()) return false;
      return true;
    });
    const rows = filtered.map((l) => ({
      workDate: l.workDate || toIstDateStr(l.checkIn),
      empId: l.user?.empId || '—',
      name: l.user?.name || '—',
      accessType: l.user?.hasAppAccess === false ? 'No Access' : 'App Access',
      department: l.user?.hrmProfile?.department || '',
      shift: l.shiftName || l.shift?.name || 'General',
      checkInTime: toIstTimeStr(l.checkIn),
      checkInLocation: l.checkInLocation || (l.checkInLat ? `${l.checkInLat}, ${l.checkInLng}` : '—'),
      checkOutTime: l.checkOut ? toIstTimeStr(l.checkOut) : 'Active',
      checkOutLocation: l.checkOutLocation || (l.checkOutLat ? `${l.checkOutLat}, ${l.checkOutLng}` : '—'),
      duration: l.checkOut ? fmtMins(l.duration) : 'Running',
      lateMinutes: l.lateMinutes || 0,
      overtimeMinutes: l.overtimeMinutes || 0,
      workMode: l.workMode || 'OFFICE',
      status: l.status || 'PRESENT',
      source: l.source || 'WEB',
      note: l.note || l.checkInNote || '',
    }));
    return { key: reportKey, title: `Attendance Logs (${fromDate} to ${toDate})`, columns, rows };
  }

  if (reportKey === 'muster-roll') {
    const dates = getDateRangeArray(fromDate, toDate).slice(0, 62);
    const [users, profiles, shifts, assignments, logs, holidays, leaves] = await Promise.all([
      prisma.user.findMany({ where: { isActive: true }, select: USER_MINI_SELECT, orderBy: { empId: 'asc' } }),
      prisma.hrmEmployeeProfile.findMany({ include: { defaultShift: true } }),
      prisma.hrmShift.findMany(),
      prisma.hrmShiftAssignment.findMany({ where: { date: { in: dates } }, include: { shift: true } }),
      prisma.attendanceLog.findMany({ where: { workDate: { in: dates } } }),
      prisma.hrmHoliday.findMany({ where: { date: { lte: toDate } } }),
      prisma.hrmLeaveRequest.findMany({ where: { status: 'APPROVED', startDate: { lte: toDate }, endDate: { gte: fromDate } }, include: { leaveType: true } }),
    ]);
    const profMap = new Map(profiles.map((p) => [p.userId, p]));
    const assignMap = new Map(assignments.map((a) => [`${a.userId}_${a.date}`, a.shift]));
    const defShift = shifts.find((s) => s.isDefault) || shifts[0] || null;

    const columns = [
      { key: 'empId', header: 'Emp ID', width: 11 },
      { key: 'name', header: 'Employee', width: 22 },
      { key: 'department', header: 'Department', width: 17 },
      ...dates.map((d) => ({ key: d, header: d.slice(8, 10), width: 5 })),
      { key: 'present', header: 'P', width: 6 },
      { key: 'late', header: 'L', width: 6 },
      { key: 'absent', header: 'A', width: 6 },
      { key: 'leave', header: 'LV', width: 6 },
      { key: 'holiday', header: 'H', width: 6 },
      { key: 'weekend', header: 'WO', width: 6 },
      { key: 'payable', header: 'Payable', width: 9 },
    ];

    const filteredUsers = users.filter((u) => {
      if (access === 'WITH_ACCESS' && u.hasAppAccess === false) return false;
      if (access === 'WITHOUT_ACCESS' && u.hasAppAccess !== false) return false;
      if (department !== 'ALL' && String(profMap.get(u.id)?.department || '').toLowerCase() !== department.toLowerCase()) return false;
      return true;
    });

    const rows = filteredUsers.map((u) => {
      const prof = profMap.get(u.id);
      const row = { empId: u.empId || '—', name: u.name, department: prof?.department || '' };
      let p = 0; let l = 0; let a = 0; let lv = 0; let h = 0; let wo = 0;
      for (const d of dates) {
        const shift = assignMap.get(`${u.id}_${d}`) || prof?.defaultShift || defShift;
        const offDays = parseJsonArray(shift?.weeklyOffDays, [0, 6]).map(Number);
        const dayLogs = logs.filter((lg) => lg.userId === u.id && lg.workDate === d);
        const hol = holidays.find((hl) => hl.date <= d && (hl.endDate || hl.date) >= d && isHolidayApplicableToEmployee(hl, prof, shift));
        const req = leaves.find((lr) => lr.userId === u.id && lr.startDate <= d && lr.endDate >= d);
        if (dayLogs.length > 0) {
          if (dayLogs.some((lg) => (lg.lateMinutes || 0) > 0)) { row[d] = 'L'; l += 1; p += 1; }
          else { row[d] = 'P'; p += 1; }
        } else if (hol) {
          row[d] = 'H'; h += 1;
        } else if (req) {
          row[d] = 'LV'; lv += req.isHalfDay ? 0.5 : 1;
        } else if (offDays.includes(getDayOfWeek(d))) {
          row[d] = 'WO'; wo += 1;
        } else if (d < today) {
          row[d] = 'A'; a += 1;
        } else {
          row[d] = '—';
        }
      }
      row.present = p;
      row.late = l;
      row.absent = a;
      row.leave = lv;
      row.holiday = h;
      row.weekend = wo;
      row.payable = p + lv + h + wo;
      return row;
    });
    return { key: reportKey, title: `Monthly Muster Roll (${fromDate} to ${toDate})`, columns, rows };
  }

  if (reportKey === 'shift-roster') {
    const dates = getDateRangeArray(fromDate, toDate).slice(0, 31);
    const [users, profiles, shifts, assignments] = await Promise.all([
      prisma.user.findMany({ where: { isActive: true }, select: USER_MINI_SELECT, orderBy: { empId: 'asc' } }),
      prisma.hrmEmployeeProfile.findMany({ include: { defaultShift: true } }),
      prisma.hrmShift.findMany(),
      prisma.hrmShiftAssignment.findMany({ where: { date: { in: dates } }, include: { shift: true } }),
    ]);
    const profMap = new Map(profiles.map((p) => [p.userId, p]));
    const assignMap = new Map(assignments.map((a) => [`${a.userId}_${a.date}`, a.shift]));
    const defShift = shifts.find((s) => s.isDefault) || shifts[0] || null;
    const columns = [
      { key: 'empId', header: 'Emp ID', width: 12 },
      { key: 'name', header: 'Employee', width: 22 },
      { key: 'department', header: 'Department', width: 18 },
      ...dates.map((d) => ({ key: d, header: d.slice(5), width: 14 })),
    ];
    const rows = users.map((u) => {
      const prof = profMap.get(u.id);
      const r = { empId: u.empId || '—', name: u.name, department: prof?.department || '' };
      for (const d of dates) {
        const s = assignMap.get(`${u.id}_${d}`) || prof?.defaultShift || defShift;
        r[d] = s ? `${s.code} (${s.startTime}-${s.endTime})` : '—';
      }
      return r;
    });
    return { key: reportKey, title: `Shift Roster (${fromDate} to ${toDate})`, columns, rows };
  }

  if (reportKey === 'leave-balances') {
    const balances = await prisma.hrmLeaveBalance.findMany({
      where: { year },
      include: { user: { select: { ...USER_MINI_SELECT, hrmProfile: true } }, leaveType: true },
      orderBy: [{ user: { empId: 'asc' } }, { leaveType: { sortOrder: 'asc' } }],
    });
    const columns = [
      { key: 'empId', header: 'Emp ID', width: 12 },
      { key: 'name', header: 'Employee', width: 22 },
      { key: 'department', header: 'Department', width: 18 },
      { key: 'leaveType', header: 'Leave Type', width: 20 },
      { key: 'year', header: 'Year', width: 8 },
      { key: 'allocated', header: 'Allocated', width: 12 },
      { key: 'carryForward', header: 'Carry Forward', width: 14 },
      { key: 'used', header: 'Used', width: 10 },
      { key: 'pending', header: 'Pending', width: 10 },
      { key: 'available', header: 'Available', width: 12 },
    ];
    const rows = balances.map((b) => ({
      empId: b.user?.empId || '—',
      name: b.user?.name || '—',
      department: b.user?.hrmProfile?.department || '',
      leaveType: b.leaveType?.name || '',
      year: b.year,
      allocated: b.allocated,
      carryForward: b.carryForward,
      used: b.used,
      pending: b.pending,
      available: Math.max(0, Number(b.allocated || 0) + Number(b.carryForward || 0) - Number(b.used || 0) - Number(b.pending || 0)),
    }));
    return { key: reportKey, title: `Leave Balances (${year})`, columns, rows };
  }

  if (reportKey === 'leave-requests') {
    const reqs = await prisma.hrmLeaveRequest.findMany({
      where: { startDate: { gte: fromDate, lte: toDate } },
      include: { user: { select: { ...USER_MINI_SELECT, hrmProfile: true } }, leaveType: true },
      orderBy: { createdAt: 'desc' },
    });
    const columns = [
      { key: 'empId', header: 'Emp ID', width: 12 },
      { key: 'name', header: 'Employee', width: 22 },
      { key: 'department', header: 'Department', width: 18 },
      { key: 'leaveType', header: 'Leave Type', width: 18 },
      { key: 'startDate', header: 'From Date', width: 13 },
      { key: 'endDate', header: 'To Date', width: 13 },
      { key: 'daysCount', header: 'Days', width: 8 },
      { key: 'status', header: 'Status', width: 12 },
      { key: 'reason', header: 'Reason', width: 28 },
      { key: 'approvedBy', header: 'Reviewed By', width: 18 },
      { key: 'rejectionReason', header: 'Remarks', width: 24 },
    ];
    const rows = reqs.map((r) => ({
      empId: r.user?.empId || '—',
      name: r.user?.name || '—',
      department: r.user?.hrmProfile?.department || '',
      leaveType: r.leaveType?.name || '',
      startDate: r.startDate,
      endDate: r.endDate,
      daysCount: r.daysCount,
      status: r.status,
      reason: r.reason || '',
      approvedBy: r.approvedByName || '',
      rejectionReason: r.rejectionReason || '',
    }));
    return { key: reportKey, title: `Leave Requests (${fromDate} to ${toDate})`, columns, rows };
  }

  if (reportKey === 'time-logs') {
    const logs = await prisma.hrmTimeLog.findMany({
      where: { logDate: { gte: fromDate, lte: toDate } },
      include: { user: { select: { ...USER_MINI_SELECT, hrmProfile: true } } },
      orderBy: { logDate: 'desc' },
    });
    const columns = [
      { key: 'logDate', header: 'Date', width: 13 },
      { key: 'empId', header: 'Emp ID', width: 12 },
      { key: 'name', header: 'Employee', width: 22 },
      { key: 'department', header: 'Department', width: 18 },
      { key: 'projectName', header: 'Project', width: 22 },
      { key: 'jobName', header: 'Job', width: 18 },
      { key: 'taskTitle', header: 'Task', width: 26 },
      { key: 'hours', header: 'Hours', width: 10 },
      { key: 'billable', header: 'Billable', width: 10 },
      { key: 'status', header: 'Status', width: 12 },
      { key: 'notes', header: 'Notes', width: 26 },
    ];
    const rows = logs.map((l) => ({
      logDate: l.logDate,
      empId: l.user?.empId || '—',
      name: l.user?.name || '—',
      department: l.user?.hrmProfile?.department || '',
      projectName: l.projectName,
      jobName: l.jobName || '',
      taskTitle: l.taskTitle,
      hours: l.hours,
      billable: l.billable ? 'Yes' : 'No',
      status: l.status,
      notes: l.notes || '',
    }));
    return { key: reportKey, title: `Time Logs (${fromDate} to ${toDate})`, columns, rows };
  }

  if (reportKey === 'onboarding') {
    const items = await employeesService.listEmployees({ includeInactive: 'true', access, department });
    const columns = [
      { key: 'empId', header: 'Emp ID', width: 12 },
      { key: 'name', header: 'Employee', width: 22 },
      { key: 'accessType', header: 'Access Control', width: 18 },
      { key: 'department', header: 'Department', width: 18 },
      { key: 'designation', header: 'Designation', width: 22 },
      { key: 'doj', header: 'DOJ', width: 13 },
      { key: 'offerLetterNo', header: 'Offer Letter No', width: 16 },
      { key: 'bgvStatus', header: 'BGV Status', width: 14 },
      { key: 'completedTasks', header: 'Tasks Done', width: 12 },
      { key: 'totalTasks', header: 'Total Tasks', width: 12 },
      { key: 'percent', header: 'Completion %', width: 14 },
      { key: 'onboardingStatus', header: 'Status', width: 16 },
    ];
    const rows = items.map((e) => ({
      empId: e.empId || '—',
      name: e.name,
      accessType: e.hasAppAccess ? 'With App Access' : 'Without App Access',
      department: e.profile?.department || '',
      designation: e.profile?.designation || '',
      doj: fmtDateOnly(e.doj),
      offerLetterNo: e.profile?.offerLetterNo || '',
      bgvStatus: e.profile?.bgvStatus || 'PENDING',
      completedTasks: e.onboardingProgress?.completed || 0,
      totalTasks: e.onboardingProgress?.total || 0,
      percent: `${e.onboardingProgress?.percent || 0}%`,
      onboardingStatus: e.profile?.onboardingStatus || 'PREBOARDING',
    }));
    return { key: reportKey, title: 'Onboarding Tracker Report', columns, rows };
  }

  if (reportKey === 'login-sessions') {
    const sessions = await prisma.userSessionLog.findMany({
      where: {
        loginAt: { gte: new Date(`${fromDate}T00:00:00`), lte: new Date(`${toDate}T23:59:59`) },
      },
      include: { user: { select: USER_MINI_SELECT } },
      orderBy: { loginAt: 'desc' },
      take: 1000,
    });
    const columns = [
      { key: 'date', header: 'Login Date', width: 14 },
      { key: 'empId', header: 'Emp ID', width: 12 },
      { key: 'name', header: 'Employee', width: 22 },
      { key: 'role', header: 'Role', width: 20 },
      { key: 'loginTime', header: 'Login Time', width: 14 },
      { key: 'logoutTime', header: 'Logout Time', width: 14 },
      { key: 'duration', header: 'Duration', width: 14 },
      { key: 'ip', header: 'IP Address', width: 18 },
    ];
    const rows = sessions.map((s) => ({
      date: toIstDateStr(s.loginAt),
      empId: s.user?.empId || '—',
      name: s.user?.name || '—',
      role: String(s.user?.role || '').replace(/_/g, ' '),
      loginTime: toIstTimeStr(s.loginAt),
      logoutTime: s.logoutAt ? toIstTimeStr(s.logoutAt) : 'Active',
      duration: s.durationSeconds !== null ? `${Math.floor(s.durationSeconds / 3600)}h ${Math.floor((s.durationSeconds % 3600) / 60)}m` : 'Active',
      ip: s.ip || '',
    }));
    return { key: reportKey, title: `Login Sessions (${fromDate} to ${toDate})`, columns, rows };
  }

  throw buildError(404, `Unknown report key: ${reportKey}`);
}

function appendStyledSheet(workbook, sheetName, report) {
  const safeName = String(sheetName || report.title || 'Report').replace(/[\\/?*[\]:]/g, '').slice(0, 31);
  const ws = workbook.addWorksheet(safeName, { views: [{ state: 'frozen', ySplit: 4 }] });

  // Title Row
  const colCount = Math.max(1, report.columns.length);
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = report.title;
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 28;

  // Subtitle Row
  ws.mergeCells(2, 1, 2, colCount);
  const subCell = ws.getCell(2, 1);
  subCell.value = `Generated on ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST  |  Total Records: ${report.rows.length}`;
  subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2FF' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 20;

  ws.addRow([]);

  // Header Row
  const headerRow = ws.addRow(report.columns.map((c) => c.header));
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });

  // Data Rows
  report.rows.forEach((rowObj, idx) => {
    const r = ws.addRow(report.columns.map((c) => rowObj[c.key] ?? ''));
    r.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      cell.border = {
        top: { style: 'hair', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } },
        left: { style: 'hair', color: { argb: 'FFE2E8F0' } },
        right: { style: 'hair', color: { argb: 'FFE2E8F0' } },
      };
    });
  });

  // Set column widths
  report.columns.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.width || 16;
  });

  ws.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: 4, column: colCount },
  };
}

async function buildExcelWorkbook(reportKey, query = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Manufacturing ERP — HRM Module';
  wb.created = new Date();

  if (reportKey === 'all' || reportKey === 'workbook') {
    for (const meta of REPORT_CATALOG) {
      const report = await generateReportData(meta.key, query);
      appendStyledSheet(wb, meta.name.replace(' Report', ''), report);
    }
    return {
      workbook: wb,
      fileName: `HRM_Full_Report_${toIstDateStr()}.xlsx`,
    };
  }

  const report = await generateReportData(reportKey, query);
  appendStyledSheet(wb, report.key.toUpperCase(), report);
  return {
    workbook: wb,
    fileName: `HRM_${report.key}_${toIstDateStr()}.xlsx`,
  };
}

module.exports = {
  REPORT_CATALOG,
  generateReportData,
  buildExcelWorkbook,
};
