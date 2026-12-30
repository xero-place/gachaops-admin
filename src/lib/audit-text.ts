import { tr } from '@/i18n/tr';
import { fmtDay, fmtDate, fmtOrderAmount, fmtYen } from '@/lib/format';

export type AuditLog = {
  id: string;
  customer_id?: string;
  user_id: string | null;
  user_name?: string | null;
  user_email?: string | null;
  by_staff?: boolean;
  names?: Record<string, string>;
  action: string;
  resource_type: string;
  resource_id: string | null;
  ip_address?: string | null;
  before?: unknown;
  after?: unknown;
  created_at: string;
};

export const KINDS = ['マシン', '映像', '在庫', 'グループ', 'お金', '顧客・アカウント', 'スタンプラリー', 'アプリ', 'ログイン'] as const;
export type Kind = (typeof KINDS)[number];

const ACTIONS: Record<string, [Kind, string]> = {
  'device:update': ['マシン', 'マシンの設定を変えた'],
  'device.reassign': ['マシン', 'マシンを移した'],
  'device.handover': ['マシン', 'マシンを別の会社へ移した'],
  qr_enabled: ['マシン', 'QR決済を受け付けるようにした'],
  qr_disabled: ['マシン', 'QR決済を止めた'],
  'device.pay_done': ['マシン', '支払い後の画面を変えた'],
  'device.screen_remain': ['マシン', '残りの数の表示を変えた'],
  'device.screen_card': ['マシン', '台の画面のQRを変えた'],
  cmd_reboot: ['マシン', 'マシンを再起動した'],
  cmd_set_volume: ['マシン', '音量を変えた'],
  cmd_set_brightness: ['マシン', '明るさを変えた'],
  cmd_set_display_mode: ['マシン', '画面の見え方を変えた'],
  cmd_enter_offhours: ['マシン', '営業時間外の画面にした'],
  cmd_exit_offhours: ['マシン', '営業中の画面に戻した'],
  cmd_capture_screenshot: ['マシン', '画面を撮った'],
  cmd_sync_assets: ['マシン', '映像を読み込み直した'],
  cmd_play_program: ['映像', '映像を流した'],
  cmd_ping: ['マシン', 'つながりを確かめた'],
  cmd_stop: ['映像', '映像を止めた'],
  programs_bulk_delete: ['映像', '映像を削除した'],
  scene_delete: ['映像', '映像の一部を削除した'],
  effect_enabled: ['映像', '演出のオン・オフを変えた'],
  group_effects: ['グループ', 'グループの演出を変えた'],
  group_volume: ['グループ', 'グループの音量を変えた'],
  group_stock: ['グループ', 'グループの在庫を変えた'],
  group_pay_done: ['グループ', 'グループの支払い後の画面を変えた'],
  group_screen_remain: ['グループ', 'グループの残りの数の表示を変えた'],
  group_screen_card: ['グループ', 'グループの台の画面のQRを変えた'],
  stock_change: ['在庫', '在庫を変えた'],
  free_mode_change: ['在庫', 'フリーのオン・オフを変えた'],
  refund: ['お金', '返金した'],
  refund_unknown: ['お金', '返金を送ったが、結果を確認できなかった'],
  refund_not_done: ['お金', '返金されていないことを確認した'],
  refund_manual: ['お金', '返金を記録した'],
  resolve_dispense: ['お金', '未排出を対応済みにした'],
  sales_reset: ['お金', '売上をリセットした'],
  'cashless_fee:update': ['お金', '決済手数料を変えた'],
  'payout_account.request': ['お金', 'お振込先を申請した'],
  'payout_account.record': ['お金', 'お振込先を記録した'],
  'payout_account.confirm': ['お金', 'お振込先を確認した'],
  'payout_account.reject': ['お金', 'お振込先を差し戻した'],
  'payout_account.reveal': ['お金', 'お振込先の番号を表示した'],
  'payout_account.shared': ['お金', 'お振込先は伝え済みと答えた'],
  'customer_market.update': ['お金', '海外の決済の設定を変えた'],
  'customer_market.verify': ['お金', '海外の決済の設定を確かめた'],
  onboard: ['顧客・アカウント', '顧客を登録した'],
  'customer:update': ['顧客・アカウント', '顧客の情報を変えた'],
  'customer:delete': ['顧客・アカウント', '顧客を削除した'],
  'customer.assign_devices': ['顧客・アカウント', '顧客にマシンを割り当てた'],
  end_rental: ['顧客・アカウント', 'レンタルを終了した'],
  reopen_rental: ['顧客・アカウント', 'レンタルを再開した'],
  rally_access: ['スタンプラリー', 'スタンプラリーを使えるかを変えた'],
  'store:create': ['顧客・アカウント', '店舗を追加した'],
  'store:delete': ['顧客・アカウント', '店舗を削除した'],
  'customer_invite.create': ['顧客・アカウント', '登録の案内を作った'],
  'customer_invite.revoke': ['顧客・アカウント', '登録の案内を取り消した'],
  'signup.approve': ['顧客・アカウント', '登録の申し込みを承認した'],
  'signup.reject': ['顧客・アカウント', '登録の申し込みを断った'],
  'signup.self_activate': ['顧客・アカウント', '顧客が登録を終えた'],
  'member.invite': ['顧客・アカウント', 'アカウントを招待した'],
  'member.invite_revoke': ['顧客・アカウント', 'アカウントの招待を取り消した'],
  'member.join': ['顧客・アカウント', 'アカウントを作った'],
  rally_create: ['スタンプラリー', 'スタンプラリーを作った'],
  rally_update: ['スタンプラリー', 'スタンプラリーを変えた'],
  rally_stop: ['スタンプラリー', 'スタンプラリーを止めた'],
  rally_unredeem: ['スタンプラリー', '景品の受け取りを取り消した'],
  rally_mission_update: ['スタンプラリー', 'ミッションを変えた'],
  rally_mission_staff_link: ['スタンプラリー', 'スタッフ用のリンクを出した'],
  distribute: ['アプリ', 'アプリを配信した'],
  rollback: ['アプリ', 'アプリを前の版に戻した'],
  'device:create': ['マシン', 'マシンを登録した'],
  'device:delete': ['マシン', 'マシンを削除した'],
  machine_settings: ['マシン', '料金などの設定を変えた'],
  coin_settings: ['マシン', '受付方法を変えた'],
  qr_locale: ['マシン', 'QRの画面の言葉を変えた'],
  power_schedule: ['マシン', '電源の予定を変えた'],
  power_schedule_delete: ['マシン', '電源の予定を消した'],
  device_reset: ['マシン', 'マシンの登録を解除した'],
  emergency_stop: ['マシン', 'すべてのマシンを止めた'],
  draw_count_reset: ['映像', '演出の順番を最初に戻した'],
  draw_order_effects: ['映像', '演出の割り当てを変えた'],
  account_default_effect: ['映像', 'いつもの演出を変えた'],
  'effect_pack:delete': ['映像', '演出を削除した'],
  'asset:delete': ['映像', '映像のファイルを削除した'],
  'program:create': ['映像', '映像を追加した'],
  'program:update': ['映像', '映像の名前を変えた'],
  'program:delete': ['映像', '映像を削除した'],
  'plan_schedule:create': ['映像', '流す日時の予定を作った'],
  'plan_schedule:update': ['映像', '流す日時の予定を変えた'],
  'plan_schedule:delete': ['映像', '流す日時の予定を消した'],
  'live_stream:create': ['映像', 'リンク再生を登録した'],
  'live_stream:delete': ['映像', 'リンク再生を削除した'],
  live_play: ['映像', 'リンク再生を流した'],
  live_stop: ['映像', 'リンク再生を止めた'],
  videowall_deploy: ['映像', 'つなげて流す映像を流した'],
  'videowall:delete': ['映像', 'つなげて流す映像を削除した'],
  'device_group:create': ['グループ', 'グループを作った'],
  'device_group:update': ['グループ', 'グループを変えた'],
  'device_group:delete': ['グループ', 'グループを削除した'],
  rest_program: ['グループ', 'グループの合間に流す映像を変えた'],
  'store:update': ['顧客・アカウント', '店舗の情報を変えた'],
  'user:create': ['顧客・アカウント', 'アカウントを追加した'],
  'user:update': ['顧客・アカウント', 'アカウントを変えた'],
  'user:delete': ['顧客・アカウント', 'アカウントを削除した'],
  notifications: ['顧客・アカウント', '通知の設定を変えた'],
  login: ['ログイン', 'ログインした'],
  impersonate_start: ['ログイン', 'この顧客として操作を始めた'],
};

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const find = (l: AuditLog) => ACTIONS[`${l.resource_type}:${l.action}`] ?? ACTIONS[l.action];
export const kindOf = (l: AuditLog): Kind => find(l)?.[0] ?? 'マシン';
export const actionText = (l: AuditLog): string => {
  const a = isMap(l.after) ? l.after : {};
  if (l.action === 'machine_settings' && 'default_effect' in a && !('price' in a) && !('pulse_unit_yen' in a)) return tr('いつもの演出を変えた');
  return tr(find(l)?.[1] ?? 'その他の操作');
};

