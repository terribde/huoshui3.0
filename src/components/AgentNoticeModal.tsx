import React from 'react';
import { motion } from 'motion/react';
import { BACKDROP_MOTION, useModalPanelMotion } from '../lib/motion';
import { ArrowUpRight, Megaphone, X } from 'lucide-react';
import { ModalFrame } from './ModalFrame';
import { SiteFuturePoll } from './SiteFuturePoll';

const noticeTitle = '我们的网站需要你的意见';

export function SiteNoticeBanner({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen}
      className="w-full flex items-center gap-2.5 rounded-2xl border border-indigo-100 bg-indigo-50/70 px-3.5 py-3 text-left text-indigo-900 hover:bg-indigo-100/70 transition-colors">
      <Megaphone aria-hidden="true" className="w-4 h-4 shrink-0 text-indigo-600" />
      <strong className="flex-1 min-w-0 text-xs leading-relaxed">{noticeTitle}</strong>
      <ArrowUpRight aria-hidden="true" className="w-4 h-4 shrink-0" />
    </button>
  );
}

export function AgentNoticeModal({ onClose }: { onClose: () => void }) {
  const panelMotion = useModalPanelMotion();
  return (
    <ModalFrame id="agent-notice-modal" label={noticeTitle} onClose={onClose}>
      <motion.div {...BACKDROP_MOTION}
        onClick={onClose} aria-hidden="true" className="absolute inset-0 bg-slate-900/55 backdrop-blur-xs" />
      <motion.div {...panelMotion}
        className="modal-panel relative z-10 w-full max-w-xl rounded-t-3xl bg-white shadow-2xl border border-indigo-100 flex flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 px-5 py-4 sm:px-7 sm:py-5 bg-gradient-to-br from-indigo-50 via-white to-violet-50 border-b border-indigo-100">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">{noticeTitle}</h2>
          <button type="button" onClick={onClose} data-modal-close aria-label="关闭公告"
            className="rounded-full text-slate-500 hover:bg-white hover:text-slate-700 transition-colors"><X className="w-5 h-5" /></button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 sm:px-7 space-y-5" data-notice-scroll>
          <div className="space-y-3 text-sm leading-7 text-slate-700">
            <p>做这个网站的时候，我们希望同学们能有一个地方，既可以查课程、看教师评价，也能找到校园生活中用得上的信息。</p>
            <p>一个新站要有人来、有人用，才有机会做下去。出于这个考虑，我们迁移了「交大活水」的全部历史数据，希望原来有用的内容能继续帮到大家，也给新站一个起点。在此基础上，我们陆续做了新的功能，也让网站访问起来快了很多。</p>
            <p>之前跟作者说我们想要下架新网站的全部数据，但是我仔细想了想，我觉得一方面这些数据是同学们一个一个积累出来的，放弃这些数据对大家来说都是损失。另一方面，为了在校学生的利益，我们确实很难为了保护这些数据而放弃新站的发展。</p>
            <p>现在有了 AI，搭建这样一个网站的成本已经很低，校外的商业机构也能做。我们希望先把一个真正为交大学生服务的平台做起来，今后做什么功能、网站怎么运营，都从同学们的需要出发。</p>
            <p>迁移数据的决定让「交大活水」的原作者感到不满。我们当初更多地考虑了新站怎么发展，对原作者的感受考虑得不够周全。现在，我们想把这件事拿出来，请大家一起讨论：这些历史数据该怎么处理？「交大活水」这个名字还要不要沿用？这个网站还应不应该继续开下去？</p>
          </div>

          <SiteFuturePoll />
        </div>
      </motion.div>
    </ModalFrame>
  );
}
