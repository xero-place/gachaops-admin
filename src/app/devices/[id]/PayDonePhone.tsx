'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

// 決済が終わったときにお客さんのスマホに出る画面を、そのまま iPhone の枠に入れて見せる。
// 中身はサーバーの /pay/return を読み込む（文言や見た目を本番と同じに保つため）。管理画面のページを読み直すと取り直す。
// クッキーは送らないので、台ごとの画像やボタンが付かない素の画面が返ってくる。
// 画像とボタンはここで .px として足す。作りと CSS は pay_page.py の _pay_done_html / _PX_CSS と同じ。
// 出す条件も _safe_https と同じ（https:// で始まるものだけ）。見本の中のリンクは押しても動かない。

type Btn = { label: string; url: string };

const PX_CSS = `
  .px { margin-top:16px; }
  .px-img { border-radius:16px; overflow:hidden; background:#fff; border:1px solid var(--line); }
  .px-img a, .px-img img { display:block; width:100%; height:auto; }
  .px-btn { display:flex; align-items:center; justify-content:space-between; gap:12px;
            min-height:52px; padding:12px 16px; margin-top:10px; background:#fff;
            border:1.5px solid var(--line); border-radius:12px; color:var(--fg); text-decoration:none;
            font-size:15px; font-weight:700; }
  .px-btn span:first-child { min-width:0; overflow-wrap:anywhere; }
  .px-btn:active { background:#f3f4f6; }
`;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

const okUrl = (v: string | null) => {
  const x = (v ?? '').trim();
  return x.startsWith('https://') && !/[\s"<>]/.test(x);
};

function extraHtml(imageUrl: string | null, buttons: Btn[]): string {
  const parts: string[] = [];
  if (okUrl(imageUrl)) parts.push(`<div class="px-img"><img src="${esc((imageUrl ?? '').trim())}" alt=""></div>`);
  for (const b of buttons.slice(0, 3)) {
    if (!okUrl(b.url) || !b.label.trim()) continue;
    parts.push(
      `<a class="px-btn"><span>${esc(b.label.trim().slice(0, 30))}</span><span class="chev"></span></a>`,
    );
  }
  return parts.length ? `<style>${PX_CSS}</style>${parts.join('')}` : '';
}

let pageCache: Promise<string> | null = null;
function loadPage(): Promise<string> {
  if (!pageCache) {
    pageCache = fetch(`${api.baseUrl}/pay/return`, { credentials: 'omit', cache: 'no-store' })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.text();
      })
      .then((html) => {
        if (!html.includes('class="card"') || !html.includes('class="done"')) throw new Error('shape');
        return html;
      })
      .catch((e) => {
        pageCache = null;
        throw e;
      });
  }
  return pageCache;
}

const SIGNAL = (
  <svg width="18" height="12" viewBox="0 0 18 12" fill="#000" aria-hidden>
    <rect x="0" y="8" width="3" height="4" rx="1" />
    <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
    <rect x="10" y="3" width="3" height="9" rx="1" />
    <rect x="15" y="0" width="3" height="12" rx="1" />
  </svg>
);
const WIFI = (
  <svg width="16" height="12" viewBox="0 0 16 12" fill="#000" aria-hidden>
    <path d="M8 2.2c2.4 0 4.6.9 6.2 2.5l1.2-1.2C13.4 1.4 10.8.4 8 .4S2.6 1.4.6 3.5l1.2 1.2C3.4 3.1 5.6 2.2 8 2.2zm0 3.6c1.4 0 2.7.5 3.7 1.4l1.2-1.2C11.6 4.8 9.9 4 8 4s-3.6.8-4.9 2l1.2 1.2c1-.9 2.3-1.4 3.7-1.4zm0 3.6c-.6 0-1.1.2-1.5.6L8 11.6l1.5-1.6c-.4-.4-.9-.6-1.5-.6z" />
  </svg>
);
const TOOL_BASE = 'h-[26px] w-[26px] fill-none [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.8]';
const TOOL = `${TOOL_BASE} stroke-[#007aff]`;
const TOOL_OFF = `${TOOL_BASE} stroke-[#c7c7cc]`;

