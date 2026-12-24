import { create } from 'zustand'

export type FestiveChoice = 'auto' | 'on' | 'off'

const storageKey = 'pilah-v1-festive'

function savedChoice(): FestiveChoice {
  try {
    const saved = localStorage.getItem(storageKey)
    return saved === 'on' || saved === 'off' ? saved : 'auto'
  } catch {
    return 'auto'
  }
}

export const useFestive = create<{ choice: FestiveChoice; setChoice: (choice: FestiveChoice) => void }>((set) => ({
  choice: savedChoice(),
  setChoice: (choice) => {
    set({ choice })
    try {
      localStorage.setItem(storageKey, choice)
    } catch {
      // Pilihan tetap berlaku selama sesi ini
    }
  },
}))

// Musim Natal: 1 Desember sampai 6 Januari
export function festiveActive(choice: FestiveChoice, date = new Date()) {
  if (choice !== 'auto') return choice === 'on'
  return date.getMonth() === 11 || (date.getMonth() === 0 && date.getDate() <= 6)
}
