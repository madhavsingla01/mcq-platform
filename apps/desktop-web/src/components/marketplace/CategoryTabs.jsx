import { Layers, FileQuestion, FileText, Sheet, Package } from 'lucide-react';
import IconNavigation from '../ui/IconNavigation';
import { WorkspaceSidebarSection } from '../layout/WorkspaceSidebar';
export const MARKETPLACE_CATEGORIES = [
  { label: 'All', value: '', icon: Layers }, { label: 'Quizzes', value: 'mcq', icon: FileQuestion },
  { label: 'PDFs', value: 'pdf', icon: FileText }, { label: 'Spreadsheets', value: 'spreadsheet', icon: Sheet },
  { label: 'Bundles', value: 'bundle', icon: Package },
];
export default function CategoryTabs({ selectedCategory = '', onSelectCategory }) {
  return <WorkspaceSidebarSection title="Formats" order={20}><IconNavigation label="Resource formats" selectedId={selectedCategory} onSelect={onSelectCategory}
    items={MARKETPLACE_CATEGORIES.map(({ label, value, icon: Icon }) => ({ id: value, label, icon: <Icon /> }))} /></WorkspaceSidebarSection>;
}
