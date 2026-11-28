const { DashboardEmotions } = require('../database/entities/dashboard-emotions.entity');

const VALID_EMOTIONS = ['surprised', 'afraid', 'angry', 'sad', 'happy'];

class DashboardEmotionsService {
  async create(data) {
    try {
      const newDashboardEmotions = new DashboardEmotions(data);
      return await newDashboardEmotions.save();
    } catch (error) {
      throw new Error(`Error creating DashboardEmotions: ${error.message}`);
    }
  }

  async getAll() {
    try {
      return await DashboardEmotions.find().select('-userEmotions');
    } catch (error) {
      throw new Error(`Error fetching all DashboardEmotions: ${error.message}`);
    }
  }

  async getById(roomId) {
    try {
      return await DashboardEmotions.findOne({ roomId }).select('-userEmotions');
    } catch (error) {
      throw new Error(`Error fetching DashboardEmotions by ID: ${error.message}`);
    }
  }

  async updateEmotion(emotion, userId, roomId) {
    if (!roomId || !userId || !VALID_EMOTIONS.includes(emotion)) {
      return null;
    }

    const normalizedUserId = String(userId);
    const emotionUpdates = VALID_EMOTIONS.reduce((acc, emo) => {
      if (emo === emotion) {
        acc[emo] = {
          $cond: [
            { $eq: ['$_prevEmotion', emotion] },
            { $ifNull: [`$${emo}`, 0] },
            { $add: [{ $ifNull: [`$${emo}`, 0] }, 1] },
          ],
        };
      } else {
        acc[emo] = {
          $cond: [
            { $eq: ['$_prevEmotion', emo] },
            { $max: [0, { $subtract: [{ $ifNull: [`$${emo}`, 0] }, 1] }] },
            { $ifNull: [`$${emo}`, 0] },
          ],
        };
      }
      return acc;
    }, {});

    const emotionsDashboard = await DashboardEmotions.findOneAndUpdate(
      { roomId },
      [
        {
          $set: {
            _prevEmotion: {
              $let: {
                vars: {
                  matched: {
                    $arrayElemAt: [
                      {
                        $filter: {
                          input: { $ifNull: ['$userEmotions', []] },
                          as: 'entry',
                          cond: { $eq: ['$$entry.userId', normalizedUserId] },
                        },
                      },
                      0,
                    ],
                  },
                },
                in: '$$matched.emotion',
              },
            },
          },
        },
        {
          $set: {
            ...emotionUpdates,
            userEmotions: {
              $concatArrays: [
                {
                  $filter: {
                    input: { $ifNull: ['$userEmotions', []] },
                    as: 'entry',
                    cond: { $ne: ['$$entry.userId', normalizedUserId] },
                  },
                },
                [{ userId: normalizedUserId, emotion }],
              ],
            },
          },
        },
        {
          $unset: '_prevEmotion',
        },
      ],
      {
        new: true,
        upsert: true,
        projection: { userEmotions: 0 },
      }
    );

    return emotionsDashboard;
  }
}

module.exports = { DashboardEmotionsService, VALID_EMOTIONS };
