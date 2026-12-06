import React from 'react';
import { Search, Sliders, User, BookOpen } from 'lucide-react';
import { motion } from 'motion/react';

export type NavTab = 'home' | 'search' | 'recommend' | 'profile';

interface BottomNavProps {
  currentTab: NavTab;
  onTabChange: (tab: NavTab) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentTab,
  onTabChange,
}) => {
  const tabs: { id: NavTab; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'home', label: '首页', icon: BookOpen },
    { id: 'search', label: '教师库', icon: Search },
    { id: 'recommend', label: '智能选课', icon: Sliders },
    { id: 'profile', label: '我的', icon: User },
  ];

  return (
    <nav
      aria-label="主导航"
      id="quark-bottom-nav"
      className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-gray-200/70 shadow-[0_-4px_20px_rgba(0,0,0,0.04)]"
    >
      <div className="max-w-md mx-auto px-2 h-16 grid grid-cols-4 place-items-center">
        {tabs.map((tab) => {
          const isActive = currentTab === tab.id;
          const IconComponent = tab.icon;

          return (
            <motion.button
              key={tab.id}
              id={`bottom-tab-${tab.id}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onTabChange(tab.id)}
              whileTap={{ scale: 0.86 }}
              whileHover={{ scale: 1.05 }}
              transition={{ type: 'spring', stiffness: 400, damping: 20 }}
              className={`flex flex-col items-center justify-center gap-1 transition-colors relative min-h-11 w-full py-1 rounded-xl ${
                isActive ? 'text-gray-950 font-bold' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              <div className="relative">
                <IconComponent className={`w-5 h-5 transition-transform duration-200 ${isActive ? 'stroke-[2.2] scale-110 text-indigo-600' : 'stroke-[1.8]'}`} />
              </div>

              <span className={`text-3xs transition-colors ${isActive ? 'text-gray-900 font-semibold' : 'text-gray-400'}`}>
                {tab.label}
              </span>

              {isActive && (
                <motion.div
                  layoutId="activeTabPill"
                  className="absolute -bottom-0.5 w-4 h-0.5 bg-indigo-600 rounded-full"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                />
              )}
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
};
