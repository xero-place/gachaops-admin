import { fmtUsdCents } from './market';

/** 1回の料金と、1パルスの金額の決まり。サーバーの app/gacha/price_rule.py と同じ */
const MAX_PULSES = 9;

export function priceFits(price: number, unit: number): boolean {
  if (!(price >= 1) || !(unit >= 1)) return true;
  return price % unit === 0 && price / unit <= MAX_PULSES;
}

function nearest(price: number, unit: number): number[] {
  const top = unit * MAX_PULSES;
  if (price > top) return [top];
  const low = Math.floor(price / unit) * unit;
  return [low, low + unit].filter((v) => v >= unit && v <= top);
}

export interface PriceProblem {
  title: string;
  lines: string[];
  /** この金額を1パルスにすれば直る（運営で、現金を受け付けない台だけ） */
  unit?: number;
}

const money = (o: { usd: boolean; en: boolean }) => (v: number) =>
  (o.usd ? fmtUsdCents(v) : o.en ? `¥${v.toLocaleString('ja-JP')}` : `${v.toLocaleString('ja-JP')}円`);

const COINS = [100, 500];

/** 現金の受け付けを始める時だけ見る。硬貨で動くので、650円のような1パルスのままにしない（円の台だけ。500円・1,000円きざみの台はそのまま） */
export function cashProblem(price: number, unit: number, o: { staff: boolean; usd: boolean; en: boolean }): PriceProblem | null {
  if (o.usd || !(price >= 1) || !(unit >= 1) || 500 % unit === 0 || unit % 500 === 0) return null;
  const m = money(o);
  if (!o.staff) {
    return {
      title: o.en ? 'Contact Xero Place to accept cash' : '現金を受け付けるときはご連絡ください',
      lines: [o.en ? 'The machine settings need to be changed too.' : 'マシンの設定も変えるため、ゼロプレイスへご連絡ください。'],
    };
  }
  const coin = COINS.find((c) => priceFits(price, c));
  if (!coin) return priceProblem(price, COINS[0], { ...o, cash: true });
  return {
    unit: coin,
    title: o.en ? `Set the price per pulse to ${m(coin)}` : `1パルス単価を${m(coin)}にしてください`,
    lines: o.en
      ? [`Machines that also take cash count in ${m(coin)} coins.`, `Set the machine itself to ${m(coin)} per pulse as well.`]
      : [`現金も受け付ける台は、${m(coin)}玉に合わせます。`, `マシン本体も「1パルス${m(coin)}」に合わせてください。`],
  };
}

export function priceProblem(price: number, unit: number, o: { staff: boolean; cash: boolean; usd: boolean; en: boolean }): PriceProblem | null {
  if (priceFits(price, unit)) return null;
  const m = money(o);
  if (o.staff && !o.cash) {
    return {
      unit: price,
      title: o.en ? `Set the price per pulse to ${m(price)}` : `1パルス単価を${m(price)}にしてください`,
      lines: o.en
        ? [`${m(price)} cannot be sent exactly at ${m(unit)} per pulse.`, 'Set the machine itself to one play per pulse as well.']
        : [`今の${m(unit)}のままでは、${m(price)}をぴったり送れません。`, 'マシン本体も「1パルスで1回」に合わせてください。'],
    };
  }
  const near = nearest(price, unit).map(m);
  const title = o.en ? `Use ${near.join(' or ')}` : `${near.join('か')}にしてください`;
  if (o.staff) {
    return { title, lines: [o.en ? `Machines that also take cash can only use multiples of ${m(unit)}, up to ${m(unit * MAX_PULSES)}.` : `現金も受け付ける台は、${m(unit)}きざみで${m(unit * MAX_PULSES)}までの料金だけ使えます。`,
      ...(o.usd || price % 500 ? [] : [o.en ? `To use ${m(price)}, change the price per pulse first.` : `${m(price)}にしたいときは、先に1パルス単価を変えてください。`])] };
  }
  return { title, lines: [o.en ? `To use ${m(price)}, please contact Xero Place.` : `${m(price)}にしたいときは、ゼロプレイスへご連絡ください。`] };
}
