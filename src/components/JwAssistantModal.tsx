import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GraduationCap, X } from 'lucide-react';
import { enterJwAssistant, JwLoginRequired, requestJwEntry, type JwDestination } from '../lib/jwAssistant';
import { ModalFrame } from './ModalFrame';

export function JwAssistantModal({ userId, target, onClose, onLoginRequired, onOpenPoints, onBalance }: {
  userId: string;
  target: JwDestination;
  onClose: () => void;
  onLoginRequired: () => void;
  onOpenPoints: () => void;
  onBalance: (userId: string, points: number) => void;
}) {
  const active = useRef<AbortController | null>(null);
  const [offer, setOffer] = useState<{ points: number; price: number } | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  const request = useCallback(async (unlock: boolean) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    let navigating = false;
    try {
      const result = await requestJwEntry(userId, target, unlock, controller.signal);
      if (controller.signal.aborted) return;
      if (result.status === 'ready') {
        onBalance(userId, result.points);
        enterJwAssistant(result);
        navigating = true;
        onClose();
      } else {
        setOffer(result);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof JwLoginRequired) onLoginRequired();
      else setError('教务助手暂不可用。若刚提交解锁，可重试确认状态，积分只会扣一次。');
    } finally {
      if (active.current === controller) {
        active.current = null;
        if (!navigating) setBusy(false);
      }
    }
  }, [userId, target, onBalance, onClose, onLoginRequired]);

  useEffect(() => {
    void request(false);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [request]);

  const shortage = offer ? Math.max(offer.price - offer.points, 0) : 0;
  const close = () => { if (!busy || !offer) onClose(); };
  return (
    <ModalFrame id="jw-assistant-modal" label="教务助手" onClose={close}
      className="fixed grid place-items-center overflow-y-auto bg-gray-900/45 p-4">
      <section className="relative w-full max-w-sm rounded-3xl bg-white p-6 shadow-xl">
        <button type="button" data-modal-close aria-label="关闭教务助手" onClick={close}
          disabled={busy && Boolean(offer)}
          className="absolute right-4 top-4 rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-40">
          <X className="size-5" />
        </button>
        <GraduationCap className="mb-3 size-7 text-indigo-600" aria-hidden="true" />
        <h2 className="text-lg font-bold text-gray-900">教务助手</h2>
        {offer && (
          <div className="mt-3 space-y-2 text-sm text-gray-600">
            <p><strong className="text-gray-900">{offer.price} 积分永久解锁</strong></p>
            <p>查询课表、成绩及进入教务选课。进入后仍需登录学校教务账号。</p>
            <div className="rounded-xl bg-gray-50 px-3 py-2">
              <p>当前积分 {offer.points}</p>
              <p>{shortage ? `还差 ${shortage} 积分` : `解锁后剩余 ${offer.points - offer.price} 积分`}</p>
            </div>
          </div>
        )}
        {busy && <p role="status" className="mt-4 text-sm text-gray-600">正在处理…</p>}
        {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
        {(!busy && (offer || error)) && (
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={close}
              className="rounded-xl border border-gray-200 px-4 py-2 text-sm text-gray-700">取消</button>
            <button type="button" onClick={error ? () => void request(false) : shortage ? onOpenPoints : () => void request(true)}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
              {error ? '重试' : shortage ? '去积分中心' : `确认解锁 · ${offer?.price} 积分`}
            </button>
          </div>
        )}
      </section>
    </ModalFrame>
  );
}