const ID_FIELDS = ['store_id', 'customer_id', 'program_id', 'device_id', 'target_customer_id', 'plan_group', 'rest_program', 'default_effect', 'effect', 'parent_id'];

/** だれが。お客様の画面では、運営の人の名前は出さない */
export const whoText = (l: AuditLog): string =>
  l.user_name || l.user_email || (l.by_staff ? tr('運営') : l.action === 'onboard' ? tr('自動') : tr('削除されたアカウント'));

/** 何に対して */
export function targetText(l: AuditLog): string {
  const n = l.names ?? {};
  const a = isMap(l.after) ? l.after : {};
  if (l.resource_type === 'device_bulk' || l.action === 'distribute' || l.action === 'rollback') return machines(a.device_ids, n, a.count);
  if (l.resource_type === 'order') return n[l.resource_id ?? ''] ? tr('マシン {0}', n[l.resource_id ?? '']) : '';
  const own = n[l.resource_id ?? ''];
  if (own) return l.resource_id?.startsWith('dev_') ? tr('マシン {0}', own) : own;
  const b = isMap(l.before) ? l.before : {};
  const name = b.name ?? a.name;
  if (typeof name !== 'string') return '';
  return l.resource_type === 'device' ? tr('マシン {0}', name) : name;
}

function machines(v: unknown, n: Record<string, string>, count?: unknown): string {
  if (!Array.isArray(v) || v.length === 0) return '';
  const known = v.map((x) => n[String(x)]).filter(Boolean);
  const total = typeof count === 'number' ? count : v.length;
  // 前の記録は50台までしか番号が残っていない
  const more = typeof count !== 'number' && v.length === 50;
  const all = total.toLocaleString('ja-JP');
  if (known.length === 0) return more ? tr('マシン {0}台以上', all) : tr('マシン {0}台', all);
  const head = known.slice(0, 5).join(tr('、'));
  if (more) return tr('マシン {0} など{1}台以上', head, all);
  return known.length < total || known.length > 5 ? tr('マシン {0} など{1}台', head, all) : tr('マシン {0}', head);
}

