const SegmentQuickResponse = require('../database/entities/segment-quick-response.entity');
const { STUDENT_MODALITIES } = require('../database/entities/segment-quick-response.entity');

function normalizeModality(modality) {
  if (typeof modality === 'string' && STUDENT_MODALITIES.includes(modality)) {
    return modality;
  }
  return 'no_especificado';
}

class SegmentQuickResponseService {
  async upsertResponse({
    roomId,
    segmentIndex,
    userId,
    modality = 'no_especificado',
    comprehension,
    affective,
  }) {
    const normalizedUserId = String(userId);
    const normalizedModality = normalizeModality(modality);

    return await SegmentQuickResponse.findOneAndUpdate(
      {
        roomId,
        segmentIndex,
        userId: normalizedUserId,
      },
      {
        $set: {
          modality: normalizedModality,
          comprehension,
          affective,
          createdAt: new Date(),
        },
      },
      {
        upsert: true,
        new: true,
        runValidators: true,
      }
    );
  }

  async getByRoomId(roomId) {
    return await SegmentQuickResponse.find({ roomId });
  }

  async getSegmentSummary(roomId, segmentIndex) {
    const responses = await SegmentQuickResponse.find({ roomId, segmentIndex });
    const byModality = {
      aula: 0,
      distancia: 0,
      no_especificado: 0,
    };

    let incomprehensionCount = 0;
    let negativeAffectCount = 0;

    for (const resp of responses) {
      if (resp.comprehension === 1) {
        incomprehensionCount += 1;
      }
      if (resp.affective === 1) {
        negativeAffectCount += 1;
      }
      const mod = normalizeModality(resp.modality);
      byModality[mod] += 1;
    }

    return {
      roomId: String(roomId),
      segmentIndex,
      respondedCount: responses.length,
      incomprehensionCount,
      negativeAffectCount,
      byModality,
    };
  }
}

module.exports = SegmentQuickResponseService;
module.exports.normalizeModality = normalizeModality;
