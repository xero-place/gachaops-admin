// src/components/LocaleBootstrap.tsx
"use client";

import { useEffect } from "react";
import { useLocale } from "@/store/useLocale";
import { fetchMyMarket } from "@/lib/market";

/**
 * ログインユーザーの言語設定を読み込む初期化コンポーネント。
 * レイアウト（認証済みエリア）に一度だけ置く。
 *
 * userId には「ログイン中ユーザーの識別子」を渡す。
 *   - 既にユーザー情報を持つ Context / store があるなら、そこから渡す。
 *   - まだ無いなら、ログイン時に保存している値（例: localStorage の user id や
 *     JWT の sub）を渡す。null なら "guest" キーで保持される。
 *
 * これにより「言語切替はログインユーザーごと」を backend 改修なしで満たす。
 */
export function LocaleBootstrap({ userId }: { userId: string | null }) {
  const loadForUser = useLocale((s) => s.loadForUser);
  const hydrateFromLast = useLocale((s) => s.hydrateFromLast);
  const locale = useLocale((s) => s.locale);

  // ★S237: ヘッダーは初回レンダーで user=null のため userId が一瞬 null になる。
  //   先に「直近の選択言語」を復元しておき、リロードのたびに日本語へ戻るのを防ぐ。
  useEffect(() => {
    hydrateFromLast();
  }, [hydrateFromLast]);

  useEffect(() => {
    loadForUser(userId);
  }, [userId, loadForUser]);

  // S409c: 米国の顧客（代理操作を含む）は、まだ言語を選んでいなければ英語で始める。
  //   一度選べば、その人の選択（日本語を含む）をそのまま使う。
  const setLocale = useLocale((s) => s.setLocale);
  useEffect(() => {
    if (!userId || typeof window === "undefined") return;
    const key = "gachaops.admin.locale." + userId;
    try { if (window.localStorage.getItem(key)) return; } catch { return; }
    let alive = true;
    fetchMyMarket().then((m) => {
      if (!alive || !m || m.region !== "us") return;
      try { if (window.localStorage.getItem(key)) return; } catch { return; }
      if (useLocale.getState().userId === userId) setLocale("en");
    });
    return () => { alive = false; };
  }, [userId, setLocale]);

  // 選択中の言語に合わせてブラウザタブのタイトルと <html lang> を同期する。
  // （メタデータはサーバ側静的なので、クライアントで locale 反映する）
  useEffect(() => {
    if (typeof document === "undefined") return;
    const en = locale === "en";
    document.documentElement.lang = en ? "en" : "ja";
    document.title = en ? "GTCHAXAPP Admin" : "GTCHAXAPP 管理画面";
  }, [locale]);

  return null;
}
