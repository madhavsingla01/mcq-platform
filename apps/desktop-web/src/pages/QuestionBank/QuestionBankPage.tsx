import { useMemo } from 'react';
import { ObjectId } from '../../../../../contracts/v1/domain.js';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import { usePageSearch } from '../../components/search/PageSearchContext';
import { WorkspaceSidebarSection } from '../../components/layout/WorkspaceSidebar';
import QuestionBankWorkspace from '../../components/question-bank/QuestionBankWorkspace';
import { QuestionBankClient } from '../../services/question-bank.client';

export default function QuestionBankPage() {
  const user = useAuthStore((state: { user: unknown }) => state.user);
  const { query } = usePageSearch();
  const session = useMemo(() => {
    const owner = ObjectId.safeParse(user && typeof user === 'object' && '_id' in user ? user._id : undefined);
    if (!owner.success) return null;
    return { key: crypto.randomUUID(), client: new QuestionBankClient(owner.data, async request => {
      const response = await api.request<unknown>({ ...request, timeout: 15000 });
      return response.data;
    }), isCurrent: () => useAuthStore.getState().user === user && useAuthStore.getState().isAuthenticated };
  }, [user]);
  if (!session) return <p role="alert">Sign in to manage your private question bank.</p>;
  return <QuestionBankWorkspace key={session.key} client={session.client} isCurrent={session.isCurrent} search={query}
    renderControls={controls => <WorkspaceSidebarSection title="Question bank">{controls}</WorkspaceSidebarSection>} />;
}
