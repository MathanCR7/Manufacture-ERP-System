const crypto = require('crypto');
const prisma = require('../../database/prisma');
const sse = require('./notifications.sse');
const { NOTIFICATION_ROLE_MAP } = require('./notifications.config');
const { requestContext } = require('../../lib/context');

const VALID_VIEW_SOURCES = new Set(['MARK_READ', 'VIEW_DETAILS', 'MARK_ALL', 'LEGACY']);

class NotificationService {
  async createNotification(data, prismaClient = prisma) {
    const {
      type,
      recipient_roles,
      sender_role,
      sender_id,
      reference_type,
      reference_id,
      event_at,
      message,
      metadata
    } = data;

    let finalSenderId = sender_id;

    // Verify senderId exists in the user table to prevent FK violation on Notification_senderId_fkey
    let senderExists = false;
    if (finalSenderId && finalSenderId !== 'system') {
      try {
        const user = await prismaClient.user.findUnique({
          where: { id: finalSenderId },
          select: { id: true }
        });
        if (user) {
          senderExists = true;
        }
      } catch (err) {
        console.error('Error verifying notification sender ID:', err);
      }
    }

    if (!senderExists) {
      try {
        const fallbackUser = await prismaClient.user.findFirst({
          where: { role: 'MAIN_MASTER' },
          select: { id: true }
        }) || await prismaClient.user.findFirst({
          select: { id: true }
        });

        if (fallbackUser) {
          finalSenderId = fallbackUser.id;
        }
      } catch (err) {
        console.error('Error finding fallback user for notification:', err);
      }
    }

    const notification = await prismaClient.notification.create({
      data: {
        type,
        recipientRoles: recipient_roles,
        senderRole: sender_role,
        senderId: finalSenderId,
        referenceType: reference_type || 'GENERAL',
        referenceId: reference_id || 'NONE',
        eventAt: event_at || new Date(),
        message: message || '',
        metadata: metadata || {}
      }
    });

    sse.broadcastToRoles(recipient_roles, type, notification);

    const store = requestContext.getStore();
    if (store) store.notifLogged = true;

    return notification;
  }

  async recordNotificationView(notificationId, userId, source = 'MARK_READ', prismaClient = prisma) {
    if (!notificationId || !userId || String(notificationId).startsWith('upcoming-delivery-')) return;
    const safeSource = VALID_VIEW_SOURCES.has(String(source || '').toUpperCase())
      ? String(source).toUpperCase()
      : 'MARK_READ';
    try {
      await prismaClient.$executeRawUnsafe(
        `INSERT INTO notification_views (id, notification_id, user_id, source, first_viewed_at, last_viewed_at, view_count)
         VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1)
         ON CONFLICT (notification_id, user_id) DO UPDATE SET
           last_viewed_at = CURRENT_TIMESTAMP,
           view_count = notification_views.view_count + 1,
           source = EXCLUDED.source`,
        crypto.randomUUID(),
        String(notificationId),
        String(userId),
        safeSource
      );
    } catch (_) {
      // Non-fatal if table not yet migrated in an isolated test
    }
  }

  async markAsSeen(id, userId, prismaClient = prisma, source = 'MARK_READ') {
    if (!id || String(id).startsWith('upcoming-delivery-')) return null;
    // Preserve first-seen seenAt/seenBy when another user views an already-read notification
    let updated = null;
    if (typeof prismaClient.notification.updateMany === 'function') {
      updated = await prismaClient.notification.updateMany({
        where: { id, seenAt: null },
        data: {
          seenAt: new Date(),
          seenBy: userId
        }
      });
    } else {
      updated = await prismaClient.notification.update({
        where: { id },
        data: {
          seenAt: new Date(),
          seenBy: userId
        }
      });
    }
    await this.recordNotificationView(id, userId, source, prismaClient);
    return updated;
  }

