import { ObjectId } from '../../../../contracts/v1/domain.js';
import { readApiFailure } from '../../../../contracts/v1/http.js';
import { BankQuestionCreateRequest, BankQuestionUpdateRequest, BankQuestionDeleteRequest, BankQuestionListQuery,
  BankQuestionCreateResponse, BankQuestionResponse, BankQuestionListResponse, BankQuestionDeleteResponse,
  BankQuestionImportResponse, BankQuestionCopyResponse, BankQuestionCopyRequest, BankQuizPickerResponse,
  type BankQuestionFields, type BankQuestionRecord } from '../../../../contracts/v1/question-bank.js';

export interface BankRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'; url: string; data?: unknown; signal: AbortSignal;
}
export type BankTransport = (request: BankRequest) => Promise<unknown>;
export class BankClientError extends Error {
  constructor(message: string, readonly status: number = 0) { super(message); this.name = 'BankClientError'; }
}
export type BankQuiz = ReturnType<typeof BankQuizPickerResponse.parse>['data']['quizzes'][number];
export type BankPage = ReturnType<typeof BankQuestionListResponse.parse>['data'];
export interface BankFilters { page?: number; limit?: number; search?: string; category?: string; difficulty?: BankQuestionFields['difficulty']; tag?: string }

/** Existing Gateway client is supplied by each app; no second authentication or token store. */
export class QuestionBankClient {
  readonly ownerId: string;
  constructor(ownerId: string, private readonly send: BankTransport) { this.ownerId = ObjectId.parse(ownerId); }
  private async request<T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } }, request: BankRequest): Promise<T> {
    let raw: unknown;
    try { raw = await this.send(request); }
    catch (error: unknown) {
      const failure = readApiFailure(error);
      const body = typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' ? error.message : '';
      const status = typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : failure.status;
      throw new BankClientError((status && body && !failure.status ? body : failure.message).slice(0, 1000), status);
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new BankClientError('The question bank returned an invalid response. Retry the request.', 502);
    return parsed.data;
  }
  private owned(item: BankQuestionRecord, id?: string) {
    if (item.userId !== this.ownerId || (id && item._id !== id)) throw new BankClientError('The question bank response did not match this account or question.', 502);
    return item;
  }
  async list(filters: BankFilters, signal: AbortSignal): Promise<BankPage> {
    const input = BankQuestionListQuery.parse(filters), query = new URLSearchParams();
    for (const [key, value] of Object.entries(input)) if (value !== undefined && value !== '') query.set(key, String(value));
    const { data } = await this.request(BankQuestionListResponse, { method: 'GET', url: `/quiz/bank?${query}`, signal });
    if (data.page !== input.page || data.limit !== input.limit) throw new BankClientError('The question bank returned the wrong page.', 502);
    return { ...data, items: data.items.map(item => this.owned(item)) };
  }
  async get(id: string, signal: AbortSignal) {
    ObjectId.parse(id);
    const response = await this.request(BankQuestionResponse, { method: 'GET', url: `/quiz/bank/${id}`, signal });
    return this.owned(response.data, id);
  }
  async create(fields: BankQuestionFields, signal: AbortSignal) {
    const response = await this.request(BankQuestionCreateResponse, { method: 'POST', url: '/quiz/bank', data: BankQuestionCreateRequest.parse(fields), signal });
    return { item: this.owned(response.data), duplicate: response.isDuplicate };
  }
  async update(item: BankQuestionRecord, fields: BankQuestionFields, signal: AbortSignal) {
    this.owned(item);
    const response = await this.request(BankQuestionResponse, { method: 'PUT', url: `/quiz/bank/${item._id}`,
      data: BankQuestionUpdateRequest.parse({ ...fields, correctAnswer: fields.correctAnswer === undefined ? null : fields.correctAnswer, version: item.version }), signal });
    return this.owned(response.data, item._id);
  }
  async remove(item: BankQuestionRecord, signal: AbortSignal) {
    this.owned(item);
    return this.request(BankQuestionDeleteResponse, { method: 'DELETE', url: `/quiz/bank/${item._id}`,
      data: BankQuestionDeleteRequest.parse({ version: item.version }), signal });
  }
  async importQuiz(quizId: string, signal: AbortSignal) {
    ObjectId.parse(quizId);
    return (await this.request(BankQuestionImportResponse, { method: 'POST', url: `/quiz/bank/from-quiz/${quizId}`, signal })).data;
  }
  async copy(item: BankQuestionRecord, quizId: string, signal: AbortSignal) {
    this.owned(item);
    const { data } = await this.request(BankQuestionCopyResponse, { method: 'POST', url: `/quiz/bank/use/${item._id}`,
      data: BankQuestionCopyRequest.parse({ targetQuizId: quizId }), signal });
    if (data.quizId !== quizId) throw new BankClientError('The copy response did not match the selected quiz.', 502);
    return data;
  }
  async quizzes(page: number, signal: AbortSignal) {
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw new BankClientError('Invalid quiz page', 400);
    const { data } = await this.request(BankQuizPickerResponse, { method: 'GET', url: `/quiz/my?includeDrafts=true&page=${page}&limit=20`, signal });
    if (data.pagination.page !== page || data.quizzes.some(quiz =>
      (typeof quiz.uploader === 'string' ? quiz.uploader : quiz.uploader._id) !== this.ownerId)) throw new BankClientError('Quiz selection did not match this account.', 502);
    return data;
  }
}
