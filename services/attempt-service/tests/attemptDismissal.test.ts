import { createServer } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import type { FilterQuery, UpdateQuery } from 'mongoose';
import type { AttemptFields } from '../src/models/Attempt.model.js';
import User from '../src/models/User.model.js';
import { errorHandler } from '../src/middleware/error.middleware.js';

Object.assign(process.env, {
  PORT: '5004',
  MONGO_URI: 'mongodb://127.0.0.1:27017/attempt_dismissal_test',
  JWT_SECRET: 'test-key-just-for-the-attempt-dismissal-suite',
  CLIENT_URL: 'http://localhost:5173',
});

const Attempt = {
  find: jest.fn<(filter: FilterQuery<AttemptFields>) => object>(),
  updateOne: jest.fn<(filter: FilterQuery<AttemptFields>, update: UpdateQuery<AttemptFields>) =>
    Promise<{ matchedCount: number }>>(),
};

jest.unstable_mockModule('../src/models/Attempt.model.js', () => ({ default: Attempt }));
jest.unstable_mockModule('../src/services/outbox/outbox.service.js', () => ({
  stageOutboxEvent: jest.fn(),
  startOutboxWorker: jest.fn(),
}));

const { dismissFromContinue, getInProgressAttempts } = await import('../src/controllers/attempt.controller.js');
const attemptId = '64b000000000000000000001';
const user = new User({ _id: '64b000000000000000000002' });
const app = express();
app.use((req, _res, next) => {
  req.user = user;
  next();
});
app.get('/in-progress', getInProgressAttempts);
app.patch('/:id/dismiss', dismissFromContinue);
app.use(errorHandler);

const server = createServer(app);
let origin: string;

beforeAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP listener');
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
});

function mockFind(rows: readonly unknown[]) {
  const chain = {
    sort: jest.fn(),
    limit: jest.fn(),
    populate: jest.fn<(path: string, fields: string) => object>(),
    lean: jest.fn<() => Promise<readonly unknown[]>>().mockResolvedValue(rows),
  };
  chain.sort.mockReturnValue(chain);
  chain.limit.mockReturnValue(chain);
  chain.populate.mockReturnValue(chain);
  Attempt.find.mockReturnValue(chain);
  return chain;
}

describe('attempt dismissal from Continue Solving', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('hides an owned in-progress attempt without changing its attempt status', async () => {
    Attempt.updateOne.mockResolvedValue({ matchedCount: 1 });
    const response = await fetch(`${origin}/${attemptId}/dismiss`, { method: 'PATCH' });
    const body: unknown = await response.json();

    expect(Attempt.updateOne).toHaveBeenCalledWith(
      { _id: attemptId, userId: user._id, completed: false, status: 'in_progress' },
      { $set: { dismissedFromContinueAt: expect.any(Date) } },
    );
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ data: { dismissedFromContinue: true } });
  });

  it('does not dismiss an attempt that is not owned or in progress', async () => {
    Attempt.updateOne.mockResolvedValue({ matchedCount: 0 });
    const response = await fetch(`${origin}/${attemptId}/dismiss`, { method: 'PATCH' });
    const body: unknown = await response.json();

    expect(response.status).toBe(404);
    expect(body).toMatchObject({ message: 'In-progress attempt not found' });
  });

  it('omits dismissed attempts from the in-progress list', async () => {
    mockFind([]);
    const response = await fetch(`${origin}/in-progress?limit=15`);
    const body: unknown = await response.json();

    expect(Attempt.find).toHaveBeenCalledWith({
      userId: user._id,
      completed: false,
      status: 'in_progress',
      dismissedFromContinueAt: null,
    });
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ data: { attempts: [] } });
  });

  it('includes the quiz thumbnail in in-progress attempts', async () => {
    const thumbnail = 'https://cdn.example.test/quiz-cover.webp';
    const chain = mockFind([{
      _id: '64b000000000000000000003',
      quizId: { _id: '64b000000000000000000004', title: 'Quiz', thumbnail, isChallenge: false },
      status: 'in_progress',
      answers: [],
    }]);

    const response = await fetch(`${origin}/in-progress`);
    const body: unknown = await response.json();

    expect(chain.populate).toHaveBeenCalledWith(
      'quizId',
      'title thumbnail questionCount settings isChallenge deadlineAt',
    );
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ data: { attempts: [{ quizId: { thumbnail } }] } });
  });
});
