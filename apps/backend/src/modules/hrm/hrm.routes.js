const express = require('express');
const router = express.Router();
const authMiddleware = require('../../middlewares/auth.middleware');
const controller = require('./hrm.controller');

router.use(authMiddleware);

// My Space & Employees / Onboarding (Synced with existing User Management)
router.get('/my-space', controller.getMySpace);
router.get('/next-empid', controller.getNextEmpId);
router.post('/sync-users', controller.syncUsers);
router.get('/employees', controller.listEmployees);
router.get('/employees/:id', controller.getEmployee);
router.post('/employees', controller.onboardEmployee);
router.patch('/employees/:id', controller.updateEmployee);
router.post('/employees/:id/tasks', controller.addOnboardingTask);
router.patch('/employees/:id/tasks/:taskId', controller.toggleOnboardingTask);
router.delete('/employees/:id/tasks/:taskId', controller.deleteOnboardingTask);

// Attendance & Shift Roster
router.post('/attendance/check-in', controller.checkIn);
router.post('/attendance/check-out', controller.checkOut);
router.get('/attendance/status', controller.getAttendanceStatus);
router.get('/attendance/summary', controller.getAttendanceSummary);
router.get('/attendance/team-board', controller.getTeamLiveBoard);
router.get('/attendance/roster', controller.getShiftRoster);
router.post('/attendance/roster/assign', controller.assignShifts);
router.get('/attendance/logs', controller.listAttendanceLogs);
router.patch('/attendance/logs/:id', controller.updateAttendanceLog);
router.delete('/attendance/logs/:id', controller.deleteAttendanceLog);
router.get('/attendance/sessions', controller.listSessions);

// Leave Tracker & Holidays
router.get('/leave-types', controller.listLeaveTypes);
router.post('/leave-types/seed-defaults', controller.seedDefaultLeaveTypes);
router.post('/leave-types/sync-balances', controller.syncLeaveBalances);
router.post('/leave-types', controller.createLeaveType);
router.patch('/leave-types/:id', controller.updateLeaveType);
router.delete('/leave-types/:id', controller.deleteLeaveType);
router.get('/leave-balances', controller.getLeaveBalances);
router.post('/leave-balances/adjust', controller.adjustLeaveBalance);
router.get('/leave-requests', controller.listLeaveRequests);
router.post('/leave-requests', controller.applyLeave);
router.patch('/leave-requests/:id', controller.updateLeaveRequest);
router.patch('/leave-requests/:id/review', controller.reviewLeaveRequest);
router.delete('/leave-requests/:id', controller.deleteLeaveRequest);
router.get('/team-on-leave', controller.getTeamOnLeave);
router.get('/holidays', controller.listHolidays);
router.post('/holidays', controller.createHoliday);
router.patch('/holidays/:id', controller.updateHoliday);
router.delete('/holidays/:id', controller.deleteHoliday);

// Departments, Designations, Shifts Master
router.get('/departments', controller.listDepartments);
router.post('/departments', controller.createDepartment);
router.patch('/departments/:id', controller.updateDepartment);
router.delete('/departments/:id', controller.deleteDepartment);
router.get('/designations', controller.listDesignations);
router.post('/designations', controller.createDesignation);
router.delete('/designations/:id', controller.deleteDesignation);
router.get('/shifts', controller.listShifts);
router.post('/shifts', controller.createShift);
router.patch('/shifts/:id', controller.updateShift);
router.delete('/shifts/:id', controller.deleteShift);

// Time Logs & Timesheets
router.get('/time-logs', controller.listTimeLogs);
router.post('/time-logs', controller.createTimeLog);
router.patch('/time-logs/:id', controller.updateTimeLog);
router.delete('/time-logs/:id', controller.deleteTimeLog);
router.get('/timesheets', controller.listTimesheets);
router.post('/timesheets/submit', controller.submitTimesheet);
router.patch('/timesheets/:id/review', controller.reviewTimesheet);

// Employee Engagement
router.get('/announcements/mention-users', controller.listMentionUsers);
router.post('/announcements/mark-viewed', controller.markAnnouncementsViewed);
router.get('/announcements', controller.listAnnouncements);
router.post('/announcements', controller.createAnnouncement);
router.post('/announcements/:id/view', controller.markAnnouncementViewed);
router.get('/announcements/:id/views', controller.getAnnouncementViews);
router.post('/announcements/:id/like', controller.likeAnnouncement);
router.post('/announcements/:id/comments', controller.commentAnnouncement);
router.delete('/announcements/:id', controller.deleteAnnouncement);
router.get('/polls', controller.listPolls);
router.post('/polls', controller.createPoll);
router.post('/polls/:id/vote', controller.votePoll);
router.delete('/polls/:id', controller.deletePoll);
router.get('/celebrations', controller.getCelebrations);
router.get('/jobs', controller.listJobs);
router.post('/jobs', controller.createJob);
router.patch('/jobs/:id', controller.updateJob);
router.delete('/jobs/:id', controller.deleteJob);

// HR Operations
router.get('/requests', controller.listHrRequests);
router.post('/requests', controller.createHrRequest);
router.patch('/requests/:id', controller.updateHrRequest);
router.get('/assets', controller.listAssets);
router.post('/assets', controller.createAsset);
router.patch('/assets/:id', controller.updateAsset);
router.delete('/assets/:id', controller.deleteAsset);
router.get('/delegations', controller.listDelegations);
router.post('/delegations', controller.createDelegation);
router.delete('/delegations/:id', controller.deleteDelegation);
router.get('/documents', controller.listDocuments);
router.post('/documents', controller.createDocument);
router.delete('/documents/:id', controller.deleteDocument);

// HR Reports & Excel Exports
router.get('/reports/catalog', controller.getReportCatalog);
router.get('/reports/:key/export', controller.exportReportExcel);
router.get('/reports/:key', controller.getReportData);

module.exports = router;