const yen = (v: unknown) => (typeof v === 'number' ? fmtYen(v) : String(v));
const count = (v: unknown) => (typeof v === 'number' ? tr('{0}個', v.toLocaleString('ja-JP')) : String(v));
const onOff = (v: unknown): string => (v === true || v === 'True' ? tr('オン') : v === false || v === 'False' ? tr('オフ') : '');
const plain = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('ja-JP') : String(v));
const pick = (m: Record<string, string>) => (v: unknown) => (m[String(v)] ? tr(m[String(v)]) : '');
const ROLE: Record<string, string> = { lv1_super: '運営', lv2_admin: '管理者', lv3_operator: '担当者', lv4_viewer: '見るだけ', store_operator: '店舗の担当者' };

const WEEK = ['日曜', '月曜', '火曜', '水曜', '木曜', '金曜', '土曜'];
const MODES: Record<string, string> = { normal: '通常', grayscale: '白黒', hc1: 'くっきり 弱', hc2: 'くっきり 中', hc3: 'くっきり 強', hc4: 'くっきり 最強' };
const hours = (v: unknown): string => {
  if (!isMap(v)) return '';
  if (v.enabled === false) return tr('予定なし');
  const time = tr('{0}〜{1}', String(v.power_on_time), String(v.power_off_time));
  return v.off_mode === 'blackout' ? tr('{0}（時間外は真っ黒）', time) : time;
};
const done = (v: unknown) => (v === true ? tr('変えた') : '');

