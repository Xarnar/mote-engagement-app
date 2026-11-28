const test = require('node:test');
const assert = require('node:assert/strict');

const AuthService = require('../src/services/auth.service');
const validatorHandler = require('../src/middlewares/validator.handler');
const { googleLoginDto } = require('../src/dtos/auth.dtos');
const { boomErrorHandler } = require('../src/middlewares/error.handler');

function createMockUserService(initialUsers = []) {
  const users = [...initialUsers];
  const createdPayloads = [];

  return {
    users,
    createdPayloads,
    async getByEmail(email) {
      return users.find((u) => u.email === email) || null;
    },
    async createAdmin(data) {
      createdPayloads.push(data);
      const user = { _id: `user-${users.length + 1}`, ...data };
      users.push(user);
      return user;
    },
  };
}

function runValidationMiddleware(body) {
  const middleware = validatorHandler(googleLoginDto, 'body');
  const req = { body };
  const res = {
    statusCode: 200,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.payload = data;
      return this;
    },
  };

  let nextCalled = false;
  let capturedErr = null;

  middleware(req, res, (err) => {
    if (err) {
      capturedErr = err;
      boomErrorHandler(err, req, res, () => {});
    } else {
      nextCalled = true;
    }
  });

  return { nextCalled, capturedErr, statusCode: res.statusCode, payload: res.payload };
}

test('AuthService.loginWithGoogle creates ADMIN_ROLE for verified new Google user', async () => {
  const userService = createMockUserService();
  const mockGoogleClient = {
    async verifyIdToken({ idToken, audience }) {
      assert.equal(idToken, 'valid-google-id-token');
      assert.equal(audience, 'test-client-id');
      return {
        getPayload: () => ({
          sub: 'google-sub-123',
          email: 'Teacher@ucuenca.edu.ec',
          email_verified: true,
          name: 'Prof. Demo',
          picture: 'https://example.com/avatar.png',
        }),
      };
    },
  };

  const authService = new AuthService({
    googleClient: mockGoogleClient,
    userService,
    googleClientId: 'test-client-id',
    jwtGenerator: async (id, rol) => `jwt-${id}-${rol}`,
  });

  const result = await authService.loginWithGoogle('valid-google-id-token');

  assert.deepEqual(result, {
    ok: true,
    token: 'jwt-user-1-ADMIN_ROLE',
    userId: 'user-1',
    rol: 'ADMIN_ROLE',
  });
  assert.equal(userService.createdPayloads.length, 1);
  assert.deepEqual(userService.createdPayloads[0], {
    name: 'Prof. Demo',
    email: 'teacher@ucuenca.edu.ec',
    avatar: 'https://example.com/avatar.png',
    google: true,
    idGoogle: 'google-sub-123',
    rol: 'ADMIN_ROLE',
  });
});

test('AuthService.loginWithGoogle reuses existing ADMIN_ROLE user without duplicating', async () => {
  const userService = createMockUserService([
    { _id: 'admin-42', email: 'docente@ucuenca.edu.ec', rol: 'ADMIN_ROLE', status: true },
  ]);
  const mockGoogleClient = {
    async verifyIdToken() {
      return {
        getPayload: () => ({
          sub: 'google-sub-42',
          email: 'docente@ucuenca.edu.ec',
          email_verified: true,
          name: 'Docente',
        }),
      };
    },
  };

  const authService = new AuthService({
    googleClient: mockGoogleClient,
    userService,
    googleClientId: 'test-client-id',
    jwtGenerator: async (id, rol) => `jwt-${id}-${rol}`,
  });

  const result = await authService.loginWithGoogle('valid-google-id-token');

  assert.equal(userService.createdPayloads.length, 0);
  assert.deepEqual(result, {
    ok: true,
    token: 'jwt-admin-42-ADMIN_ROLE',
    userId: 'admin-42',
    rol: 'ADMIN_ROLE',
  });
});