export function PayDonePhone({
  show,
  imageUrl,
  buttons,
  failedText,
  reloadText,
}: {
  show: boolean;
  imageUrl: string | null;
  buttons: Btn[];
  failedText: string;
  reloadText: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [page, setPage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  const load = () => {
    setFailed(false);
    loadPage().then(setPage, () => setFailed(true));
  };
  useEffect(() => {
    load();
  }, []);

  const extra = show ? extraHtml(imageUrl, buttons) : '';

  useEffect(() => {
    const doc = frame.current?.contentDocument;
    const card = doc?.querySelector('.card');
    if (!ready || !doc || !card) return;
    card.querySelector(':scope > .px')?.remove();
    const win = frame.current?.contentWindow;
    if (!extra) {
      win?.scrollTo(0, 0);
      return;
    }
    const px = doc.createElement('div');
    px.className = 'px';
    px.innerHTML = extra;
    card.appendChild(px);
    const toEnd = () => win?.scrollTo(0, doc.documentElement.scrollHeight);
    toEnd();
    px.querySelectorAll('img').forEach((img) => img.addEventListener('load', toEnd));
  }, [ready, extra]);

  return (
    <div className="mx-auto h-[557px] w-[266px]">
      <div className="relative h-[870px] w-[416px] origin-top-left scale-[0.64] rounded-[66px] bg-[linear-gradient(145deg,#3a3a3c,#1c1c1e_30%,#2c2c2e_70%,#48484a)] p-[13px] shadow-[inset_0_0_0_1.5px_#5a5a5e,0_0_0_1px_#0b0b0c,0_30px_60px_-20px_rgba(0,0,0,.35)]">
        <span className="absolute -left-[3px] top-[150px] h-[30px] w-1 rounded-sm bg-[#2c2c2e]" />
        <span className="absolute -left-[3px] top-[205px] h-[62px] w-1 rounded-sm bg-[#2c2c2e]" />
        <span className="absolute -left-[3px] top-[280px] h-[62px] w-1 rounded-sm bg-[#2c2c2e]" />
        <span className="absolute -right-[3px] top-[230px] h-24 w-1 rounded-sm bg-[#2c2c2e]" />
        <div className="relative flex h-[844px] w-[390px] flex-col overflow-hidden rounded-[54px] bg-[#f5f6f8] text-black">
          <div aria-hidden className="relative flex h-[54px] shrink-0 items-center justify-between pl-[46px] pr-[30px] pt-1">
            <span className="text-[17px] font-semibold tracking-[-0.2px]">9:41</span>
            <span className="absolute left-1/2 top-[11px] h-9 w-[124px] -translate-x-1/2 rounded-[20px] bg-black" />
            <span className="flex items-center gap-1.5">
              {SIGNAL}
              {WIFI}
              <span className="relative h-[12.5px] w-[26px] rounded-[4px] border-[1.2px] border-black/40 p-[1.5px] after:absolute after:-right-1 after:top-[3.5px] after:h-1 after:w-0.5 after:rounded-r-[1px] after:bg-black/40">
                <span className="block h-full w-4/5 rounded-[1.5px] bg-black" />
              </span>
            </span>
          </div>

          {page ? (
            <iframe
              ref={frame}
              title="preview"
              srcDoc={page}
              sandbox="allow-same-origin"
              tabIndex={-1}
              onLoad={() => {
                const doc = frame.current?.contentDocument;
                doc?.addEventListener('click', (e) => e.preventDefault(), true);
                doc?.addEventListener('submit', (e) => e.preventDefault(), true);
                setReady(true);
              }}
              className="block w-[390px] flex-1 border-0 bg-[#f5f6f8]"
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 px-10 text-center">
              {failed && (
                <>
                  <p className="text-[22px] text-neutral-500">{failedText}</p>
                  <button type="button" onClick={load} className="rounded-xl border-[1.5px] bg-white px-6 py-3 text-[20px] font-bold">
                    {reloadText}
                  </button>
                </>
              )}
            </div>
          )}

          <div aria-hidden className="shrink-0 border-t-[0.5px] border-black/10 bg-[rgba(246,246,248,.96)] pt-2">
            <div className="mx-3.5 flex h-11 items-center rounded-[13px] bg-white px-3.5 shadow-[0_1px_3px_rgba(0,0,0,.08),0_0_0_.5px_rgba(0,0,0,.06)]">
              <span className="text-base font-semibold text-[#1c1c1e]">
                <small className="text-xs">あ</small>あ
              </span>
              <span className="flex flex-1 items-center justify-center gap-[5px] text-base text-[#1c1c1e]">
                <svg width="9" height="11" viewBox="0 0 9 11" aria-hidden>
                  <rect x=".5" y="4.5" width="8" height="6" rx="1.2" fill="#3c3c43" />
                  <path d="M2.3 4.6V3.2a2.2 2.2 0 0 1 4.4 0v1.4" fill="none" stroke="#3c3c43" strokeWidth="1.2" />
                </svg>
                api.xero-place.com
              </span>
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden fill="none" stroke="#3c3c43" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M13.5 8A5.5 5.5 0 1 1 11.9 4.1" />
                <path d="M12.5 1.5v3.2H9.3" />
              </svg>
            </div>
            <div className="flex justify-between px-[34px] pt-2.5">
              <svg viewBox="0 0 24 24" className={TOOL}><path d="M15 5l-7 7 7 7" /></svg>
              <svg viewBox="0 0 24 24" className={TOOL_OFF}><path d="M9 5l7 7-7 7" /></svg>
              <svg viewBox="0 0 24 24" className={TOOL}><path d="M12 3v12M7.5 7.5L12 3l4.5 4.5" /><path d="M8 10H6v10h12V10h-2" /></svg>
              <svg viewBox="0 0 24 24" className={TOOL}><path d="M4 5.5c2.7-1 5.4-1 8 1v13c-2.6-2-5.3-2-8-1zM20 5.5c-2.7-1-5.4-1-8 1v13c2.6-2 5.3-2 8-1z" /></svg>
              <svg viewBox="0 0 24 24" className={TOOL}><rect x="4" y="7" width="12" height="13" rx="2" /><path d="M8 4h10a2 2 0 0 1 2 2v10" /></svg>
            </div>
            <div className="mx-auto mb-2 mt-5 h-[5px] w-[134px] rounded-[3px] bg-black" />
          </div>
        </div>
      </div>
    </div>
  );
}
