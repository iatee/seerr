import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';

import {
  QuotaRequestStatus,
  QuotaRequestType,
} from '@server/constants/quotaRequest';
import { getRepository } from '@server/datasource';
import QuotaRequest from '@server/entity/QuotaRequest';
import { User } from '@server/entity/User';
import notificationManager, { Notification } from '@server/lib/notifications';
import { getSettings } from '@server/lib/settings';
import { checkUser } from '@server/middleware/auth';
import { setupTestDb } from '@server/test/db';
import type { Express } from 'express';
import express from 'express';
import session from 'express-session';
import request from 'supertest';
import authRoutes from './auth';
import quotaRequestRoutes from './quotaRequest';

const sendNotificationMock = mock.method(
  notificationManager,
  'sendNotification',
  () => undefined
).mock;

let app: Express;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(
    session({
      secret: 'test-secret',
      resave: false,
      saveUninitialized: false,
    })
  );
  app.use(checkUser);
  app.use('/auth', authRoutes);
  app.use('/quotaRequest', quotaRequestRoutes);
  app.use(
    (
      err: { status?: number; message?: string },
      _req: express.Request,
      res: express.Response,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      _next: express.NextFunction
    ) => {
      res
        .status(err.status ?? 500)
        .json({ status: err.status ?? 500, message: err.message });
    }
  );
  return app;
}

before(async () => {
  app = createApp();
});

setupTestDb();

beforeEach(() => {
  sendNotificationMock.resetCalls();
  const settings = getSettings();
  settings.main.defaultQuotas = {
    movie: { quotaLimit: 5, quotaDays: 7 },
    tv: { quotaLimit: 0, quotaDays: 7 },
  };
});

async function loginAs(email: string, password: string) {
  const settings = getSettings();
  const priorLocalLogin = settings.main.localLogin;
  settings.main.localLogin = true;

  try {
    const agent = request.agent(app);
    const res = await agent.post('/auth/local').send({ email, password });
    assert.strictEqual(res.status, 200);
    return agent;
  } finally {
    settings.main.localLogin = priorLocalLogin;
  }
}

const getDemoUser = () =>
  getRepository(User).findOneOrFail({ where: { email: 'demo@seerr.dev' } });

describe('POST /quotaRequest', () => {
  it('creates a pending request and notifies admins', async () => {
    const agent = await loginAs('demo@seerr.dev', 'test1234');
    const res = await agent.post('/quotaRequest').send({
      type: QuotaRequestType.MOVIE,
      requestedLimit: 10,
      reason: 'Holiday movie marathon',
    });

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.status, QuotaRequestStatus.PENDING);
    assert.strictEqual(res.body.currentLimit, 5);
    assert.strictEqual(res.body.requestedLimit, 10);

    assert.strictEqual(sendNotificationMock.callCount(), 1);
    const [type, payload] = sendNotificationMock.calls[0].arguments;
    assert.strictEqual(type, Notification.QUOTA_REQUEST_PENDING);
    assert.strictEqual(payload?.notifyAdmin, true);
  });

  it('rejects a limit that is not higher than the current one', async () => {
    const agent = await loginAs('demo@seerr.dev', 'test1234');
    const res = await agent
      .post('/quotaRequest')
      .send({ type: QuotaRequestType.MOVIE, requestedLimit: 5 });

    assert.strictEqual(res.status, 400);
  });

  it('rejects a request when the user has no limit', async () => {
    const agent = await loginAs('demo@seerr.dev', 'test1234');
    const res = await agent
      .post('/quotaRequest')
      .send({ type: QuotaRequestType.TV, requestedLimit: 10 });

    assert.strictEqual(res.status, 400);
  });

  it('allows only one pending request per type', async () => {
    const agent = await loginAs('demo@seerr.dev', 'test1234');
    const first = await agent
      .post('/quotaRequest')
      .send({ type: QuotaRequestType.MOVIE, requestedLimit: 10 });
    assert.strictEqual(first.status, 201);

    const second = await agent
      .post('/quotaRequest')
      .send({ type: QuotaRequestType.MOVIE, requestedLimit: 20 });
    assert.strictEqual(second.status, 409);
  });
});

describe('POST /quotaRequest/:id/approve', () => {
  it('raises the user limit', async () => {
    const user = await loginAs('demo@seerr.dev', 'test1234');
    const created = await user
      .post('/quotaRequest')
      .send({ type: QuotaRequestType.MOVIE, requestedLimit: 10 });

    const admin = await loginAs('admin@seerr.dev', 'test1234');
    const res = await admin
      .post(`/quotaRequest/${created.body.id}/approve`)
      .send({ approvedLimit: 8 });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.status, QuotaRequestStatus.APPROVED);
    assert.strictEqual(res.body.approvedLimit, 8);

    const demo = await getDemoUser();
    assert.strictEqual(demo.movieQuotaLimit, 8);

    const [type, payload] = sendNotificationMock.calls[1].arguments;
    assert.strictEqual(type, Notification.QUOTA_REQUEST_RESOLVED);
    assert.strictEqual(payload?.notifyUser?.id, demo.id);
  });

  it('cannot be used by regular users', async () => {
    const user = await loginAs('demo@seerr.dev', 'test1234');
    const created = await user
      .post('/quotaRequest')
      .send({ type: QuotaRequestType.MOVIE, requestedLimit: 10 });

    const res = await user.post(`/quotaRequest/${created.body.id}/approve`);
    assert.strictEqual(res.status, 403);

    const demo = await getDemoUser();
    assert.strictEqual(demo.movieQuotaLimit, null);
  });
});

describe('POST /quotaRequest/:id/decline', () => {
  it('declines without changing the limit', async () => {
    const user = await loginAs('demo@seerr.dev', 'test1234');
    const created = await user
      .post('/quotaRequest')
      .send({ type: QuotaRequestType.MOVIE, requestedLimit: 10 });

    const admin = await loginAs('admin@seerr.dev', 'test1234');
    const res = await admin.post(`/quotaRequest/${created.body.id}/decline`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.status, QuotaRequestStatus.DECLINED);

    const demo = await getDemoUser();
    assert.strictEqual(demo.movieQuotaLimit, null);

    const again = await admin.post(`/quotaRequest/${created.body.id}/approve`);
    assert.strictEqual(again.status, 400);
  });
});

describe('GET /quotaRequest', () => {
  it('only returns own requests for regular users', async () => {
    const demo = await getDemoUser();
    const admin = await getRepository(User).findOneOrFail({
      where: { email: 'admin@seerr.dev' },
    });
    await getRepository(QuotaRequest).save([
      new QuotaRequest({
        type: QuotaRequestType.MOVIE,
        requestedLimit: 10,
        currentLimit: 5,
        requestedBy: demo,
      }),
      new QuotaRequest({
        type: QuotaRequestType.MOVIE,
        requestedLimit: 10,
        currentLimit: 5,
        requestedBy: admin,
      }),
    ]);

    const user = await loginAs('demo@seerr.dev', 'test1234');
    const res = await user.get('/quotaRequest');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.results.length, 1);
    assert.strictEqual(res.body.results[0].requestedBy.id, demo.id);

    const adminAgent = await loginAs('admin@seerr.dev', 'test1234');
    const all = await adminAgent.get('/quotaRequest?filter=pending');
    assert.strictEqual(all.body.results.length, 2);

    const count = await adminAgent.get('/quotaRequest/count');
    assert.strictEqual(count.body.pending, 2);
  });
});