/** 画面に出す項目。ここに無い項目（内部の番号など）は出さない */
const FIELDS: Record<string, [string, (v: unknown) => string]> = {
  name: ['名前', plain], volume: ['音量', plain], brightness: ['明るさ', plain],
  store_id: ['置いている店舗', plain], customer_id: ['顧客', plain], program_id: ['流す映像', plain],
  amount_yen: ['金額', yen], reason: ['理由', pick({ replenish: '補充', adjustment: '数の調整', reissued: '作り直し' })],
  delta: ['増減', (v) => (typeof v === 'number' ? `${v > 0 ? '+' : ''}${v.toLocaleString('ja-JP')}` : '')],
  remaining: ['残り', count], total: ['全部の数', count], free_mode: ['フリー', onOff],
  mode: ['内容', pick({ full: '満タンにする', free: 'フリーにする', single: '1つの演出', random: 'ランダム', off: '演出なし', ...MODES })],
  remain_on: ['残りの数', onOff], card_on: ['画面のQR', onOff], card_caption: ['添える文', plain], card_link: ['リンク', plain],
  device_id: ['対象のマシン', plain], region: ['国', pick({ jp: '日本', us: 'アメリカ' })], support_email: ['問い合わせ先のメール', plain],
  direct_fee_bp: ['手数料', (v) => (typeof v === 'number' ? `${v / 100}%` : '')],
  accept: ['受付方法', pick({ cash: '現金', token: 'メダル', none: 'なし' })], coin_yen: ['1枚の金額', yen], pulse_unit_yen: ['1パルスの金額', yen],
  qr_locale: ['言葉', pick({ ja: '日本語', en: '英語' })], hours: ['時間', hours], display_mode: ['画面の見え方', pick(MODES)],
  draw_count: ['出した数', count], default_effect: ['いつもの演出', plain], effect: ['演出', plain], prize: ['景品名', plain], orders: ['割り当てた数', plain], orders_changed: ['変えた数', plain],
  linked: ['そろえて流す', onOff], effect_enabled_default: ['演出', onOff], parent_id: ['上のグループ', plain], rest_program: ['合間に流す映像', plain],
  new_password: ['パスワード', done], address: ['住所', plain], postal_code: ['郵便番号', plain], phone: ['電話番号', plain],
  plan_group: ['流すグループ', plain], active: ['使う', onOff], slots_changed: ['流す時間', done],
  notify_offline: ['つながらない時の通知', onOff], notify_low_stock: ['在庫が少ない時の通知', onOff], notify_task_failed: ['配信できない時の通知', onOff], email_enabled: ['メールで受け取る', onOff], email_to: ['受け取るメール', plain],
  enabled: ['表示', onOff], on: ['表示', onOff], effect_enabled: ['演出', onOff],
  caption: ['添える文', plain], link: ['リンク', plain], image_link: ['画像のリンク', plain],
  version: ['バージョン', plain], from: ['前のバージョン', plain], to: ['戻したバージョン', plain],
  email: ['メール', plain], target_email: ['アカウント', plain], target_customer_id: ['操作した顧客', plain], role: ['権限', pick(ROLE)], admin_email: ['管理者のメール', plain],
  prefecture: ['都道府県', plain], company_name_hint: ['会社名', plain],
  rental_ended_on: ['レンタル終了日', (v) => fmtDay(String(v))], login_locked_from: ['ログインできなくなる日', (v) => fmtDay(String(v))],
  returned_count: ['戻した台数', plain], expires_at: ['期限', (v) => fmtDate(String(v))],
  from_month: ['いつから', (v) => { const m = /^(\d{4})-(\d{2})/.exec(String(v)); return m ? tr('{0}年{1}月分', m[1], Number(m[2])) : ''; }], fee_bp: ['手数料', (v) => (typeof v === 'number' ? `${v / 100}%` : '')],
  holder_kana: ['口座名義', plain], last3: ['口座番号の下3けた', (v) => String(v)], note: ['メモ', plain], title: ['ミッション', plain],
  deleted_paid_orders: ['消した支払いの件数', plain], deleted_paid_gross_yen: ['消した売上', yen], deleted_draws: ['消した抽選の記録', plain],
  power_schedules: ['電源の予定', (v) => (Array.isArray(v) ? tr('{0}件', v.length.toLocaleString('ja-JP')) : '')],
  draw_order_effects: ['演出と景品名', (v) => (Array.isArray(v) ? tr('{0}件', v.length.toLocaleString('ja-JP')) : '')],
};

/** 移した時の控え。前の会社の物と、移した時に消した物 */
const MOVED: Record<string, string> = {
  customer_id: '前の顧客', store_id: '前の店舗', program_id: '外した映像', power_schedules: '消した電源の予定', draw_order_effects: '消した演出と景品名',
};

export type Change = { label: string; from?: string; to: string };

