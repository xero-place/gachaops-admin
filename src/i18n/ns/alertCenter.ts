// S394: 通知パネルの文言。種類(kind)ごとに「見出し・何が起きたか・どうすればいいか」を持つ。
//   排出に関するものには、原因の目安として「電波の乱れが考えられます。」を添える。
//   顧客は注文ページと返金を使えないため、顧客向けの説明は運営向けと分けている。

type KindText = {
  title: string;
  /** 運営(lv1_super)向けの説明 */
  ops?: string;
  /** 顧客向けの説明（無ければ ops を使う） */
  cust?: string;
  /** 原因の目安 */
  why?: string;
};

export const alertCenterDict = {
  ja: {
    panelTitle: "通知",
    live: "つながっています",
    reconnecting: "つなぎ直しています",
    hideAll: "この画面から消す",
    close: "閉じる",
    none: "通知はありません",
    locale: "ja-JP",
    openOrder: "この注文を開く",
    openOrders: "注文を確認する",
    openDevice: "マシンの画面を開く",
    digestCount: (n: number, yen: string) => `${n}件・${yen}`,
    digestOps: (n: number, yen: string) => `返金が必要か確認してください　${n}件・${yen}`,
    digestCust: (n: number, yen: string) => `お支払い済みで、カプセルが出た記録がない注文　${n}件・${yen}`,
    amountJoin: (yen: string, usd: string) => `${yen}・${usd}`,
    memory: (mb: unknown, th: unknown) => `使用量 ${mb ?? "?"}MB（目安 ${th ?? "?"}MB）`,
    stockNow: (cur: number, total: number | null) => `今の在庫 ${cur}個${total ? ` / ${total}個` : ""}`,
    stockThen: (n: number) => `通知したときは ${n}個`,
    stockOnlyThen: (n: number, total: number | null) => `通知したときの在庫 ${n}個${total ? ` / ${total}個` : ""}`,
    fallbackTitle: "お知らせ",
    kinds: {
      low_stock: {
        title: "在庫が少なくなっています",
        ops: "カプセルの補充をお願いします。",
      },
      dispense_unconfirmed: {
        title: "カプセルが出たか確認できません",
        ops: "マシンから「出した」という報告が届きませんでした。カプセルが出ていなければ返金してください。",
        cust: "マシンから「出した」という報告が届きませんでした。お客様から「出なかった」とお申し出があれば、ゼロプレイスへご連絡ください。",
        why: "電波の乱れが考えられます。",
      },
      dispense_confirmed_late: {
        title: "カプセルは出ていました（返金は不要です）",
        ops: "先に「確認できません」とお知らせした注文で、あとから報告が届きました。",
        why: "報告の遅れは、電波の乱れが考えられます。",
      },
      dispense_retrying: {
        title: "排出を送り直しています",
        ops: "1回目で出せなかったため、自動で送り直しています。対応は不要です。",
        why: "電波の乱れが考えられます。",
      },
      charged_no_dispense: {
        title: "カプセルが出ていません",
        ops: "お支払いのあと、カプセルを出せませんでした。返金してください。",
        cust: "お支払いのあと、カプセルを出せませんでした。返金はゼロプレイスで行います。",
        why: "電波の乱れが考えられます。",
      },
      qr_missing: {
        title: "QR が出ていません",
        ops: "マシンはつながっていますが QR を出せていません。自動で出し直しを続けています。",
      },
      daily_undispensed_digest: {
        title: "未排出のまとめ",
        ops: "お支払い済みで、カプセルが出た記録がない注文です。",
        cust: "返金はゼロプレイスで確認して行います。",
        why: "電波の乱れが考えられます。",
      },
      memory_warning: { title: "マシンのメモリ（注意）", ops: "マシンのアプリが使うメモリが多くなっています。" },
      memory_critical: { title: "マシンのメモリ（危険）", ops: "マシンのアプリが使うメモリがかなり多くなっています。再起動をおすすめします。" },
      clone_suspected: { title: "同じマシンが二重につながっています", ops: "同じマシンとして、別の機器がつながろうとしています。" },
      unregistered_device: { title: "セキュリティ：登録されていない機器の接続", ops: "メールでもお知らせしています。" },
      auth_failure_spike: { title: "セキュリティ：ログインの失敗が続いています", ops: "メールでもお知らせしています。" },
      account_locked: { title: "セキュリティ：アカウントをロックしました", ops: "メールでもお知らせしています。" },
      privilege_grant: { title: "セキュリティ：権限を変更しました", ops: "メールでもお知らせしています。" },
      apk_signature_mismatch: { title: "セキュリティ：アプリの署名が違います", ops: "メールでもお知らせしています。" },
      force_refresh: { title: "画面の読み直しを実行しました" },
      emergency_stop: { title: "緊急停止を実行しました" },
      drift_detected: { title: "映像の同期ずれを検出しました" },
      drift_corrected: { title: "映像の同期ずれを直しました" },
    } as Record<string, KindText>,
  },
  en: {
    panelTitle: "Notifications",
    live: "Connected",
    reconnecting: "Reconnecting",
    hideAll: "Hide from this screen",
    close: "Close",
    none: "No notifications",
    locale: "en-US",
    openOrder: "Open this order",
    openOrders: "Check orders",
    openDevice: "Open machine",
    digestCount: (n: number, yen: string) => `${n} orders · ${yen}`,
    digestOps: (n: number, yen: string) => `Check whether refunds are needed: ${n} orders · ${yen}`,
    digestCust: (n: number, yen: string) => `Paid orders with no dispense record: ${n} · ${yen}`,
    amountJoin: (yen: string, usd: string) => `${yen} · ${usd}`,
    memory: (mb: unknown, th: unknown) => `Usage ${mb ?? "?"}MB (guide ${th ?? "?"}MB)`,
    stockNow: (cur: number, total: number | null) => `Stock now ${cur}${total ? ` / ${total}` : ""}`,
    stockThen: (n: number) => `${n} when notified`,
    stockOnlyThen: (n: number, total: number | null) => `Stock when notified ${n}${total ? ` / ${total}` : ""}`,
    fallbackTitle: "Notice",
    kinds: {
      low_stock: {
        title: "Stock is running low",
        ops: "Please refill the capsules.",
      },
      dispense_unconfirmed: {
        title: "Could not confirm the capsule came out",
        ops: "The machine did not report that it dispensed. If no capsule came out, please refund.",
        cust: "The machine did not report that it dispensed. If a customer says nothing came out, please contact Xero Place.",
        why: "A weak radio signal is the likely cause.",
      },
      dispense_confirmed_late: {
        title: "The capsule did come out (no refund needed)",
        ops: "The machine's report arrived late for an order previously marked as unconfirmed.",
        why: "The delay was likely caused by a weak radio signal.",
      },
      dispense_retrying: {
        title: "Resending the dispense",
        ops: "The first attempt failed, so it is being resent automatically. No action needed.",
        why: "A weak radio signal is the likely cause.",
      },
      charged_no_dispense: {
        title: "The capsule did not come out",
        ops: "The capsule could not be dispensed after payment. Please refund.",
        cust: "The capsule could not be dispensed after payment. Xero Place will refund.",
        why: "A weak radio signal is the likely cause.",
      },
      qr_missing: {
        title: "QR code is not showing",
        ops: "The machine is online but cannot show the QR code. It keeps being re-sent automatically.",
      },
      daily_undispensed_digest: {
        title: "Undispensed summary",
        ops: "Paid orders with no record of a capsule coming out.",
        cust: "Xero Place will check and refund.",
        why: "A weak radio signal is the likely cause.",
      },
      memory_warning: { title: "Machine memory (warning)", ops: "The machine app is using a lot of memory." },
      memory_critical: { title: "Machine memory (critical)", ops: "The machine app is using too much memory. A restart is recommended." },
      clone_suspected: { title: "The same machine is connected twice", ops: "Another machine is trying to connect as this machine." },
      unregistered_device: { title: "Security: unregistered machine", ops: "Also sent by email." },
      auth_failure_spike: { title: "Security: repeated login failures", ops: "Also sent by email." },
      account_locked: { title: "Security: account locked", ops: "Also sent by email." },
      privilege_grant: { title: "Security: permission changed", ops: "Also sent by email." },
      apk_signature_mismatch: { title: "Security: app signature mismatch", ops: "Also sent by email." },
      force_refresh: { title: "Screen reload executed" },
      emergency_stop: { title: "Emergency stop executed" },
      drift_detected: { title: "Video sync drift detected" },
      drift_corrected: { title: "Video sync drift corrected" },
    } as Record<string, KindText>,
  },
} as const;
