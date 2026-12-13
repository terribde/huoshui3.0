import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { normalizeMathDelimiters } from '../utils/normalizeMathDelimiters.mjs';
import { ArrowUpRight, Bot, ChevronLeft, Send, Square, Plus, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { AiAuthError, aiService, newAiId, type AiConfig, type AiStatus } from '../services/aiService';

const ASSISTANT_SUBTITLE = '教师查询 · 学习与选课问答';
const STARTER_QUESTIONS = [
  '教师库里有哪些老师教高等数学？',
  '帮我查一下李维宏老师的评分和评价。',
  '选课时怎么参考同学们的评价？',
  '数据结构应该如何复习？',
];

type Message = { id: string; role: 'user' | 'assistant'; content: string; note?: string; prompt?: string };
interface Props {
  isActive: boolean;
  isMobile?: boolean;
  onBack: () => void;
  authReady: boolean;
  loginRevision: number;
  userId: string | null;
  userPoints: number;
  prompt: { text: string } | null;
  onPromptChange: (prompt: { text: string } | null) => void;
  onLogin: () => void;
  onBalance: (balance: number) => void;
  animState?: 'entering' | 'exiting' | null;
  onAnimEnd?: () => void;
}
export function AiAssistantPage({ isActive, isMobile = false, onBack, authReady, loginRevision, userId, userPoints, prompt, onPromptChange, onLogin, onBalance, animState = null, onAnimEnd }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState(prompt?.text ?? '');
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loginRequired, setLoginRequired] = useState(false);
  const [uncertain, setUncertain] = useState<string | null>(null);
  const [conversation, setConversation] = useState(newAiId);
  const [viewport, setViewport] = useState<React.CSSProperties>();
  const active = useRef<{ id: string; ac: AbortController; cancelled: boolean } | null>(null);
  const alive = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messageList = useRef<HTMLDivElement>(null);
  const followOutput = useRef(true);
  const balanceHandler = useRef(onBalance); balanceHandler.current = onBalance;
  const update = (id: string, patch: Partial<Message>) => { if (alive.current) setMessages(old => old.map(m => m.id === id ? { ...m, ...patch } : m)); };
  async function refresh() {
    if (!userId) return;
    try {
      const value = await aiService.config();
      if (alive.current) {
        setConfig(value);
        balanceHandler.current(value.balance);
        setLoginRequired(false);
        setError('');
      }
    }
    catch (e) {
      if (alive.current) {
        setConfig(null);
        setLoginRequired(e instanceof AiAuthError);
        const msg = (e as Error).message || '';
        if (msg.includes('Unexpected token') || msg.includes('<!doctype') || msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('is not valid JSON')) {
          setError('检测到后端 AI 服务不可用或未连接');
        } else {
          setError(msg || '检测到后端 AI 服务不可用或未连接');
        }
      }
    }
  }
  function stop() {
    const request = active.current; if (!request || request.cancelled) return;
    request.cancelled = true;
    void aiService.cancel(request.id).catch(() => {}); request.ac.abort();
  }
  useEffect(() => { alive.current = true; return () => { alive.current = false; stop(); }; }, []);
  useEffect(() => { if (isActive && authReady) void refresh(); }, [isActive, authReady, userId, loginRevision]);
  useEffect(() => {
    if (isActive) heading.current?.focus({ preventScroll: true });
    else stop();
  }, [isActive]);
  useEffect(() => {
    if (!prompt) return;
    setInput(prompt.text);
    if (userId) onPromptChange(null);
  }, [prompt, userId, onPromptChange]);
  useLayoutEffect(() => {
    if (!isMobile || !isActive) return;
    const visible = window.visualViewport;
    const update = () => setViewport({
      top: visible?.offsetTop ?? 0,
      left: visible?.offsetLeft ?? 0,
      width: visible?.width ?? window.innerWidth,
      height: visible?.height ?? window.innerHeight,
    });
    update();
    window.addEventListener('resize', update);
    visible?.addEventListener('resize', update);
    visible?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      visible?.removeEventListener('resize', update);
      visible?.removeEventListener('scroll', update);
    };
  }, [isActive, isMobile]);
  useEffect(() => {
    const list = messageList.current;
    if (isActive && list && followOutput.current) list.scrollTop = list.scrollHeight;
  }, [messages, busy, isActive]);
  useEffect(() => {
    const list = messageList.current;
    if (!isActive || !list || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (followOutput.current) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [isActive]);
  function showState(id: string, state: AiStatus) {
    if (!alive.current) return;
    if (typeof state.balance === 'number') balanceHandler.current(state.balance);
    if (state.status === 'settled') {
      update(id, { ...(state.reply ? { content: state.reply } : {}), note: `已完成 · 消耗 ${state.cost} 积分` }); setUncertain(null);
    } else if (state.status === 'refunded') { update(id, { note: '未完成 · 积分已退回' }); setUncertain(null); }
    else if (state.status === 'not_found') { update(id, { note: '未完成 · 未扣积分' }); setUncertain(null); }
    else { update(id, { note: '积分处理中，请稍后确认状态' }); setUncertain(id); }
  }
  async function reconcile(id: string) {
    if (!alive.current) return;
    try { showState(id, await aiService.status(id)); }
    catch (e) {
      if (alive.current) {
        if (e instanceof AiAuthError) { setLoginRequired(true); setError(e.message); }
        setUncertain(id);
        update(id, { note: '暂时无法确认积分，请恢复连接后查询' });
      }
    }
  }
  useEffect(() => {
    if (!uncertain || !isActive || loginRequired) return;
    const timer = setInterval(() => { void reconcile(uncertain); }, 5000);
    return () => clearInterval(timer);
  }, [uncertain, isActive, loginRequired]);
  const cost = config?.available ? config.cost : null;
  const canSend = Boolean(authReady && userId && !loginRequired && cost && userPoints >= cost && input.trim() && !busy && !uncertain);

  async function send() {
    if (!userId) { onLogin(); return; }
    if (active.current || !canSend || !cost) return;
    const prompt = input.trim(), id = newAiId(), request = { id, ac: new AbortController(), cancelled: false };
    followOutput.current = true;
    active.current = request; setBusy(true); setError(''); setInput('');
    setMessages(old => [...old, { id: `${id}-user`, role: 'user', content: prompt }, { id, role: 'assistant', content: '', prompt }]);
    let text = '', terminal = false, rejectedByAuth = false;
    try {
      await aiService.chat({ prompt, requestId: id, conversationId: conversation, expectedCost: cost }, request.ac.signal, event => {
        if (!alive.current) return;
        if (event.type === 'delta') { text += event.text || ''; update(id, { content: text }); }
        if (event.type === 'status' && typeof event.balance === 'number') balanceHandler.current(event.balance);
        if (event.type === 'done' || event.type === 'error') {
          terminal = true; showState(id, event);
          if (event.type === 'error') setError(event.message || '本次回答未完成');
        }
      });
    } catch (e) {
      rejectedByAuth = e instanceof AiAuthError;
      if (alive.current) {
        const msg = (e as Error).message || '';
        if (rejectedByAuth) {
          setLoginRequired(true);
          setError(msg);
          setInput(value => value || prompt);
          setMessages(old => old.filter(message => message.id !== id && message.id !== `${id}-user`));
        } else {
          setError(request.cancelled ? '回答已停止' : msg || '检测到后端 AI 服务不可用或未连接');
          await reconcile(id);
        }
      }
    } finally {
      if (!terminal && !rejectedByAuth && request.cancelled && alive.current) await reconcile(id);
      active.current = null;
      if (alive.current) {
        setBusy(false);
        if (!rejectedByAuth) aiService.config().then(c => { if (alive.current) { setConfig(c); balanceHandler.current(c.balance); } }).catch(() => {});
      }
    }
  }
  function startNewConversation() {
    setMessages([]);
    setInput('');
    onPromptChange(null);
    setConversation(newAiId());
    if (!loginRequired) setError('');
    followOutput.current = true;
  }

  const isVisible = isActive || animState === 'exiting';
  const layout = isMobile
    ? 'fixed inset-0 z-40 h-dvh bg-white pt-[env(safe-area-inset-top)] px-[max(env(safe-area-inset-left),env(safe-area-inset-right))]'
    : 'h-dvh px-4 py-4';
  const transitionClasses =
    animState === 'entering'
      ? `${isMobile ? '' : 'fixed inset-0 z-50 bg-white sm:bg-slate-100/90 '}ai-page-entering`
      : animState === 'exiting'
      ? `${isMobile ? '' : 'fixed inset-0 z-50 bg-white sm:bg-slate-100/90 '}ai-page-exiting`
      : '';

  return (
    <main id="ai-assistant-page" aria-labelledby="ai-page-title" inert={!isActive} style={isMobile ? viewport : undefined}
      onAnimationEnd={animState ? onAnimEnd : undefined}
      className={isVisible ? `flex w-full min-w-0 flex-col overflow-hidden overscroll-none ${layout} ${transitionClasses}` : 'hidden'}>
      <div className={`mx-auto flex w-full max-w-4xl min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white ${isMobile ? '' : 'rounded-3xl border border-slate-200 shadow-sm'}`}>
        <header className="shrink-0 px-3 py-3 sm:px-6 sm:py-4 border-b border-slate-200/70 flex items-center gap-2 sm:gap-3">
          <button type="button" onClick={onBack} className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl px-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
            <ChevronLeft className="size-5" aria-hidden="true" />返回
          </button>
          <Bot className="hidden sm:block size-10 shrink-0 p-2.5 rounded-xl bg-indigo-50 text-indigo-700" aria-hidden="true" />
          <div className="flex-1 min-w-0">
            <h1 id="ai-page-title" tabIndex={-1} ref={heading} className="font-bold text-slate-900 focus:outline-hidden">交大 AI 助手</h1>
            <p className="text-xs text-slate-500">{ASSISTANT_SUBTITLE}</p>
          </div>
          <button type="button" disabled={busy || !!uncertain || (!messages.length && !input)} onClick={startNewConversation}
            className="flex shrink-0 min-h-11 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-40">
            <Plus className="size-4" aria-hidden="true" />新对话
          </button>
        </header>
        <div ref={messageList} onScroll={e => {
          const list = e.currentTarget;
          followOutput.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
        }} className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-y-contain px-4 py-4 sm:p-6 space-y-4">
          {!messages.length && (
            <div className="mx-auto flex min-h-full max-w-lg flex-col justify-center gap-5 py-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">想查哪位老师？</h2>
                <p className="mt-1.5 text-sm leading-6 text-slate-600">可以查站内教师评分和已审核评价，也可以问学习或选课问题。</p>
              </div>
              <div className="grid gap-2">
                {STARTER_QUESTIONS.map(question => (
                  <button key={question} type="button" disabled={!authReady} onClick={() => {
                    setInput(question);
                    if (!userId) onPromptChange({ text: question });
                    inputRef.current?.focus();
                  }} className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-left text-sm text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-700 disabled:opacity-60">
                    {question}<ArrowUpRight className="size-4 shrink-0 text-indigo-500" aria-hidden="true" />
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500">刷新页面后将开始新对话。</p>
            </div>
          )}

          <AnimatePresence initial={false}>
            {messages.map(m => (
              <motion.div
                key={m.id}
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 28 }}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`min-w-0 rounded-2xl p-3 sm:p-3.5 text-sm shadow-2xs transition-shadow ${
                  m.role === 'user'
                    ? 'max-w-[92%] break-words bg-indigo-600 text-white whitespace-pre-wrap rounded-br-xs'
                    : 'w-full max-w-full sm:max-w-[92%] bg-gray-50 border border-gray-100 text-gray-800 rounded-bl-xs'
                }`}>
                  {m.role === 'user' ? (
                    m.content
                  ) : (
                    <div className="ai-markdown break-words leading-7">
                      {m.content ? (
                        <>
                          <ReactMarkdown
                            skipHtml
                            remarkPlugins={[remarkGfm, remarkMath]}
                            rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false, trust: false }]]}
                            components={{
                              img: () => null,
                              a: ({ children, href }) => (
                                <a href={href} target="_blank" rel="noopener noreferrer" className="text-indigo-600 underline font-medium hover:text-indigo-800 transition-colors">
                                  {children}
                                </a>
                              ),
                              pre: ({ children }) => (
                                <pre className="overflow-x-auto max-w-full bg-gray-100/90 rounded-lg p-2.5 my-2 text-xs font-mono">
                                  {children}
                                </pre>
                              ),
                              table: ({ children }) => (
                                <div className="ai-table-scroll" tabIndex={0} role="region" aria-label="表格，可横向滚动">
                                  <table>{children}</table>
                                </div>
                              ),
                              ul: ({children}) => <ul className="list-disc pl-5 my-1 space-y-0.5">{children}</ul>,
                              ol: ({children}) => <ol className="list-decimal pl-5 my-1 space-y-0.5">{children}</ol>,
                              p: ({children}) => <p className="mb-2 last:mb-0">{children}</p>
                            }}
                          >
                            {normalizeMathDelimiters(m.content)}
                          </ReactMarkdown>
                          {busy && active.current?.id === m.id && (
                            <span className="inline-block w-1.5 h-4 ml-1 bg-indigo-500 rounded-xs animate-pulse align-middle" />
                          )}
                        </>
                      ) : busy && active.current?.id === m.id ? (
                        <div className="flex items-center gap-2 py-1 text-indigo-600">
                          <span className="text-xs font-medium tracking-wide">正在思考</span>
                          <div className="flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce [animation-delay:-0.3s]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce [animation-delay:-0.15s]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce" />
                          </div>
                        </div>
                      ) : (
                        <span className="text-gray-400">未生成完整回答</span>
                      )}
                    </div>
                  )}
                  {m.note && (
                    <motion.div
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                      className="mt-2 pt-2 border-t border-gray-200/80 text-xs text-gray-500"
                    >
                      {m.note}
                    </motion.div>
                  )}
                  {m.prompt && m.note?.startsWith('未完成') && (
                    <button
                      disabled={busy || !!uncertain}
                      onClick={() => setInput(m.prompt!)}
                      className="mt-2 text-xs text-indigo-600 hover:text-indigo-800 disabled:opacity-40 font-medium transition-colors cursor-pointer"
                    >
                      重新编辑并发送
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
        <footer className="shrink-0 p-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-6 border-t border-slate-200/70 bg-white space-y-2">
          <AnimatePresence>
            {error && (
              <motion.p
                role="alert"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2 }}
                className="text-xs text-red-600 font-medium"
              >
                {error}
              </motion.p>
            )}
          </AnimatePresence>
          {uncertain && !loginRequired && (
            <button onClick={() => reconcile(uncertain)} className="text-xs text-indigo-600 flex items-center gap-1 hover:text-indigo-800 transition-colors cursor-pointer">
              <RefreshCw size={13} />
              确认本次积分状态
            </button>
          )}
          {!authReady ? (
            <p role="status" className="min-h-11 flex items-center text-sm text-slate-500">正在恢复登录状态…</p>
          ) : !userId || loginRequired ? (
            <>
              {input && <p className="line-clamp-2 break-words text-sm text-slate-600">待发送的问题：{input}</p>}
              <button type="button" onClick={onLogin} className="w-full bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl py-3 text-sm font-medium transition-colors cursor-pointer shadow-sm">
                {loginRequired ? '重新登录' : '登录后使用 AI 助手'}
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 text-xs text-gray-500">
                <span>
                  {config?.available
                    ? `每次成功回答 ${config.cost} 积分 · 余额 ${userPoints}`
                    : config
                    ? 'AI 问答暂未开放'
                    : error
                    ? error
                    : '正在获取积分规则'}
                  {config?.cost && userPoints < config.cost ? ' · 积分不足' : ''}
                </span>
                <button onClick={refresh} disabled={busy} className="text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer disabled:opacity-40">
                  刷新
                </button>
              </div>
              <div className="flex gap-2 items-end">
                <textarea
                  id="ai-assistant-input"
                  ref={inputRef}
                  aria-label="问题"
                  rows={2}
                  maxLength={1000}
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  placeholder="输入教师姓名、课程名或选课问题"
                  className={`flex-1 min-w-0 resize-none rounded-xl border border-gray-200 bg-gray-50 p-3 ${isMobile ? 'text-base' : 'text-sm'} focus:outline-hidden focus:border-indigo-500 focus:bg-white transition-[border-color,background-color] shadow-2xs`}
                />
                <AnimatePresence mode="wait">
                  {busy ? (
                    <motion.button
                      key="stop"
                      initial={{ scale: 0.8, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.8, opacity: 0 }}
                      transition={{ duration: 0.15 }}
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={stop}
                      aria-label="停止生成"
                      className="rounded-xl bg-gray-800 hover:bg-gray-900 text-white p-3 shadow-sm transition-colors cursor-pointer"
                    >
                      <Square size={20} />
                    </motion.button>
                  ) : (
                    <motion.button
                      key="send"
                      initial={{ scale: 0.8, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.8, opacity: 0 }}
                      transition={{ duration: 0.15 }}
                      whileHover={canSend ? { scale: 1.05 } : {}}
                      whileTap={canSend ? { scale: 0.95 } : {}}
                      id="ai-assistant-send-btn"
                      onClick={() => send()}
                      disabled={!canSend}
                      aria-label="发送"
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white p-3 disabled:opacity-40 shadow-sm transition-colors cursor-pointer"
                    >
                      <Send size={20} />
                    </motion.button>
                  )}
                </AnimatePresence>
              </div>
              <p className="text-[10px] text-gray-400">发送时预扣，失败或完成前停止将退回。AI 回答可能有误。</p>
            </>
          )}
        </footer>
      </div>
    </main>
  );
}