/** 変わった内容。中身の番号は名前に読み替え、読み替えられない番号は出さない */
export function changes(l: AuditLog): Change[] {
  const n = l.names ?? {};
  const b = isMap(l.before) ? l.before : {};
  const a = isMap(l.after) ? l.after : {};
  const show = (k: string, v: unknown): string => {
    if (k === 'effect_enabled' && v === null) return tr('グループに合わせる');
    if (v === null || v === undefined || v === '' || v === 'None' || (isMap(v) && k !== 'hours')) return '';
    if (typeof v === 'string' && ID_FIELDS.includes(k)) return n[v] ?? (k.includes('effect') ? tr('共通または削除した演出') : '');
    const s = FIELDS[k][1](v);
    return s === '[object Object]' ? '' : s;
  };
  const target = targetText(l);
  const label = (k: string) => tr((l.action === 'device.handover' && MOVED[k]) || FIELDS[k][0]);
  const out: Change[] = [];
  const price = (v: unknown) => (typeof v !== 'number' ? '' : a.currency === 'usd' ? fmtOrderAmount({ amount_yen: 0, currency: 'usd', amount_minor: v }) : fmtYen(v));
  if ('price' in a) out.push({ label: tr('料金'), from: price(b.price) || tr('なし'), to: price(a.price) });
  if (typeof (a.order ?? b.order) === 'number') out.push({ label: tr('順番'), to: tr('{0}番目', Number(a.order ?? b.order).toLocaleString('ja-JP')) });
  const day = WEEK[Number(a.weekday ?? b.weekday)];
  if (day) out.push({ label: tr('曜日'), to: tr(day) });
  for (const k of Object.keys(FIELDS)) {
    if (!(k in a) && !(k in b)) continue;
    if (k === 'amount_yen' && (a.currency === 'usd' || !(a[k] ?? b[k]))) continue;
    if (l.action === 'device.reassign' && k === 'program_id') continue;
    if (l.action === 'device.handover' && k === 'effect_enabled') continue;
    if (k === 'total' && 'remaining' in a) continue;
    if (k === 'note' && l.action !== 'payout_account.confirm') continue;
    if (l.action === 'rally_access' && k === 'enabled') {
      out.push({ label: tr('使えるか'), to: a.enabled ? tr('使える') : tr('使えない') });
      continue;
    }
    if (k === 'remaining' && typeof a.remaining === 'number' && typeof a.total === 'number') {
      out.push({ label: tr('残り'), to: tr('{0} / {1}個', a.remaining.toLocaleString('ja-JP'), a.total.toLocaleString('ja-JP')) });
      continue;
    }
    if (FIELDS[k][1] === done) {
      if (a[k] === true) out.push({ label: label(k), to: tr('変えた') });
      continue;
    }
    const from = k in b ? show(k, b[k]) : '';
    const to = k in a ? show(k, a[k]) : '';
    if (from === to || (!from && !to)) continue;
    if (!from && to === target) continue;
    if (k === 'device_id' && a[k] === l.resource_id) continue;
    if (k === 'coin_yen' && !to) continue;
    if (k === 'name' && !(k in a)) continue;
    out.push(k in a ? { label: label(k), from: k in b && !(l.action === 'device.reassign' && !from) ? from || tr('なし') : undefined, to: to || tr('なし') } : { label: label(k), to: from });
  }
  if (a.currency === 'usd' && typeof a.amount_minor === 'number') out.unshift({ label: tr('金額'), to: fmtOrderAmount({ amount_yen: 0, currency: 'usd', amount_minor: a.amount_minor }) });
  if (['refund', 'refund_manual'].includes(l.action) && typeof a.reason === 'string' && a.reason) out.push({ label: tr('理由'), to: a.reason });
  if (l.action === 'signup.reject' && typeof a.reason === 'string' && a.reason) out.push({ label: tr('理由'), to: a.reason });
  if (l.action === 'update' && l.resource_type === 'device' && ('latitude' in a || 'longitude' in a)) out.push({ label: tr('位置'), to: tr('変えた') });
  if (l.action === 'programs_bulk_delete' && isMap(b.programs)) {
    out.push({ label: tr('消した映像'), to: Object.values(b.programs).map((x) => (isMap(x) ? String(x.name ?? '') : String(x))).filter(Boolean).join(tr('、')) });
  }
  for (const [k, name] of [['added_ids', '入れたマシン'], ['removed_ids', '外したマシン']]) {
    const m = machines(a[k], n);
    if (m) out.push({ label: tr(name), to: m });
  }
  if (!['device_bulk', 'apk'].includes(l.resource_type)) {
    const list = a.device_ids ?? a.returned_device_ids ?? a.assigned_device_ids ?? a.devices;
    const same = Array.isArray(list) && list.length === 1 && list[0] === l.resource_id;
    const m = same ? '' : machines(list, n);
    if (m) out.push({ label: tr('対象'), to: m });
  }
  return out;
}

export const changeLine = (c: Change): string => (c.from !== undefined ? tr('{0}：{1} → {2}', c.label, c.from, c.to) : tr('{0}：{1}', c.label, c.to));

/** 表計算ソフトで開いた時に、式として動かないようにする */
export const csvCell = (v: string): string => {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
