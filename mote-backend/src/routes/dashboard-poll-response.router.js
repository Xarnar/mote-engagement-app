const express = require('express');
const router = express.Router();

// Import the DashboardPollResponseService
const { DashboardPollResponseService } = require('../services/dashboard-poll-response.service');
const { verifyJWT } = require('../middlewares/auth.handler');
const dashboardPollResponseService = new DashboardPollResponseService();

router.use(verifyJWT);

// Route to get a poll response by roomId
router.get('/:roomId', async (req, res, next) => {
  const { roomId } = req.params;
  try {
    const dashboardPollResponse = await dashboardPollResponseService.getById(roomId);
    res.json(dashboardPollResponse);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
