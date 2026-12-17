import { Challenge } from '../../domain/entities/Challenge.js';
import { recordId } from '../useCaseRepositories.js';
import type { QuestionInput, UseCaseRepositories } from '../useCaseRepositories.js';

type ChallengeData = Omit<ConstructorParameters<typeof Challenge>[0], 'questions'> & {
  questions?: QuestionInput[];
  tags?: string[];
};

interface Repositories {
  quizRepository: Pick<UseCaseRepositories['quizRepository'], 'save'>;
  questionRepository: Pick<UseCaseRepositories['questionRepository'], 'saveMany'>;
}

export class CreateChallengeUseCase {
  constructor(private readonly repositories: Repositories) {}

  async execute(challengeData: ChallengeData) {
    const questions = challengeData.questions || [];
    const challenge = new Challenge({
      title: challengeData.title,
      description: challengeData.description ?? '',
      uploaderId: challengeData.uploaderId ?? null,
      questions,
      durationMinutes: challengeData.durationMinutes ?? 0,
      deadlineAt: challengeData.deadlineAt ?? null,
      accessType: challengeData.accessType || 'public',
      inviteAccessType: challengeData.inviteAccessType || null,
      challengeStatus: 'active',
      settings: challengeData.settings || {},
    });

    // Enforce domain invariants
    challenge.validate();

    // Persist via repositories
    const savedQuiz = await this.repositories.quizRepository.save({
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

    if (questions.length > 0) {
      const quizId = recordId(savedQuiz);
      const questionRecords = questions.map((q, index) => ({
        ...q,
        quizId,
        questionNumber: q.questionNumber || index + 1,
        orderIndex: index,
        marks: 1,
      }));
      await this.repositories.questionRepository.saveMany(questionRecords);
    }

    return savedQuiz;
  }
}

export default CreateChallengeUseCase;
