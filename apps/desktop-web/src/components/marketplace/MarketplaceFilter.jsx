import React from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import './MarketplaceFilter.css';
import { WorkspaceSidebarSection } from '../layout/WorkspaceSidebar';

export const SORT_OPTIONS = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'latest', label: 'Latest' },
  { value: 'popularity', label: 'Popularity' },
  { value: 'price_asc', label: 'Price: Low to High' },
  { value: 'price_desc', label: 'Price: High to Low' },
];

export default function MarketplaceFilter({
  searchTerm = '', onSearchChange, sortBy = 'latest', onSortChange,
  priceType = '', onPriceTypeChange, difficulty = '', onDifficultyChange,
  subject = '', onSubjectChange,
}) {
  return <WorkspaceSidebarSection title="Refine resources" order={30}><div className="marketplace-filter-bar">
    <label className="marketplace-filter-choice marketplace-search-choice">Search
      <span className="marketplace-search-wrap"><Search size={16} aria-hidden="true" />
        <input type="search" value={searchTerm} onChange={e => onSearchChange?.(e.target.value)}
          placeholder="Search resources..." aria-label="Search resources" />
        {searchTerm && <button type="button" onClick={() => onSearchChange?.('')} aria-label="Clear search"><X size={16} /></button>}
      </span>
    </label>
    <label className="marketplace-filter-choice">Price<select value={priceType} onChange={e => onPriceTypeChange?.(e.target.value)}>
      <option value="">Any price</option><option value="free">Free</option><option value="paid">Paid</option>
    </select></label>
    <label className="marketplace-filter-choice">Difficulty<select value={difficulty} onChange={e => onDifficultyChange?.(e.target.value)}>
      <option value="">Any difficulty</option>{['Beginner','Intermediate','Advanced','All Levels'].map(value => <option key={value}>{value}</option>)}
    </select></label>
    <label className="marketplace-filter-choice">Subject<input type="text" value={subject} onChange={e => onSubjectChange?.(e.target.value)} maxLength={100} /></label>
    <label className="marketplace-filter-choice">Sort<select value={sortBy} onChange={e => onSortChange?.(e.target.value)} aria-label="Sort listings">
      {SORT_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
    </select></label>
  </div></WorkspaceSidebarSection>;
}
