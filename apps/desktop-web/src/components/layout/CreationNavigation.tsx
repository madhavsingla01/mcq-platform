import { FileText, Plus, Store, Trophy, Upload } from 'lucide-react';
import IconNavigation from '../ui/IconNavigation';
import { usePageSearch } from '../search/PageSearchContext';
const methods = [
  { id: 'quiz', to: '/create/quiz', label: 'Quiz builder', icon: <Plus />, terms: 'self paced manual' },
  { id: 'challenge', to: '/create/challenge', label: 'Challenge builder', icon: <Trophy />, terms: 'competitive host' },
  { id: 'sheet', to: '/create/upload', label: 'Import sheet', icon: <Upload />, terms: 'csv excel xlsx spreadsheet' },
  { id: 'pdf', to: '/create/import-pdf', label: 'Import PDFs', icon: <FileText />, terms: 'document text' },
  { id: 'marketplace', to: '/marketplace/manage/new', label: 'List in Marketplace', icon: <Store />, terms: 'sell product resource bundle' },
];
export default function CreationNavigation() {
  const { query } = usePageSearch();
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const items = methods.filter(method => words.every(word => `${method.label} ${method.terms}`.toLowerCase().includes(word)));
  return items.length ? <IconNavigation label="Creation methods" items={items} /> : <p role="status">No creation methods match your search.</p>;
}