  async markAllAsSeen(role, userId, prismaClient = prisma) {
    let unreadIds = [];
    try {
      const rows = await prismaClient.notification.findMany({
        where: { recipientRoles: { has: role }, seenAt: null },
        select: { id: true },
        take: 1000,
      });
      unreadIds = rows.map((r) => r.id);
    } catch (_) {}

    const result = await prismaClient.notification.updateMany({
      where: {
        recipientRoles: {
          has: role
        },
        seenAt: null
      },
      data: {
        seenAt: new Date(),
        seenBy: userId
      }
    });

    if (unreadIds.length > 0 && userId) {
      try {
        const rowIds = unreadIds.map(() => crypto.randomUUID());
        await prismaClient.$executeRawUnsafe(
          `INSERT INTO notification_views (id, notification_id, user_id, source, first_viewed_at, last_viewed_at, view_count)
           SELECT t.id, t.notification_id, $3, 'MARK_ALL', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1
           FROM UNNEST($1::text[], $2::text[]) AS t(id, notification_id)
           ON CONFLICT (notification_id, user_id) DO UPDATE SET
             last_viewed_at = CURRENT_TIMESTAMP,
             view_count = notification_views.view_count + 1,
             source = EXCLUDED.source`,
          rowIds,
          unreadIds.map(String),
          String(userId)
        );
      } catch (_) {
        // Non-fatal if table not yet migrated in an isolated test
      }
    }
    return result;
  }

  async checkProductStockAlerts(productId, prismaClient = prisma) {
    // 1. Calculate current stock
    const sumIn = await prismaClient.productStockMovement.aggregate({
      where: { productId, direction: 1 },
      _sum: { quantity: true }
    });
    const sumOut = await prismaClient.productStockMovement.aggregate({
      where: { productId, direction: -1 },
      _sum: { quantity: true }
    });
    const currentStock = Number(sumIn._sum.quantity || 0) - Number(sumOut._sum.quantity || 0);

    // 2. Fetch product and stock levels
    const product = await prismaClient.finishedProduct.findUnique({
      where: { id: productId },
      include: { stockLevels: true }
    });
    if (!product || !product.stockLevels || product.stockLevels.length === 0) return;

    const stockLevel = product.stockLevels[0];
    const minLevel = Number(stockLevel.minLevel || 0);
    const reorderPoint = Number(stockLevel.reorderPoint || 0);

    // 3. Trigger Min Level critical alert (Red)
    if (currentStock < minLevel) {
      await this.createNotification({
        type: 'STOCK_CRITICAL',
        recipient_roles: NOTIFICATION_ROLE_MAP.STOCK_CRITICAL,
        sender_role: 'SYSTEM',
        sender_id: 'system',
        reference_type: 'PRODUCT_ALERT',
        reference_id: productId,
        message: `${product.name} CRITICAL: stock at ${currentStock} units — below minimum level of ${minLevel}. Immediate production required.`,
        metadata: { productId, productName: product.name, currentStock, minLevel }
      }, prismaClient);
    }
    // 4. Trigger Reproduction alert (Amber) and write warning audit log
    else if (currentStock < reorderPoint) {
      await this.createNotification({
        type: 'STOCK_REPRODUCTION',
        recipient_roles: NOTIFICATION_ROLE_MAP.STOCK_REPRODUCTION,
        sender_role: 'SYSTEM',
        sender_id: 'system',
        reference_type: 'PRODUCT_ALERT',
        reference_id: productId,
        message: `${product.name} stock at ${currentStock} units — below reproduction point of ${reorderPoint}. Schedule reproduction.`,
        metadata: { productId, productName: product.name, currentStock, reproductionPoint: reorderPoint }
      }, prismaClient);

      // Create Warning Audit Log
      const activeUser = await prismaClient.user.findFirst({
        where: { role: 'MAIN_MASTER' }
      }) || await prismaClient.user.findFirst();

      if (activeUser) {
        await prismaClient.auditLog.create({
          data: {
            userId: activeUser.id,
            action: 'STOCK_REPRODUCTION_ALERT',
            tableName: 'finished_products',
            recordId: productId,
            oldValue: {},
            newValue: { productName: product.name, currentStock, reproductionPoint: reorderPoint },
            ip: 'system'
          }
        });
      }
    }
  }
}

module.exports = new NotificationService();
