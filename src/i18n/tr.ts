import { Fragment, createElement } from 'react';
import { useLocale } from '@/store/useLocale';
import { EN } from './en';

type Plain = string | number | boolean | null | undefined;

const isPlain = (v: unknown): v is Plain => v === null || typeof v !== 'object';
const text = (v: Plain) => (v === null || v === undefined || typeof v === 'boolean' ? '' : String(v));

/** 今の表示の言葉で文を返す。訳がなければ日本語のまま */
export function tr(ja: string, ...args: Plain[]): string;
export function tr(ja: string, ...args: React.ReactNode[]): React.ReactNode;
export function tr(ja: string, ...args: React.ReactNode[]): React.ReactNode {
  const s = useLocale.getState().locale === 'en' ? (EN[ja] ?? ja) : ja;
  if (args.length === 0) return s;
  if (args.every(isPlain)) return s.replace(/\{(\d+)\}/g, (_, i) => text(args[Number(i)] as Plain));
  return createElement(
    Fragment, null,
    ...s.split(/(\{\d+\})/).map((part) => {
      const m = /^\{(\d+)\}$/.exec(part);
      return m ? args[Number(m[1])] : part;
    }),
  );
}
