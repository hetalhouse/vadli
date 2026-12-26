/** 3 → "0:03", 75 → "1:15", 3700 → "1:01:40": a video's length as it shows on its tile. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}
