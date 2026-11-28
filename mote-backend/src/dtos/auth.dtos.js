const Joi = require('joi');

const googleLoginDto = Joi.object({
  idToken: Joi.string().trim().min(10).required(),
});

module.exports = { googleLoginDto };
