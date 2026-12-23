import { ModalFrame } from './ModalFrame';
import React, { useState } from 'react';
import { X, ArrowRight, Search, Sliders, GraduationCap, PenLine, Sparkles, FileText } from 'lucide-react';
import { motion } from 'motion/react';
import { BACKDROP_MOTION, useModalPanelMotion } from '../lib/motion';
import { NoticesPanel } from './NoticesPanel';

const tabs = [
  { id: 'about', label: '网站介绍' },
  { id: 'guides', label: '经验攻略' },
  { id: 'notices', label: '教务通知' },
] as const;

export type ExperienceTab = typeof tabs[number]['id'];

const siteFeatures = [
  {
    icon: Search,
    title: '教师库',
    text: '按姓名、课程或标签免费查找老师。教师主页汇集了同学们的文字评价、六维评分和本学期的上课时间、地点。',
  },
  {
    icon: Sliders,
    title: '智能选课',
    text: '同一门课有多位老师时，可以按校区和上课日期筛选。你更看重讲课质量，还是希望课后作业少些？老师的推荐顺序会随你的偏好变化。',
  },
  {
    icon: Sparkles,
    title: '交大 AI 助手',
    text: '可以直接问「哪些老师教高等数学？」「同学们怎么评价这位老师？」AI 能查询站内评分和已审核的评价，也能回答学习与选课问题。',
  },
  {
    icon: GraduationCap,
    title: '教务助手',
    text: '用积分解锁后，登录学校教务账号即可查询课表和成绩，也能进入教务系统正式选课。',
  },
  {
    icon: FileText,
    title: '教务通知',
    text: '汇集学校和各学院发布的通知，支持按标题搜索、按学院筛选，方便查阅选课安排、考试时间等通知原文。',
  },
  {
    icon: PenLine,
    title: '写评价与积分中心',
    text: '你可以匿名分享上课体验，聊聊课堂节奏、作业和考核方式。评价通过审核后可获 20 积分，每日签到也能攒积分，用于 AI 问答或解锁教务助手。',
  },
];

interface ExperienceGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultTab?: ExperienceTab;
}