test('AuthService.loginWithGoogle rejects existing USER_ROLE with 403 Forbidden', async () => {
  const userService = createMockUserService([
    { _id: 'student-1', email: 'student@ucuenca.edu.ec', rol: 'USER_ROLE', status: true },
  ]);
  const mockGoogleClient = {
    async verifyIdToken() {
      return {
        getPayload: () => ({
          sub: 'google-sub-99',
          email: 'student@ucuenca.edu.ec',
          email_verified: true,
        }),
      };
    },
  };

  const authService = new AuthService({
    googleClient: mockGoogleClient,
    userService,
    googleClientId: 'test-client-id',
    jwtGenerator: async () => 'should-not-generate',
  });

  await assert.rejects(
    () => authService.loginWithGoogle('valid-google-id-token'),
    (err) => err.isBoom && err.output.statusCode === 403
  );
});

test('AuthService.loginWithGoogle rejects disabled account with 401 Unauthorized', async () => {
  const userService = createMockUserService([
    { _id: 'admin-disabled', email: 'disabled@ucuenca.edu.ec', rol: 'ADMIN_ROLE', status: false },
  ]);
  const mockGoogleClient = {
    async verifyIdToken() {
      return {
        getPayload: () => ({
          sub: 'google-sub-disabled',
          email: 'disabled@ucuenca.edu.ec',
          email_verified: true,
        }),
      };
    },
  };

  const authService = new AuthService({
    googleClient: mockGoogleClient,
    userService,
    googleClientId: 'test-client-id',
    jwtGenerator: async () => 'should-not-generate',
  });

  await assert.rejects(
    () => authService.loginWithGoogle('valid-google-id-token'),
    (err) => err.isBoom && err.output.statusCode === 401
  );
});

test('AuthService.loginWithGoogle rejects invalid or expired Google token with 401', async () => {
  const userService = createMockUserService();
  const mockGoogleClient = {
    async verifyIdToken() {
      throw new Error('Wrong recipient, payload audience != requiredAudience');
    },
  };

  const authService = new AuthService({
    googleClient: mockGoogleClient,
    userService,
    googleClientId: 'test-client-id',
  });

  await assert.rejects(
    () => authService.loginWithGoogle('tampered-token'),
    (err) => err.isBoom && err.output.statusCode === 401
  );
});

test('AuthService.loginWithGoogle rejects unverified Google email with 401', async () => {
  const userService = createMockUserService();
  const mockGoogleClient = {
    async verifyIdToken() {
      return {
        getPayload: () => ({
          sub: 'google-sub-unverified',
          email: 'unverified@example.com',
          email_verified: false,
        }),
      };
    },
  };

  const authService = new AuthService({
    googleClient: mockGoogleClient,
    userService,
    googleClientId: 'test-client-id',
  });

  await assert.rejects(
    () => authService.loginWithGoogle('valid-token-unverified-email'),
    (err) => err.isBoom && err.output.statusCode === 401
  );
});

test('AuthService.loginWithGoogle fails with 500 when GOOGLE_CLIENT_ID is missing', async () => {
  const authService = new AuthService({
    googleClient: { verifyIdToken: async () => ({}) },
    userService: createMockUserService(),
    googleClientId: '',
  });

  await assert.rejects(
    () => authService.loginWithGoogle('any-token'),
    (err) => err.isBoom && err.output.statusCode === 500
  );
});

test('googleLoginDto + validatorHandler rejects forged rol or missing idToken with 400 and does not call next()', () => {
  const exploitRes = runValidationMiddleware({ email: 'attacker@example.com', rol: 'admin' });
  assert.equal(exploitRes.statusCode, 400);
  assert.equal(exploitRes.nextCalled, false);
  assert.ok(exploitRes.capturedErr?.isBoom);

  const extraFieldRes = runValidationMiddleware({ idToken: '1234567890abcdef', rol: 'ADMIN_ROLE' });
  assert.equal(extraFieldRes.statusCode, 400);
  assert.equal(extraFieldRes.nextCalled, false);
  assert.ok(extraFieldRes.capturedErr?.isBoom);

  const validRes = runValidationMiddleware({ idToken: '1234567890abcdef' });
  assert.equal(validRes.nextCalled, true);
  assert.equal(validRes.capturedErr, null);
});
