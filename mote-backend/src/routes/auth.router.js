const express = require('express');
const validatorHandler = require('../middlewares/validator.handler');
const { googleLoginDto } = require('../dtos/auth.dtos');
const AuthService = require('../services/auth.service');

const router = express.Router();
const authService = new AuthService();

// Ruta para autenticar un usuario con Google ID Token
router.post(
  '/login',
  validatorHandler(googleLoginDto, 'body'),
  async (req, res, next) => {
    try {
      const { idToken } = req.body;
      const result = await authService.loginWithGoogle(idToken);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
