const { DashboardPollResponse } = require('../database/entities/dashboard-poll-response.entity');

const normalizeDimensionUpdate = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { sum: value, count: 1 };
  }
  if (value && typeof value === 'object') {
    const sum = Number(value.sum) || 0;
    const count = Number(value.count) || 0;
    return { sum, count };
  }
  return { sum: 0, count: 0 };
};

class DashboardPollResponseService {
  async create(data) {
    try {
      const newDashboardPollResponse = new DashboardPollResponse(data);
      return await newDashboardPollResponse.save();
    } catch (error) {
      throw new Error(`Error creating DashboardPollResponse: ${error.message}`);
    }
  }

  async getAll() {
    try {
      return await DashboardPollResponse.find();
    } catch (error) {
      throw new Error(`Error fetching all DashboardPollResponses: ${error.message}`);
    }
  }

  async getById(roomId) {
    try {
      return await DashboardPollResponse.findOne({ roomId });
    } catch (error) {
      throw new Error(`Error fetching DashboardPollResponse by ID: ${error.message}`);
    }
  }

  async updateResponses(roomId, updateValues = {}) {
    try {
      const cognitive = normalizeDimensionUpdate(updateValues.cognitive);
      const emotional = normalizeDimensionUpdate(updateValues.emotional);
      const behavioral = normalizeDimensionUpdate(updateValues.behavioral);
      const now = new Date();

      const finalUpdatedResponse = await DashboardPollResponse.findOneAndUpdate(
        { roomId },
        [
          {
            $set: {
              createAt: { $ifNull: ['$createAt', now] },
              updateAt: now,
              totalResponses: { $add: [{ $ifNull: ['$totalResponses', 0] }, 1] },
              cognitiveSum: { $add: [{ $ifNull: ['$cognitiveSum', 0] }, cognitive.sum] },
              cognitiveCount: { $add: [{ $ifNull: ['$cognitiveCount', 0] }, cognitive.count] },
              emotionalSum: { $add: [{ $ifNull: ['$emotionalSum', 0] }, emotional.sum] },
              emotionalCount: { $add: [{ $ifNull: ['$emotionalCount', 0] }, emotional.count] },
              behavioralSum: { $add: [{ $ifNull: ['$behavioralSum', 0] }, behavioral.sum] },
              behavioralCount: { $add: [{ $ifNull: ['$behavioralCount', 0] }, behavioral.count] },
            },
          },
          {
            $set: {
              cognitive: {
                $cond: [
                  { $gt: ['$cognitiveCount', 0] },
                  { $divide: ['$cognitiveSum', '$cognitiveCount'] },
                  0,
                ],
              },
              emotional: {
                $cond: [
                  { $gt: ['$emotionalCount', 0] },
                  { $divide: ['$emotionalSum', '$emotionalCount'] },
                  0,
                ],
              },
              behavioral: {
                $cond: [
                  { $gt: ['$behavioralCount', 0] },
                  { $divide: ['$behavioralSum', '$behavioralCount'] },
                  0,
                ],
              },
            },
          },
        ],
        { new: true, upsert: true }
      );

      return finalUpdatedResponse;
    } catch (error) {
      throw new Error(`Error updating fields in DashboardPollResponse: ${error.message}`);
    }
  }
}

module.exports = { DashboardPollResponseService };
