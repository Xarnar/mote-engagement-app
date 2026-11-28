const { DashboardActivity } = require('../database/entities/dashboard-activity.entity');
const activity = require('./../../utils/enums/activity.enum');

const TEN_MINUTES_MS = 10 * 60 * 1000;
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

// Runtime timer handles indexed by roomId (never shared business state)
const roomIntervals = new Map();

class DashboardActivityService {
  async createAll(roomId) {
    try {
      const activities = Object.values(activity);
      for (const activityType of activities) {
        await DashboardActivity.findOneAndUpdate(
          { roomId, activityType },
          {
            $setOnInsert: {
              roomId,
              activityType,
              count: 0,
              historial: [],
              activeUsers: [],
              createAt: new Date(),
              updateAt: new Date(),
            },
          },
          { upsert: true, new: true }
        );
      }

      const roomKey = String(roomId);
      this.clearIntervalByRoomId(roomKey);

      const intervalId = setInterval(async () => {
        try {
          for (const activityType of activities) {
            await this.updateHistorialDashboardActivity(roomId, activityType);
          }
        } catch (error) {
          console.error(`Error updating historial for room ${roomKey}:`, error.message);
        }
      }, TEN_MINUTES_MS);

      const timeoutId = setTimeout(() => {
        this.clearIntervalByRoomId(roomKey);
        console.log(`Interval cleared after 2 hours for room ${roomKey}.`);
      }, TWO_HOURS_MS);

      roomIntervals.set(roomKey, { intervalId, timeoutId });
    } catch (error) {
      throw new Error(`Error creating DashboardActivity: ${error.message}`);
    }
  }

  async getAll() {
    try {
      return await DashboardActivity.find().select('-activeUsers');
    } catch (error) {
      throw new Error(`Error fetching all DashboardActivity: ${error.message}`);
    }
  }

  async getById(roomId) {
    try {
      return await DashboardActivity.find({ roomId }).select('-activeUsers');
    } catch (error) {
      throw new Error(`Error fetching DashboardActivity by ID: ${error.message}`);
    }
  }

  clearIntervalByRoomId(roomId) {
    if (!roomId) {
      return;
    }
    const roomKey = String(roomId);
    const entry = roomIntervals.get(roomKey);
    if (!entry) {
      return;
    }
    clearInterval(entry.intervalId);
    clearTimeout(entry.timeoutId);
    roomIntervals.delete(roomKey);
  }

  async clearAllIntervals() {
    if (roomIntervals.size === 0) {
      console.log('There are no intervals to clear.');
      return;
    }

    for (const [roomKey, entry] of roomIntervals.entries()) {
      clearInterval(entry.intervalId);
      clearTimeout(entry.timeoutId);
      roomIntervals.delete(roomKey);
    }
    console.log('All intervals cleared.');
  }

  async updateDataDashboardActivity(roomId, userId, activityType) {
    if (!roomId || !userId || !activityType) {
      return null;
    }

    const normalizedUserId = String(userId);
    const updatedActivity = await DashboardActivity.findOneAndUpdate(
      {
        roomId,
        activityType,
        activeUsers: { $ne: normalizedUserId },
      },
      {
        $addToSet: { activeUsers: normalizedUserId },
        $inc: { count: 1 },
        $set: { updateAt: new Date() },
      },
      {
        new: true,
        projection: { activeUsers: 0 },
      }
    );

    return updatedActivity;
  }

  async updateHistorialDashboardActivity(roomId, activityType) {
    return await DashboardActivity.findOneAndUpdate(
      { roomId, activityType },
      [
        {
          $set: {
            historial: {
              $concatArrays: [
                { $ifNull: ['$historial', []] },
                [{ $ifNull: ['$count', 0] }],
              ],
            },
            count: 0,
            activeUsers: [],
            updateAt: new Date(),
          },
        },
      ],
      {
        new: true,
        projection: { activeUsers: 0 },
      }
    );
  }
}

module.exports = { DashboardActivityService };
