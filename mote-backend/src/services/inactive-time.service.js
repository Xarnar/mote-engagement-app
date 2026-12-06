const InactiveTime = require('../database/entities/inactive-time.entity');
const RecordActivityService = require('./record-activity.service');
const NotificationsService = require('./notifications.service');
const activity = require('../../utils/enums/activity.enum');

const recordActivityService = new RecordActivityService();
const notificationsService = new NotificationsService();

const CHECK_INTERVAL_MS = 60 * 1000; // 1 minute
const INACTIVITY_LIMIT_SECONDS = 900; // 15 minutes
const SESSION_TTL_MS = 120 * 60 * 1000; // 2 hours

// Runtime socket watchers (never persisted to MongoDB)
const activeWatchers = new Map();
let monitorInterval = null;

class InactiveTimeService {
  async create(userId, roomId = null) {
    try {
      const normalizedUserId = String(userId);
      const now = new Date();
      return await InactiveTime.findOneAndUpdate(
        { userId: normalizedUserId },
        {
          $set: {
            roomId: roomId || undefined,
            lastActivity: now,
            inactiveTime: 0,
            active: true,
          },
        },
        { upsert: true, new: true }
      );
    } catch (error) {
      throw new Error(`Error creating timer: ${error.message}`);
    }
  }

  async delete(id) {
    try {
      return await InactiveTime.findByIdAndDelete(id);
    } catch (error) {
      throw new Error(`Error deleting timer: ${error.message}`);
    }
  }

  async deleteByUserId(userId) {
    try {
      return await InactiveTime.findOneAndDelete({ userId: String(userId) });
    } catch (error) {
      throw new Error(`Error deleting timer: ${error.message}`);
    }
  }

  async update(id, changes) {
    try {
      return await InactiveTime.findByIdAndUpdate(id, changes, { upsert: true, new: true });
    } catch (error) {
      throw new Error(`Error updating timer: ${error.message}`);
    }
  }

  async getByUuid(userId) {
    try {
      return await InactiveTime.findOne({ userId: String(userId) });
    } catch (error) {
      throw new Error(`Error checking if timer exists: ${error.message}`);
    }
  }

  async getTimerByUserId(userId, roomId = null) {
    const normalizedUserId = String(userId);
    let lastActivity = await recordActivityService.getByUserId(normalizedUserId);
    if (!lastActivity) {
      const activityPayload = {
        activityType: activity.joinRoom,
        userId: normalizedUserId,
      };
      if (roomId) {
        activityPayload.roomId = roomId;
      }
      lastActivity = await recordActivityService.create(activityPayload);
    }

    const lastDate = lastActivity && lastActivity.date ? new Date(lastActivity.date) : new Date();
    const diffMs = Math.max(0, Date.now() - lastDate.getTime());
    return {
      inactiveSeconds: diffMs / 1000,
      lastActivityDate: lastDate,
    };
  }

  ensureMonitorLoop() {
    if (monitorInterval) {
      return;
    }

    monitorInterval = setInterval(async () => {
      try {
        await this.checkActiveWatchers();
      } catch (error) {
        console.error('Error in inactivity monitor loop:', error.message || error);
      }
    }, CHECK_INTERVAL_MS);
  }

  async checkActiveWatchers() {
    const now = Date.now();
    const entries = Array.from(activeWatchers.entries());

    for (const [userKey, watcher] of entries) {
      try {
        if (!watcher || now >= watcher.expiresAt || (watcher.client && watcher.client.connected === false)) {
          await this.stopTimer(userKey, watcher ? watcher.clientId : null);
          continue;
        }

        const { inactiveSeconds, lastActivityDate } = await this.getTimerByUserId(
          userKey,
          watcher.roomId
        );

        const timerObj = await InactiveTime.findOneAndUpdate(
          { userId: userKey },
          {
            $set: {
              roomId: watcher.roomId || undefined,
              lastActivity: lastActivityDate,
              inactiveTime: inactiveSeconds,
              active: true,
            },
          },
          { upsert: true, new: true }
        );

        if (timerObj && timerObj.inactiveTime >= INACTIVITY_LIMIT_SECONDS) {
          const inactivityPayload = {
            activityType: activity.inactivity,
            userId: userKey,
          };
          if (watcher.roomId) {
            inactivityPayload.roomId = watcher.roomId;
          }
          await recordActivityService.create(inactivityPayload);
          if (watcher.client) {
            await notificationsService.InactiveTimeNotification(watcher.client);
          }
        }
      } catch (error) {
        console.error(`Error checking inactivity for user ${userKey}:`, error.message || error);
      }
    }

    if (activeWatchers.size === 0 && monitorInterval) {
      clearInterval(monitorInterval);
      monitorInterval = null;
    }
  }

  async initTimer(userOrId, client, roomId = null) {
    const userId =
      userOrId && typeof userOrId === 'object' && userOrId._id
        ? String(userOrId._id)
        : String(userOrId);

    if (!userId) {
      return null;
    }

    await this.create(userId, roomId);

    const clientId = client ? client.id : null;
    activeWatchers.set(userId, {
      userId,
      roomId,
      client,
      clientId,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });

    if (client && typeof client.once === 'function') {
      client.once('disconnect', () => {
        this.stopTimer(userId, clientId).catch((error) => {
          console.error(`Error stopping timer on disconnect for user ${userId}:`, error.message);
        });
      });
    }

    this.ensureMonitorLoop();
    return { userId, roomId, active: true };
  }

  async stopTimer(userId, expectedClientId = null) {
    if (!userId) {
      return;
    }

    const userKey = String(userId);
    const currentWatcher = activeWatchers.get(userKey);
    if (expectedClientId && currentWatcher && currentWatcher.clientId !== expectedClientId) {
      return;
    }

    activeWatchers.delete(userKey);

    if (activeWatchers.size === 0 && monitorInterval) {
      clearInterval(monitorInterval);
      monitorInterval = null;
    }

    try {
      await InactiveTime.findOneAndUpdate(
        { userId: userKey },
        { $set: { active: false } }
      );
    } catch (error) {
      console.error(`Error marking timer inactive for user ${userKey}:`, error.message);
    }
  }

  async stopTimersByRoomId(roomId) {
    if (!roomId) {
      return 0;
    }

    const roomKey = String(roomId);
    let stoppedCount = 0;

    for (const [userKey, watcher] of Array.from(activeWatchers.entries())) {
      if (watcher && watcher.roomId && String(watcher.roomId) === roomKey) {
        activeWatchers.delete(userKey);
        stoppedCount += 1;
      }
    }

    if (activeWatchers.size === 0 && monitorInterval) {
      clearInterval(monitorInterval);
      monitorInterval = null;
    }

    try {
      await InactiveTime.updateMany({ roomId }, { $set: { active: false } });
    } catch (error) {
      console.error(`Error marking timers inactive for room ${roomKey}:`, error.message);
    }

    return stoppedCount;
  }

  stopAllTimers() {
    activeWatchers.clear();
    if (monitorInterval) {
      clearInterval(monitorInterval);
      monitorInterval = null;
    }
  }

  getActiveWatchersCount() {
    return activeWatchers.size;
  }
}

module.exports = {
  InactiveTimeService,
  INACTIVITY_LIMIT_SECONDS,
  CHECK_INTERVAL_MS,
  SESSION_TTL_MS,
};