export const ExperienceGuideModal: React.FC<ExperienceGuideModalProps> = ({
  onClose,
  defaultTab = 'guides',
}) => {
  const [activeTab, setActiveTab] = useState<ExperienceTab>(defaultTab);
  const title = activeTab === 'about' ? '关于交大活水' : '交大知识库 & 校园动态';
  const panelMotion = useModalPanelMotion();

  return (
    <ModalFrame id="experience-guide-modal" label={title} onClose={onClose}>
      {/* Backdrop */}
      <motion.div 
        {...BACKDROP_MOTION}
        onClick={onClose}
        className="absolute inset-0 bg-black/50 backdrop-blur-xs"
      />

      <motion.div 
        id="experience-guide-content"
        {...panelMotion}
        className="modal-panel relative z-10 bg-white w-full max-w-lg h-[88vh] h-[88dvh] sm:h-auto max-h-[88vh] max-h-[88dvh] sm:max-h-[85vh] rounded-t-3xl sm:rounded-3xl flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 p-5 border-b border-gray-100 flex items-center justify-between bg-gradient-to-r from-indigo-50 to-white">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-bold text-gray-900">{title}</h3>
              {activeTab === 'guides' && (
                <span className="px-2 py-0.5 rounded-full bg-gray-100 border border-gray-200 text-2xs font-semibold text-gray-500">
                  预览版 · 暂时不可用
                </span>
              )}
            </div>
            {activeTab !== 'about' && <p className="text-xs text-gray-500">经验攻略与教务资讯</p>}
          </div>
          <motion.button 
            id="close-experience-guide-btn"
            whileTap={{ scale: 0.88 }}
            onClick={onClose}
            data-modal-close aria-label="关闭窗口"
            className="p-2 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </motion.button>
        </div>

        <div className="shrink-0 flex border-b border-gray-100 px-3">
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-pressed={activeTab === id}
              className={`relative flex-1 py-3 text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === id ? 'text-indigo-600' : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              {label}
              {activeTab === id && (
                <motion.div
                  layoutId="guideTabLine"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute bottom-0 inset-x-4 h-0.5 bg-indigo-600 rounded-full"
                />
              )}
            </button>
          ))}
        </div>

        <div key={activeTab} className="p-5 pb-8 sm:pb-5 overflow-y-auto min-h-0 space-y-4 flex-1 overscroll-contain">
          {activeTab === 'about' && (
            <>
              <p className="text-sm leading-6 text-gray-700">
                交大活水是面向西南交通大学学生的教师评价与选课平台。这里汇集了同学们的上课体验和本学期的排课信息，帮你找到时间合适的课程和喜欢的授课风格。
              </p>
              <ul className="divide-y divide-gray-100">
                {siteFeatures.map(({ icon: Icon, title, text }) => (
                  <li key={title} className="flex gap-3 py-4 first:pt-0 last:pb-0">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h4 className="font-bold text-sm text-gray-900">{title}</h4>
                      <p className="mt-1 text-sm leading-relaxed text-gray-600">{text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {activeTab === 'guides' && (
            <div className="space-y-3">
              <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200 text-xs text-amber-800 flex items-center justify-between">
                <span>攻略库持续更新中，当前为精选前瞻预览。</span>
                <span className="font-bold text-amber-600">5积分 / 篇</span>
              </div>

              {/* Guide items */}
              <div className="p-4 bg-gray-50/80 hover:bg-gray-100/80 rounded-2xl border border-gray-100 space-y-2 transition-[background-color,transform] duration-150 sm:hover:-translate-y-0.5 active:scale-[0.985] cursor-pointer">
                <div className="flex items-center justify-between">
                  <span className="px-2 py-0.5 rounded-full text-3xs font-bold bg-blue-100 text-blue-700">
                    保研综测
                  </span>
                  <span className="text-xs text-gray-400">阅读 1.2k</span>
                </div>
                <h4 className="font-bold text-sm text-gray-900">
                  【交大保研攻略】计算机与人工智能学院综测加分与夏令营全复盘
                </h4>
                <p className="text-xs text-gray-600 leading-relaxed">
                  涵盖历届推免绩点门槛、高水平竞赛认定清单（ACM/蓝桥杯/大学生数学建模）、导师套磁时间线以及往年推免复试真题集锦。
                </p>
                <div className="flex items-center justify-between pt-1 text-xs">
                  <span className="text-gray-400">作者：21级推免直博学长</span>
                  <span className="text-indigo-600 font-medium flex items-center gap-1">
                    查看全文 <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>

              <div className="p-4 bg-gray-50/80 hover:bg-gray-100/80 rounded-2xl border border-gray-100 space-y-2 transition-[background-color,transform] duration-150 sm:hover:-translate-y-0.5 active:scale-[0.985] cursor-pointer">
                <div className="flex items-center justify-between">
                  <span className="px-2 py-0.5 rounded-full text-3xs font-bold bg-emerald-100 text-emerald-700">
                    转专业指南
                  </span>
                  <span className="text-xs text-gray-400">阅读 890</span>
                </div>
                <h4 className="font-bold text-sm text-gray-900">
                  大一新生跨大类转专业（土木/机械转计算机/电气）经验谈
                </h4>
                <p className="text-xs text-gray-600 leading-relaxed">
                  大一第一学期高数、线代平均分关键性分析；转专业笔试高频考点；面试综合素质与个人陈述准备避坑指南。
                </p>
                <div className="flex items-center justify-between pt-1 text-xs">
                  <span className="text-gray-400">作者：交大转专业成功社团</span>
                  <span className="text-indigo-600 font-medium flex items-center gap-1">
                    查看全文 <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'notices' && <NoticesPanel />}
        </div>
      </motion.div>
    </ModalFrame>
  );
};
