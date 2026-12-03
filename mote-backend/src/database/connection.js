/* eslint-disable no-console */
const mongoose = require('mongoose');
const config = require('../config/config');

const URI = `mongodb://${config.dbUser}:${config.dbPassword}@${config.dbHost}:${config.dbPort}/${config.dbName}`;
const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 3000;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getConnection(retries = MAX_RETRIES, delayMs = RETRY_DELAY_MS) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const connection = await mongoose.connect(`${URI}?authSource=admin&readPreference=primary`);
      console.log(`Connected to MongoDB (${config.dbHost}:${config.dbPort}/${config.dbName})`);
      return connection;
    } catch (error) {
      console.error(
        `Database connection attempt ${attempt}/${retries} failed (${config.dbHost}:${config.dbPort}/${config.dbName}): ${error.message || error}`
      );
      if (attempt < retries) {
        await delay(delayMs);
      }
    }
  }
  console.error('Could not connect to MongoDB after maximum retries.');
  return null;
}

module.exports = getConnection;
