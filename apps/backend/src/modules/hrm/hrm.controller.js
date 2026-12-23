const employeesService = require('./hrm.employees.service');
const attendanceService = require('./hrm.attendance.service');
const leaveService = require('./hrm.leave.service');
const opsService = require('./hrm.operations.service');
const reportsService = require('./hrm.reports.service');
const userService = require('../user/user.service');
const { isHrAdmin, isHrViewer, buildError } = require('./hrm.helpers');

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    if (err?.status) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err?.code === 'P2002') {
      return res.status(409).json({ error: 'A record with this unique value already exists.' });
    }
    if (err?.code === 'P2025') {
      return res.status(404).json({ error: 'Record not found.' });
    }
    return next(err);
  }
};

module.exports = {
  // ── My Space & Employees / Onboarding ────────────────────────────────────
  getMySpace: handle(async (req, res) => {
    const data = await employeesService.getMySpaceOverview(req.user);
    res.json(data);
  }),

  getNextEmpId: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can access next employee ID.');
    const nextEmpId = await userService.getNextEmpId();
    res.json({ nextEmpId });
  }),

  syncUsers: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can trigger full sync.');
    const summary = await employeesService.syncAllUsersFromUserManagement(req.body?.year);
    res.json(summary);
  }),

  listEmployees: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view organization employees.');
    const items = await employeesService.listEmployees(req.query);
    res.json(items);
  }),

  getEmployee: handle(async (req, res) => {
    if (!isHrViewer(req.user) && req.params.id !== req.user.id) {
      throw buildError(403, 'You can only view your own profile.');
    }
    const emp = await employeesService.getEmployeeById(req.params.id);
    res.json(emp);
  }),

  onboardEmployee: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can onboard employees.');
    const emp = await employeesService.onboardNewEmployee(req.body, req.user);
    res.status(201).json(emp);
  }),

  updateEmployee: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) {
      throw buildError(403, 'Only HR Admin can edit employee records.');
    }
    const emp = await employeesService.updateEmployeeFull(req.params.id, req.body, req.user, true);
    res.json(emp);
  }),

  toggleOnboardingTask: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can update onboarding checklist.');
    const result = await employeesService.toggleOnboardingTask(req.params.id, req.params.taskId, req.body, req.user);
    res.json(result);
  }),

  addOnboardingTask: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can add onboarding tasks.');
    const task = await employeesService.addOnboardingTask(req.params.id, req.body);
    res.status(201).json(task);
  }),

  deleteOnboardingTask: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can delete onboarding tasks.');
    const result = await employeesService.deleteOnboardingTask(req.params.id, req.params.taskId);
    res.json(result);
  }),

  // ── Attendance & Shifts ──────────────────────────────────────────────────
  checkIn: handle(async (req, res) => {
    const log = await attendanceService.checkIn(req.user, req.body, req.ip);
    res.status(201).json({ success: true, log });
  }),

  checkOut: handle(async (req, res) => {
    const log = await attendanceService.checkOut(req.user, req.body);
    res.json({ success: true, log });
  }),

  getAttendanceStatus: handle(async (req, res) => {
    const status = await attendanceService.getMyStatus(req.user.id);
    res.json(status);
  }),

  getAttendanceSummary: handle(async (req, res) => {
    const targetId = ['MAIN_MASTER', 'SUPERVISOR'].includes(req.user.role) && req.query.userId
      ? req.query.userId
      : req.user.id;
    const summary = await attendanceService.getAttendanceSummary(targetId, req.query.startDate, req.query.endDate);
    res.json(summary);
  }),

  getTeamLiveBoard: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view team attendance.');
    const board = await attendanceService.getTeamLiveBoard(req.query.date, req.user);
    res.json(board);
  }),

  getShiftRoster: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view shift roster.');
    const roster = await attendanceService.getShiftRoster(req.query.startDate, req.query.endDate, {
      ...req.query,
      requesterId: req.user.id,
    });
    res.json(roster);
  }),

  assignShifts: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can assign shifts.');
    const result = await attendanceService.assignShifts(req.body, req.user);
    res.json(result);
  }),

  listAttendanceLogs: handle(async (req, res) => {
    const logs = await attendanceService.listAttendanceLogs(req.user, req.query);
    res.json(logs);
  }),

  updateAttendanceLog: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can edit attendance logs.');
    const log = await attendanceService.updateAttendanceLog(req.params.id, req.body, req.user);
    res.json(log);
  }),

  deleteAttendanceLog: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can delete attendance logs.');
    const result = await attendanceService.deleteAttendanceLog(req.params.id);
    res.json(result);
  }),

  listSessions: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view login sessions.');
    const sessions = await attendanceService.listSessions(req.user, req.query);
    res.json(sessions);
  }),

  // ── Leave Tracker & Holidays ─────────────────────────────────────────────
  listLeaveTypes: handle(async (req, res) => {
    const items = await leaveService.listLeaveTypes();
    if (isHrViewer(req.user)) return res.json(items);
    // Non-viewers receive only active leave type definitions for applying leave
    return res.json(
      items
        .filter((lt) => lt.isActive !== false)
        .map(({ id, code, name, annualQuota, isPaid, allowCarryForward, maxCarryForward, color, icon, description, isActive }) => ({
          id, code, name, annualQuota, isPaid, allowCarryForward, maxCarryForward, color, icon, description, isActive,
        }))
    );
  }),
  seedDefaultLeaveTypes: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can seed default leave policies.');
    res.json(await leaveService.seedDefaultLeaveTypes(req.body?.year));
  }),
  syncLeaveBalances: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can sync leave balances.');
    res.json(await leaveService.syncAllLeaveBalances(req.body?.year, Boolean(req.body?.overwriteAllocated)));
  }),
  createLeaveType: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can create leave types.');
    res.status(201).json(await leaveService.createLeaveType(req.body));
  }),
  updateLeaveType: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can update leave types.');
    res.json(await leaveService.updateLeaveType(req.params.id, req.body));
  }),
  deleteLeaveType: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can delete leave types.');
    res.json(await leaveService.deleteLeaveType(req.params.id));
  }),

  getLeaveBalances: handle(async (req, res) => {
    const targetId = ['MAIN_MASTER', 'SUPERVISOR'].includes(req.user.role) && req.query.userId
      ? req.query.userId
      : req.user.id;
    res.json(await leaveService.getLeaveBalances(targetId, req.query.year));
  }),

  adjustLeaveBalance: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can adjust leave balances.');
    res.json(await leaveService.adjustLeaveBalance(req.body));
  }),

  applyLeave: handle(async (req, res) => {
    // All 8 user roles can apply leave (non-admin strictly for themselves as PENDING)
    res.status(201).json(await leaveService.applyLeave(req.user, req.body));
  }),

  updateLeaveRequest: handle(async (req, res) => {
    res.json(await leaveService.updateLeaveRequest(req.params.id, req.user, req.body));
  }),

  deleteLeaveRequest: handle(async (req, res) => {
    res.json(await leaveService.deleteLeaveRequest(req.params.id, req.user));
  }),

  listLeaveRequests: handle(async (req, res) => {
    // Non-viewers strictly see only their own leave requests
    const safeQuery = isHrViewer(req.user) ? req.query : { ...req.query, scope: 'MY', userId: req.user.id };
    res.json(await leaveService.listLeaveRequests(req.user, safeQuery));
  }),

  reviewLeaveRequest: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Master Admin and Supervisor can accept or reject leave requests.');
    res.json(await leaveService.reviewLeaveRequest(req.params.id, req.body.action || req.body.status, req.user, req.body.rejectionReason));
  }),

  getTeamOnLeave: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view team leave status.');
    res.json(await leaveService.getTeamOnLeave(req.query.date || new Date().toISOString().slice(0, 10)));
  }),

  listHolidays: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can access Leave Tracker holidays.');
    res.json(await leaveService.listHolidays({ ...req.query, userId: req.query.userId || req.user.id }));
  }),
  createHoliday: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can add holidays.');
    res.status(201).json(await leaveService.createHoliday(req.body, req.user));
  }),
  updateHoliday: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can edit holidays.');
    res.json(await leaveService.updateHoliday(req.params.id, req.body));
  }),
  deleteHoliday: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can delete holidays.');
    res.json(await leaveService.deleteHoliday(req.params.id));
  }),

  // ── Departments, Designations, Shifts ────────────────────────────────────
  listDepartments: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view departments.');
    res.json(await opsService.listDepartments());
  }),
  createDepartment: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage departments.');
    res.status(201).json(await opsService.createDepartment(req.body));
  }),
  updateDepartment: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage departments.');
    res.json(await opsService.updateDepartment(req.params.id, req.body));
  }),
  deleteDepartment: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage departments.');
    res.json(await opsService.deleteDepartment(req.params.id));
  }),

  listDesignations: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view designations.');
    res.json(await opsService.listDesignations());
  }),
  createDesignation: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage designations.');
    res.status(201).json(await opsService.createDesignation(req.body));
  }),
  deleteDesignation: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage designations.');
    res.json(await opsService.deleteDesignation(req.params.id));
  }),

  listShifts: handle(async (req, res) => res.json(await opsService.listShifts())),
  createShift: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage shifts.');
    res.status(201).json(await opsService.createShift(req.body));
  }),
  updateShift: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage shifts.');
    res.json(await opsService.updateShift(req.params.id, req.body));
  }),
  deleteShift: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage shifts.');
    res.json(await opsService.deleteShift(req.params.id));
  }),

  // ── Time Logs & Timesheets ───────────────────────────────────────────────
  listTimeLogs: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view time logs.');
    res.json(await opsService.listTimeLogs(req.user, req.query));
  }),
  createTimeLog: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can add time logs.');
    res.status(201).json(await opsService.createTimeLog(req.user, req.body));
  }),
  updateTimeLog: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can edit time logs.');
    res.json(await opsService.updateTimeLog(req.params.id, req.user, req.body));
  }),
  deleteTimeLog: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can delete time logs.');
    res.json(await opsService.deleteTimeLog(req.params.id, req.user));
  }),

  listTimesheets: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view timesheets.');
    res.json(await opsService.listTimesheets(req.user, req.query));
  }),
  submitTimesheet: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can submit timesheets.');
    res.status(201).json(await opsService.submitTimesheet(req.user, req.body));
  }),
  reviewTimesheet: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can review timesheets.');
    res.json(await opsService.reviewTimesheet(req.params.id, req.user, req.body.action || req.body.status, req.body.remarks));
  }),

  // ── Engagement (Announcements, Polls, Celebrations, Jobs) ────────────────
  listMentionUsers: handle(async (req, res) => {
    res.json(await opsService.listMentionUsers(req.user));
  }),
  listAnnouncements: handle(async (req, res) => {
    res.json(await opsService.listAnnouncements(req.user));
  }),
  createAnnouncement: handle(async (req, res) => {
    // All 8 roles can post; non-admin/non-supervisor audience is locked server-side to ADMIN_ONLY
    res.status(201).json(await opsService.createAnnouncement(req.user, req.body));
  }),
  markAnnouncementViewed: handle(async (req, res) => {
    res.json(await opsService.markAnnouncementViewed(req.params.id, req.user));
  }),
  markAnnouncementsViewed: handle(async (req, res) => {
    res.json(await opsService.markAnnouncementsViewed(req.body?.ids, req.user));
  }),
  getAnnouncementViews: handle(async (req, res) => {
    res.json(await opsService.getAnnouncementViews(req.params.id, req.user));
  }),
  likeAnnouncement: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can interact with announcements.');
    res.json(await opsService.toggleAnnouncementLike(req.params.id, req.user));
  }),
  commentAnnouncement: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can comment on announcements.');
    res.json(await opsService.addAnnouncementComment(req.params.id, req.user, req.body.text));
  }),
  deleteAnnouncement: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can delete announcements.');
    res.json(await opsService.deleteAnnouncement(req.params.id));
  }),

  listPolls: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view polls.');
    res.json(await opsService.listPolls(req.user));
  }),
  createPoll: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can create polls.');
    res.status(201).json(await opsService.createPoll(req.user, req.body));
  }),
  votePoll: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can vote in polls.');
    res.json(await opsService.votePoll(req.params.id, req.user, req.body.optionId));
  }),
  deletePoll: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can delete polls.');
    res.json(await opsService.deletePoll(req.params.id));
  }),

  getCelebrations: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view celebrations.');
    res.json(await opsService.getCelebrations());
  }),

  listJobs: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view job openings.');
    res.json(await opsService.listJobOpenings());
  }),
  createJob: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage job openings.');
    res.status(201).json(await opsService.createJobOpening(req.user, req.body));
  }),
  updateJob: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage job openings.');
    res.json(await opsService.updateJobOpening(req.params.id, req.body));
  }),
  deleteJob: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage job openings.');
    res.json(await opsService.deleteJobOpening(req.params.id));
  }),

  // ── HR Operations (Requests, Assets, Delegations, Docs) ──────────────────
  listHrRequests: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view HR requests.');
    res.json(await opsService.listHrRequests(req.user, req.query));
  }),
  createHrRequest: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can create HR requests.');
    res.status(201).json(await opsService.createHrRequest(req.user, req.body));
  }),
  updateHrRequest: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can update HR requests.');
    res.json(await opsService.updateHrRequest(req.params.id, req.user, req.body));
  }),

  listAssets: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view allocated assets.');
    res.json(await opsService.listAssetAllocations(req.query));
  }),
  createAsset: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can allocate assets.');
    res.status(201).json(await opsService.createAssetAllocation(req.user, req.body));
  }),
  updateAsset: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can update asset allocations.');
    res.json(await opsService.updateAssetAllocation(req.params.id, req.body));
  }),
  deleteAsset: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can delete asset allocations.');
    res.json(await opsService.deleteAssetAllocation(req.params.id));
  }),

  listDelegations: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view delegations.');
    res.json(await opsService.listDelegations(req.user));
  }),
  createDelegation: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage delegations.');
    res.status(201).json(await opsService.createDelegation(req.user, req.body));
  }),
  deleteDelegation: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can manage delegations.');
    res.json(await opsService.deleteDelegation(req.params.id, req.user));
  }),

  listDocuments: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can view HR documents.');
    res.json(await opsService.listDocuments(req.user, req.query));
  }),
  createDocument: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can upload HR documents.');
    res.status(201).json(await opsService.createDocument(req.user, req.body));
  }),
  deleteDocument: handle(async (req, res) => {
    if (!isHrAdmin(req.user)) throw buildError(403, 'Only HR Admin can delete HR documents.');
    res.json(await opsService.deleteDocument(req.params.id));
  }),

  // ── HR Reports & Excel Exports ───────────────────────────────────────────
  getReportCatalog: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can access HR reports.');
    res.json(reportsService.REPORT_CATALOG);
  }),

  getReportData: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can access HR reports.');
    const data = await reportsService.generateReportData(req.params.key, req.query);
    res.json(data);
  }),

  exportReportExcel: handle(async (req, res) => {
    if (!isHrViewer(req.user)) throw buildError(403, 'Only Admin and Supervisor can export HR reports.');
    const { workbook, fileName } = await reportsService.buildExcelWorkbook(req.params.key, req.query);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    await workbook.xlsx.write(res);
    res.end();
  }),
};
