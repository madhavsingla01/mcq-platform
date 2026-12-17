import { Challenge, type ChallengeFields } from '../../domain/entities/Challenge.js';
import type { QuizSnapshot } from '../../domain/repositories/IQuizRepository.js';
import type { IQuestionRepository } from '../../domain/repositories/IQuestionRepository.js';

type CreateChallengeInput = Omit<ChallengeFields, 'id' | 'challengeStatus' | 'createdAt' | 'updatedAt'> & { tags?: string[] };

interface ChallengeQuizCreation extends Record<string, unknown> {
  title: string;
  description: string;
  uploader: string | null;
  questionCount: number;
  totalMarks: number;
  isChallenge: true;
  deadlineAt: Date | null;
  durationMinutes: number;
  accessType: string;
  inviteAccessType: string | null;
  challengeStatus: string | null;
  visibility: 'public' | 'private';
  isPublic: boolean;
  settings: Record<string, unknown>;
  tags: string[];
}

interface CreateChallengeDependencies<Quiz extends QuizSnapshot> {
  quizRepository: { save(quiz: ChallengeQuizCreation): Promise<Quiz | null> };
  questionRepository: Pick<IQuestionRepository, 'saveMany'>;
}

export class CreateChallengeUseCase<Quiz extends QuizSnapshot> {
  private readonly quizRepository: CreateChallengeDependencies<Quiz>['quizRepository'];
  private readonly questionRepository: CreateChallengeDependencies<Quiz>['questionRepository'];

  constructor({ quizRepository, questionRepository }: CreateChallengeDependencies<Quiz>) {
    this.quizRepository = quizRepository;
    this.questionRepository = questionRepository;
  }

  async execute(challengeData: CreateChallengeInput) {
    const challenge = new Challenge({
      title: challengeData.title,
      description: challengeData.description,
      uploaderId: challengeData.uploaderId,
      questions: challengeData.questions || [],
      durationMinutes: challengeData.durationMinutes,
      deadlineAt: challengeData.deadlineAt,
      accessType: challengeData.accessType || 'public',
      inviteAccessType: challengeData.inviteAccessType || null,
      challengeStatus: 'active',
      settings: challengeData.settings || {},
    });

    // Enforce domain invariants
    challenge.validate();

    // Persist via repositories
    const savedQuiz = await this.quizRepository.save({
      title: challenge.title,
      description: challenge.description,
      uploader: challenge.uploaderId,
      questionCount: challenge.questions.length,
      totalMarks: challenge.questions.length,
      isChallenge: true,
      deadlineAt: challenge.deadlineAt,
      durationMinutes: challenge.durationMinutes,
      accessType: challenge.accessType,
      inviteAccessType: challenge.inviteAccessType,
      challengeStatus: challenge.challengeStatus,
      visibility: challenge.accessType === 'public' ? 'public' : 'private',
      isPublic: challenge.accessType === 'public',
      settings: {
        timeLimit: challenge.durationMinutes,
        timerMode: 'strict',
        ...challenge.settings,
      },
      tags: challengeData.tags || [],
    });

    const quizId = savedQuiz?._id || savedQuiz?.id;
    if (!savedQuiz || !quizId) throw new Error('Failed to persist the challenge');

    if (challenge.questions.length > 0) {
      const questionRecords = challenge.questions.map((q, index) => ({
        ...q,
        quizId,
        questionNumber: q.questionNumber || index + 1,
        orderIndex: index,
        marks: 1,
      }));
      await this.questionRepository.saveMany(questionRecords);
    }

    return savedQuiz;
  }
}

export default CreateChallengeUseCase;
