import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import { useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { useBattleStore } from '../store/battleStore';
import { keepFocus } from './keepFocus';

// 第一次遇到口說題時（戰鬥暫停），先說明為什麼需要麥克風，再由玩家按鈕觸發瀏覽器的權限視窗，
// 避免瀏覽器突然跳出權限要求。
type Status = 'idle' | 'asking' | 'granted' | 'denied' | 'unsupported';

export default function MicPermissionModal() {
  const setMicAsked = useSaveStore(s => s.setMicAsked);
  const closeModal = useUiStore(s => s.closeModal);
  // 依製作人指令：不預設切換拼寫，初始狀態一律為 idle，讓玩家可主動嘗試開啟麥克風；只有確定不能開啟時才切換
  const [status, setStatus] = useState<Status>('idle');
  const [errorReason, setErrorReason] = useState('');

  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);

  const close = () => {
    request.current++;
    setMicAsked();
    closeModal();
  };
  // 確定暫時無法使用麥克風時，將本場戰鬥切換為拼寫，不改全域設定
  const fallbackToSpelling = () => {
    useBattleStore.getState().switchToSpelling();
  };

  const isHttps = typeof window !== 'undefined' && window.isSecureContext;

  const ask = async () => {
    const current = ++request.current;
    setErrorReason('');
    if (!isHttps || !navigator?.mediaDevices?.getUserMedia) {
      setStatus('unsupported');
      return;
    }
    setStatus('asking');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // 只是為了取得權限，立刻關掉麥克風
      stream.getTracks().forEach(t => t.stop());
      if (current === request.current) setStatus('granted');
    } catch (err) {
      if (current !== request.current) return;
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name ?? '') : '';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorReason('找不到可用的麥克風裝置，請確認耳機或麥克風已接上。');
        setStatus('unsupported');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setErrorReason('麥克風正被其他程式占用（例如視訊會議或錄音軟體），關掉後再試一次。');
        setStatus('unsupported');
      } else {
        setErrorReason('請同時確認「瀏覽器網址列」與「系統設定 → 隱私權 → 麥克風 → Chrome」都已開啟權限。');
        setStatus('denied');
      }
    }
  };

  return (
    <Modal title="🎤 開啟麥克風" onClose={close}>
      <div className="tutorial-step">
        <div className="tutorial-icon" aria-hidden="true">🎤</div>
        {status === 'idle' || status === 'asking' ? (
          <>
            <h3>口說題需要用到麥克風</h3>
            <p>遊戲裡的「口說題」和口說大絕招，需要你對著麥克風唸出英文。按下面的按鈕後，瀏覽器會跳出視窗詢問，請選「允許」。</p>
            <p className="muted mic-note">聲音只用來辨識你唸的英文；Chrome 會把語音送到 Google 伺服器辨識，遊戲本身不會錄音或保存。</p>
          </>
        ) : status === 'granted' ? (
          <>
            <h3>✅ 麥克風已開啟</h3>
            <p>準備好了！遇到口說題時按下 🎤 就能開始說。</p>
          </>
        ) : status === 'denied' ? (
          <>
            <h3>麥克風暫未開啟</h3>
            <p>{errorReason || '請確認瀏覽器與系統設定的麥克風權限都已開啟，也可以先在本場改用拼寫。'}</p>
          </>
        ) : (
          <>
            <h3>麥克風無法啟用</h3>
            <p style={{ lineHeight: 1.6, fontSize: 13.5 }}>
              {errorReason || (!isHttps
                ? '目前是 http:// 非加密區域網路連線；就算 Chrome 權限已開，瀏覽器仍會擋下麥克風。請改用 https://、電腦 localhost，或先在本場改用拼寫。'
                : '設備或瀏覽器未能讀取到麥克風輸入。可以先在本場改用拼寫。')}
            </p>
          </>
        )}
      </div>
      <div className="tutorial-actions">
        {status === 'idle' || status === 'asking' ? (
          <>
            <button className="btn btn-ghost" onMouseDown={keepFocus} onClick={() => { fallbackToSpelling(); close(); }}>本場改用拼寫</button>
            <button className="btn btn-primary" onMouseDown={keepFocus} onClick={ask} disabled={status === 'asking'}>
              {status === 'asking' ? '請在瀏覽器視窗中選擇…' : '🎤 允許麥克風'}
            </button>
          </>
        ) : status === 'granted' ? (
          <>
            <span />
            <button className="btn btn-primary" onMouseDown={keepFocus} onClick={close}>繼續冒險</button>
          </>
        ) : (
          <>
            <button className="btn btn-ghost" onMouseDown={keepFocus} onClick={ask}>🔄 再試一次</button>
            <button className="btn btn-primary" onMouseDown={keepFocus} onClick={() => { fallbackToSpelling(); close(); }}>⌨️ 本場改用拼寫</button>
          </>
        )}
      </div>
    </Modal>
  );
}
