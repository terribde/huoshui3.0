import { ChevronLeft } from 'lucide-react';
import type { Teacher, College } from '../../types';
import { MobileTeacherSearch } from './MobileTeacherSearch';

interface Props {
  onBack: () => void;
  teachers: Teacher[];
  colleges?: College[];
  initialSearch?: string;
  onSelectTeacher: (teacher: Teacher) => void;
  onOpenReview?: (teacher?: Teacher) => void;
}

export function MobileSearchHub({ onBack, ...searchProps }: Props) {
  return (
    <div id="mobile-search-hub" className="w-full h-[calc(100dvh-4rem)] flex flex-col bg-white">
      <header className="shrink-0 px-3 pt-3 pb-2 flex items-center gap-2">
        <button type="button" onClick={onBack} aria-label="返回" className="size-11 grid place-items-center rounded-full text-gray-500 hover:bg-gray-100">
          <ChevronLeft className="size-5" />
        </button>
        <h1 className="text-sm font-semibold text-gray-900">教师搜索</h1>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <MobileTeacherSearch {...searchProps} autoFocus />
      </div>
    </div>
  );
}
