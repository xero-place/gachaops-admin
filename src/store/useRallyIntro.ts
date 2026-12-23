import { create } from 'zustand';

/** スタンプラリーの案内（流れとデモ）を開いているか。メニューから開き、画面の側で出す */
export const useRallyIntro = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
