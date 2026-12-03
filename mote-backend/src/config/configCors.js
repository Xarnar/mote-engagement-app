const config = require('../config/config');

const normalizeOrigin = (value) => value.trim().replace(/\/+$/, '');

const configuredOrigins = (config.myDomainApp || '')
  .split(',')
  .map(normalizeOrigin)
  .filter(Boolean);

const whitelist = Array.from(
  new Set([
    ...configuredOrigins,
    'http://localhost',
    'http://localhost:4200',
    'https://mote.ucuenca.edu.ec',
  ])
);

const options = {
  origin: (origin, callback) => {
    if (!origin || whitelist.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`Origin: ${origin}\nWhitelist: ${whitelist}`));
    }
  },
};

module.exports = options;
