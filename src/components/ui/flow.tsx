'use client';

import NumberFlow, { useCanAnimate } from '@number-flow/react';
import { useEffect, useState } from 'react';

const ONE = /^([^\d]*)(\d{1,3}(?:,\d{3})*|\d+)(\.\d+)?([^\d]*)$/;
const EASE = 'cubic-bezier(.2,.8,.2,1)';
const TURN = { duration: 700, easing: EASE };
const FADE = { duration: 300, easing: 'ease-out' };
const DONE_MS = 800;
// 回っている字が上下の行に重ならないように、端を隠す
const EDGE = 'linear-gradient(transparent 0.16em, #000 0.33em, #000 calc(100% - 0.3em), transparent calc(100% - 0.14em))';

const digits = (n: number) => String(Math.trunc(n)).length;

/**
 * 回し始める数字。桁の数が変わると、回っている間に幅が変わってとなりの字に重なるので、
 * 桁の違う数字からは回さず、同じ桁のいちばん小さい（減る時は大きい）数字から回す。
 */
function start(at: number | null, to: number) {
  const d = digits(to);
  if (at !== null && digits(at) === d) return at;
  if (at !== null && digits(at) > d) return 10 ** d - 1;
  return d === 1 ? 0 : 10 ** (d - 1);
}

/**
 * 数字が変わった時に、桁が回って切り替わる。¥1,200 や 32枚 のように整えた文字を渡す。
 * 数字が1つでない文字（— など）は、そのまま出す。
 * 使うのは合計や件数だけ。表の1行ずつの金額と、返金などで金額を確かめる所は止めておく。
 */
export function Flow({ text }: { text: string }) {
  const m = ONE.exec(text);
  const value = m ? Number(m[2].replace(/,/g, '') + (m[3] ?? '')) : null;
  const [at, setAt] = useState<number | null>(null);  // いま止まっている数字
  const canMove = useCanAnimate();
  // 止まっている間はただの文字にしておく（ページ内の検索とコピーのため）
  const from = value === null ? null : start(at, value);
  const still = !m || value === null || from === null || value === from || !canMove;
  useEffect(() => { if (still && value !== null) setAt(value); }, [still, value]);
  // 文字のままだと、ブラウザの翻訳で書き換えられたあとに入れ替えられず、画面ごと落ちる
  if (still) return <span>{text}</span>;
  return <Turning key={digits(value)} from={from} value={value} prefix={m[1]} suffix={m[4]} dec={m[3] ? m[3].length - 1 : 0} onDone={setAt} />;
}

function Turning({ from, value, prefix, suffix, dec, onDone }: {
  from: number; value: number; prefix: string; suffix: string; dec: number; onDone: (v: number) => void;
}) {
  const [shown, setShown] = useState(from);
  useEffect(() => {
    setShown(value);
    const t = setTimeout(() => onDone(value), DONE_MS);
    return () => clearTimeout(t);
  }, [value, onDone]);
  return (
    <NumberFlow
      // 上下の余白を打ち消して、行の高さを文字だけの時と同じに保つ
      className="my-[-0.5em] whitespace-pre"
      style={{ maskImage: EDGE, WebkitMaskImage: EDGE }}
      value={shown}
      locales="ja-JP"
      format={{ minimumFractionDigits: dec, maximumFractionDigits: dec }}
      prefix={prefix}
      suffix={suffix}
      transformTiming={TURN}
      spinTiming={TURN}
      opacityTiming={FADE}
    />
  );
}
