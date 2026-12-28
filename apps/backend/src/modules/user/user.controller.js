const userService = require('./user.service');
const { emitActivityNotification } = require('../../utils/auditAndNotify');
const sse = require('../notifications/notifications.sse');
const prisma = require('../../database/prisma');
const { clearBillingCache, DEFAULT_CONTACT } = require('../../middlewares/billingLicense');

async function forceLogoutUserSessions(userId, reason, message) {
  try {
    const now = new Date();
    const openSessions = await prisma.userSessionLog.findMany({
      where: { userId, logoutAt: null },
      select: { id: true, loginAt: true }
    });
    for (const sess of openSessions) {
      const durationSeconds = Math.max(0, Math.round((now - new Date(sess.loginAt)) / 1000));
      await prisma.userSessionLog.update({
        where: { id: sess.id },
        data: { logoutAt: now, durationSeconds }
      });
    }
  } catch (sessErr) {
    console.warn('Notice: Failed to close active userSessionLog:', sessErr?.message || sessErr);
  }

  clearBillingCache(userId);
  sse.disconnectUserSessions(userId, {
    reason,
    message,
    contact: DEFAULT_CONTACT
  });
}

class UserController {
  async getAllUsers(req, res, next) {
    try {
      const users = await userService.getAllUsers();
      res.json(users);
    } catch (error) { next(error); }
  }

  async getNextEmpId(req, res, next) {
    try {
      const nextEmpId = await userService.getNextEmpId();
      res.json({ nextEmpId });
    } catch (error) { next(error); }
  }

  async createUser(req, res, next) {
    try {
      const newUser = await userService.createUser(req.body);
      await emitActivityNotification({
        type: 'USER_MANAGEMENT_UPDATED',
        req,
        referenceType: 'USER',
        referenceId: newUser?.id || 'NEW',
        message: `User account created for ${newUser?.name || req.body?.name} (${newUser?.role || req.body?.role}).`,
        metadata: { userId: newUser?.id, role: newUser?.role },
      });
      res.status(201).json(newUser);
    } catch (error) { next(error); }
  }

  async updateUser(req, res, next) {
    try {
      const passwordWasUpdated = Boolean(req.body?.password && String(req.body.password).trim());
      const updatedUser = await userService.updateUser(req.params.id, req.body);
      const accountDeactivated =
        req.body?.isActive === false ||
        req.body?.hasAppAccess === false ||
        updatedUser?.isActive === false ||
        updatedUser?.hasAppAccess === false;

      if (accountDeactivated) {
        await forceLogoutUserSessions(
          req.params.id,
          'ACCOUNT_DEACTIVATED',
          'Your account has been deactivated. Please contact the administrator to renew or reactivate access.'
        );
      } else if (passwordWasUpdated) {
        await forceLogoutUserSessions(
          req.params.id,
          'PASSWORD_UPDATED',
          'Your password was updated. Please sign in again with your new password.'
        );
      }

      await emitActivityNotification({
        type: 'USER_MANAGEMENT_UPDATED',
        req,
        referenceType: 'USER',
        referenceId: req.params.id,
        message: `User "${updatedUser?.name || req.params.id}" updated (${updatedUser?.role || ''}).`,
        metadata: { userId: req.params.id, role: updatedUser?.role, passwordUpdated: passwordWasUpdated, deactivated: accountDeactivated },
      });
      res.json(updatedUser);
    } catch (error) { next(error); }
  }

  async deleteUser(req, res, next) {
    try {
      const { permanent } = req.query;
      if (permanent === 'true' || permanent === true) {
        await forceLogoutUserSessions(
          req.params.id,
          'ACCOUNT_DEACTIVATED',
          'Your account has been removed. Please contact the administrator.'
        );
        const result = await userService.hardDeleteUser(req.params.id);
        await emitActivityNotification({
          type: 'USER_MANAGEMENT_UPDATED',
          req,
          referenceType: 'USER',
          referenceId: req.params.id,
          message: `User (${req.params.id}) permanently deleted.`,
        });
        return res.json({ success: true, message: 'User permanently deleted.', result });
      }
      const result = await userService.deactivateUser(req.params.id);
      await forceLogoutUserSessions(
        req.params.id,
        'ACCOUNT_DEACTIVATED',
        'Your account has been deactivated. Please contact the administrator to renew or reactivate access.'
      );
      await emitActivityNotification({
        type: 'USER_MANAGEMENT_UPDATED',
        req,
        referenceType: 'USER',
        referenceId: req.params.id,
        message: `User "${result?.name || req.params.id}" deactivated.`,
      });
      res.json(result);
    } catch (error) { next(error); }
  }

  async deactivateUser(req, res, next) {
    try {
      const result = await userService.deactivateUser(req.params.id);
      await forceLogoutUserSessions(
        req.params.id,
        'ACCOUNT_DEACTIVATED',
        'Your account has been deactivated. Please contact the administrator to renew or reactivate access.'
      );
      await emitActivityNotification({
        type: 'USER_MANAGEMENT_UPDATED',
        req,
        referenceType: 'USER',
        referenceId: req.params.id,
        message: `User "${result?.name || req.params.id}" deactivated.`,
      });
      res.json(result);
    } catch (error) { next(error); }
  }

  async getProfile(req, res, next) {
    try {
      const user = await userService.getProfile(req.user.id);
      res.json(user);
    } catch (error) { next(error); }
  }

  async updateProfile(req, res, next) {
    try {
      const { name, email, profilePhoto, contactNo } = req.body;
      const updated = await userService.updateProfile(req.user.id, { name, email, profilePhoto, contactNo });
      res.json(updated);
    } catch (error) { next(error); }
  }

  async requestPasswordChange(req, res, next) {
    try {
      const { newPassword, message } = req.body;
      const result = await userService.requestPasswordChange({
        userId: req.user.id,
        userName: req.user.name,
        userRole: req.user.role,
        newPassword,
        message
      });
      res.json(result);
    } catch (error) { next(error); }
  }
}

module.exports = new UserController();
