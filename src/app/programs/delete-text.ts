import { tr } from '@/i18n/tr';
/** サーバーが「使っているので消せない」と返した時は、それでも消すかを聞かずに理由だけ伝える */
export const cannotDelete = (detail: string) => detail.includes('マシンで流している') || detail.includes('使うのをやめてから');

/** 削除できなかった時の言葉。サーバーの日本語の説明があればそれを出す。 */
export function failText(status?: number, detail?: string): string {
  if (detail && /[ぁ-んァ-ヶ一-龠]/.test(detail)) return detail;
  if (!status) return tr('通信できませんでした。もう一度お試しください。');
  if (status === 401) return tr('ログインし直してください。');
  if (status === 403) return tr('削除する権限がありません。');
  return tr('削除できませんでした。もう一度お試しください。');
}
