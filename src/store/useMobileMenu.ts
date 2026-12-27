import { create } from 'zustand';

/** スマホ・iPad の引き出しメニュー。上の三本線と、下のバーの「メニュー」の両方から開く */
export const useMobileMenu = create<{ open: boolean; setOpen: (v: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
