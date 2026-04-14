'use client'

import { useRef, useState, useCallback, useEffect } from 'react'
import { Stem, assetUrl } from '@/lib/api'

// ── Config ────────────────────────────────────────────────────────────────────
const STEM_CONFIG: Record<string, { label: string; icon: string; color: string }> = {
  vocals: { label: 'Vocal',  icon: '🎤', color: '#3b82f6' },
  bass:   { label: 'Bass',   icon: '🎸', color: '#8b5cf6' },
  drums:  { label: 'Drum',   icon: '🥁', color: '#ec4899' },
  guitar: { label: 'Guitar', icon: '🎸', color: '#f59e0b' },
  piano:  { label: 'Piano',  icon: '🎹', color: '#10b981' },
  other:  { label: 'Other',  icon: '🎵', color: '#6366f1' },
}
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]
const WF_SAMPLES = 1500
const TRACK_H = 80
const LEFT_W = 260
const CANVAS_W = 1400

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmt(sec: number) {
  const m  = Math.floor(sec / 60)
  const s  = Math.floor(sec % 60)
  const ms = Math.floor((sec % 1) * 10)
  return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}.${ms}`
}

async function blobDownload(url: string, filename: string) {
  const blob = await fetch(url).then(r => r.blob())
  const obj  = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: obj, download: filename }).click()
  URL.revokeObjectURL(obj)
}

/** Load waveform peaks AND create a Blob URL from the same fetch.
 *  The Blob URL is used as the <audio> src so playback never makes
 *  additional network requests, eliminating the HTTP/1.1 6-connection limit. */
async function loadPeaksAndBlob(url: string): Promise<{ peaks: Float32Array; blobUrl: string }> {
  const arrayBuf = await fetch(url).then(r => r.arrayBuffer())
  // Create Blob before decodeAudioData — decodeAudioData detaches the buffer
  const blobUrl = URL.createObjectURL(new Blob([arrayBuf], { type: 'audio/wav' }))
  const ac = new AudioContext()
  try {
    const decoded = await ac.decodeAudioData(arrayBuf.slice(0))
    const ch    = decoded.getChannelData(0)
    const block = Math.floor(ch.length / WF_SAMPLES)
    const peaks = new Float32Array(WF_SAMPLES)
    for (let i = 0; i < WF_SAMPLES; i++) {
      let max = 0
      for (let j = 0; j < block; j++) {
        const v = Math.abs(ch[i * block + j])
        if (v > max) max = v
      }
      peaks[i] = max
    }
    return { peaks, blobUrl }
  } finally {
    ac.close()
  }
}

// ── Props ─────────────────────────────────────────────────────────────────────
interface Props {
  stems:     Record<string, Stem>
  stemOrder: string[]
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function MultiTrackPlayer({ stems, stemOrder }: Props) {
  const validStems = stemOrder.filter(k => k in stems && stems[k].audio)

  // DOM refs
  const audioRefs  = useRef<Record<string, HTMLAudioElement | null>>({})
  const canvasRefs = useRef<Record<string, HTMLCanvasElement | null>>({})
  const peaksRef   = useRef<Record<string, Float32Array>>({})
  const rafRef     = useRef<number>()
  const scrollRef  = useRef<HTMLDivElement>(null)

  // Stable refs for animate loop — updated every render so animate never needs deps on them
  const validStemsRef  = useRef<string[]>(validStems)
  const durationRef    = useRef<number>(0)
  const autoScrollRef  = useRef<boolean>(true)
  validStemsRef.current = validStems

  // Blob URLs created from waveform fetch — used as <audio> src to avoid network connections
  const blobUrlsCleanupRef = useRef<Record<string, string>>({})
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({})

  // State
  const [isPlaying,   setIsPlaying]   = useState(false)
  const [curTime,     setCurTime]     = useState(0)
  const [duration,    setDuration]    = useState(0)
  const [volumes,     setVolumes]     = useState<Record<string,number>>(
    () => Object.fromEntries(validStems.map(k => [k, 0.5]))
  )
  const [muted,       setMuted]       = useState<Record<string,boolean>>({})
  const [soloed,      setSoloed]      = useState<Record<string,boolean>>({})
  const [rateIdx,     setRateIdx]     = useState(2)
  const [wfReady,     setWfReady]     = useState<Record<string,boolean>>({})
  const [downloading, setDownloading] = useState<Record<string,boolean>>({})
  const [autoScroll,  setAutoScroll]  = useState(true)

  // Keep stable refs in sync with latest state every render
  durationRef.current   = duration
  autoScrollRef.current = autoScroll

  const playbackRate = PLAYBACK_RATES[rateIdx]
  const anySoloed    = validStems.some(k => soloed[k])
  const isEffMuted   = (name: string) => muted[name] || (anySoloed && !soloed[name])

  // ── Load waveforms sequentially + create Blob URLs for network-free playback ──
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      for (const name of validStems) {
        if (cancelled) break
        try {
          const url = assetUrl(stems[name].audio!)
          const { peaks, blobUrl } = await loadPeaksAndBlob(url)
          if (!cancelled) {
            peaksRef.current[name] = peaks
            blobUrlsCleanupRef.current[name] = blobUrl
            setBlobUrls(prev => ({ ...prev, [name]: blobUrl }))
            setWfReady(r => ({ ...r, [name]: true }))
          } else {
            URL.revokeObjectURL(blobUrl)
          }
        } catch (e) {
          console.warn(`waveform ${name}:`, e)
          if (!cancelled) setWfReady(r => ({ ...r, [name]: true }))
        }
      }
    })()
    return () => {
      cancelled = true
      Object.values(blobUrlsCleanupRef.current).forEach(u => URL.revokeObjectURL(u))
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Draw one canvas ────────────────────────────────────────────────────────
  const drawCanvas = useCallback((name: string, time: number, dur: number) => {
    const canvas = canvasRefs.current[name]
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const W = canvas.width, H = canvas.height, mid = H / 2
    const cfg = STEM_CONFIG[name] ?? { color: '#3b82f6' }
    ctx.clearRect(0, 0, W, H)

    const peaks = peaksRef.current[name]
    if (peaks) {
      const playedX = dur > 0 ? (time / dur) * W : 0
      const bw = W / peaks.length
      for (let i = 0; i < peaks.length; i++) {
        const x = i * bw
        const h = peaks[i] * mid * 0.9
        ctx.fillStyle = x < playedX ? cfg.color : cfg.color + '44'
        ctx.fillRect(x, mid - h, Math.max(1, bw), h * 2)
      }
    }

    // Playhead
    if (dur > 0) {
      const px = (time / dur) * W
      ctx.fillStyle = 'rgba(255,255,255,0.9)'
      ctx.fillRect(px - 1, 0, 2, H)
    }
  }, [])

  // ── Animation loop ─────────────────────────────────────────────────────────
  // Uses refs instead of closure captures so the callback reference stays stable.
  // A stable animate means the useEffect below never cancels/restarts the RAF
  // on every setCurTime re-render, which was causing the playhead to freeze.
  const animate = useCallback(() => {
    const vs     = validStemsRef.current
    const leader = audioRefs.current[vs[0]]
    const t = leader?.currentTime ?? 0
    const d = leader?.duration    ?? durationRef.current
    setCurTime(t)
    vs.forEach(name => drawCanvas(name, t, d))
    if (autoScrollRef.current && scrollRef.current && d > 0) {
      const el = scrollRef.current
      el.scrollLeft = (t / d) * (el.scrollWidth - el.clientWidth)
    }
    rafRef.current = requestAnimationFrame(animate)
  }, [drawCanvas])

  useEffect(() => {
    if (isPlaying) {
      rafRef.current = requestAnimationFrame(animate)
    } else {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current) }
  }, [isPlaying, animate])

  // Redraw when waveform data arrives or duration changes
  useEffect(() => {
    validStems.forEach(n => drawCanvas(n, curTime, duration))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wfReady, duration])

  // ── Sync volume/mute ────────────────────────────────────────────────────────
  useEffect(() => {
    validStems.forEach(name => {
      const a = audioRefs.current[name]
      if (a) a.volume = isEffMuted(name) ? 0 : (volumes[name] ?? 0.5)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volumes, muted, soloed])

  // ── Seek helper (shared by canvas click and timeline click) ────────────────
  const seekTo = useCallback((time: number) => {
    validStems.forEach(k => {
      const a = audioRefs.current[k]
      if (a) a.currentTime = Math.max(0, Math.min(a.duration || 0, time))
    })
    setCurTime(time)
    validStems.forEach(n => drawCanvas(n, time, duration))
  }, [validStems, duration, drawCanvas])

  // ── Transport ───────────────────────────────────────────────────────────────
  const playAll = useCallback(() => {
    const promises = validStems.map(k => {
      const a = audioRefs.current[k]
      if (!a) return Promise.resolve()
      a.playbackRate = playbackRate
      a.volume = isEffMuted(k) ? 0 : (volumes[k] ?? 0.5)
      return a.play().catch(e => console.warn(`play ${k}:`, e))
    })
    Promise.allSettled(promises).then(() => setIsPlaying(true))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validStems, playbackRate, volumes, muted, soloed])

  const pauseAll = useCallback(() => {
    validStems.forEach(k => audioRefs.current[k]?.pause())
    setIsPlaying(false)
  }, [validStems])

  const stopAll = useCallback(() => {
    validStems.forEach(k => {
      const a = audioRefs.current[k]
      if (a) { a.pause(); a.currentTime = 0 }
    })
    setIsPlaying(false)
    setCurTime(0)
    validStems.forEach(n => drawCanvas(n, 0, duration))
  }, [validStems, duration, drawCanvas])

  const skipSec = useCallback((s: number) => {
    const leader = audioRefs.current[validStems[0]]
    if (leader) seekTo(leader.currentTime + s)
  }, [validStems, seekTo])

  const changeRate = (idx: number) => {
    setRateIdx(idx)
    const rate = PLAYBACK_RATES[idx]
    validStems.forEach(k => { const a = audioRefs.current[k]; if (a) a.playbackRate = rate })
  }

  const changeVolume = (name: string, v: number) => {
    setVolumes(prev => ({ ...prev, [name]: v }))
    const a = audioRefs.current[name]
    if (a && !isEffMuted(name)) a.volume = v
  }

  const handleDownload = async (name: string) => {
    setDownloading(d => ({ ...d, [name]: true }))
    try { await blobDownload(assetUrl(stems[name].audio!), `${name}.wav`) }
    finally { setDownloading(d => ({ ...d, [name]: false })) }
  }

  // Canvas click → seek
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget
    const { left, width } = canvas.getBoundingClientRect()
    seekTo(((e.clientX - left) / width) * duration)
  }

  // Timeline click → seek
  const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!duration) return
    const { left, width } = e.currentTarget.getBoundingClientRect()
    seekTo(((e.clientX - left) / width) * duration)
  }

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div style={{ background: '#0d1117', borderRadius: 12, overflow: 'hidden', border: '1px solid #1f2937', fontFamily: 'sans-serif' }}>

      {/* Hidden audio elements */}
      {validStems.map(name => (
        <audio
          key={name}
          ref={el => { audioRefs.current[name] = el }}
          src={blobUrls[name] ?? assetUrl(stems[name].audio!)}
          preload={blobUrls[name] ? 'auto' : 'metadata'}
          onLoadedMetadata={e => {
            const d = (e.target as HTMLAudioElement).duration
            setDuration(prev => prev || d)
          }}
          onPlay={e => {
            // If this track starts late (was pending), sync it to the leader's position
            const a = e.target as HTMLAudioElement
            const vs = validStemsRef.current
            const leader = audioRefs.current[vs[0]]
            if (leader && leader !== a && !leader.paused) {
              a.currentTime = leader.currentTime
            }
          }}
          onEnded={() => {
            const allDone = validStems.every(k => audioRefs.current[k]?.ended ?? false)
            if (allDone) setIsPlaying(false)
          }}
        />
      ))}

      {/* ── Main: left panel + right waveform ───────────────────────────── */}
      <div style={{ display: 'flex', height: validStems.length * TRACK_H + 40 }}>

        {/* Left: controls */}
        <div style={{ width: LEFT_W, flexShrink: 0, borderRight: '1px solid #1f2937' }}>
          {/* Header: shows current time */}
          <div style={{ height: 40, background: '#111827', borderBottom: '1px solid #1f2937', display: 'flex', alignItems: 'center', paddingLeft: 12 }}>
            <span style={{ fontSize: 12, color: '#6b7280', fontVariantNumeric: 'tabular-nums' }}>{fmt(curTime)}</span>
          </div>

          {validStems.map(name => {
            const cfg      = STEM_CONFIG[name] ?? { label: name, icon: '🎵', color: '#3b82f6' }
            const effMuted = isEffMuted(name)
            return (
              <div key={name} style={{
                height: TRACK_H, display: 'flex', alignItems: 'center',
                borderLeft: `3px solid ${cfg.color}`,
                borderBottom: '1px solid #1f2937',
                background: '#111827',
              }}>
                <div style={{ flex: 1, padding: '8px 10px' }}>
                  {/* Name row */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 14 }}>{cfg.icon}</span>
                      <span style={{ fontSize: 13, fontWeight: 500, color: effMuted ? '#4b5563' : '#e5e7eb' }}>
                        {cfg.label}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {/* Solo */}
                      <Btn
                        active={soloed[name]}
                        activeColor="#eab308" activeText="#000"
                        onClick={() => setSoloed(s => ({ ...s, [name]: !s[name] }))}
                      >S</Btn>
                      {/* Mute */}
                      <Btn
                        active={muted[name]}
                        activeColor="#f97316" activeText="#fff"
                        onClick={() => setMuted(m => ({ ...m, [name]: !m[name] }))}
                      >M</Btn>
                      {/* Download */}
                      <Btn
                        active={false} activeColor="" activeText=""
                        onClick={() => handleDownload(name)}
                        disabled={downloading[name]}
                        title="WAV 다운로드"
                      >↓</Btn>
                    </div>
                  </div>
                  {/* Volume row */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input
                      type="range" min={0} max={1} step={0.01}
                      value={volumes[name] ?? 0.5}
                      onChange={e => changeVolume(name, Number(e.target.value))}
                      style={{ flex: 1, height: 2, accentColor: cfg.color, cursor: 'pointer' }}
                    />
                    <span style={{ fontSize: 11, color: '#6b7280', width: 26, textAlign: 'right' }}>
                      {Math.round((volumes[name] ?? 0.5) * 100)}
                    </span>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Right: scrollable waveform area */}
        <div ref={scrollRef} style={{ flex: 1, overflowX: 'auto', overflowY: 'hidden' }}>
          {/* Timeline ruler — clickable for seeking */}
          <div
            onClick={handleTimelineClick}
            style={{
              height: 40, width: CANVAS_W, position: 'relative',
              background: '#111827', borderBottom: '1px solid #1f2937',
              cursor: duration > 0 ? 'pointer' : 'default',
              userSelect: 'none',
            }}
          >
            <TimelineRuler duration={duration} width={CANVAS_W} curTime={curTime} />
          </div>

          {/* Waveform tracks */}
          {validStems.map(name => {
            const cfg = STEM_CONFIG[name] ?? { color: '#3b82f6' }
            return (
              <div key={name} style={{
                height: TRACK_H, width: CANVAS_W, position: 'relative',
                background: '#0d1117', borderBottom: '1px solid #1f2937',
              }}>
                <canvas
                  ref={el => { canvasRefs.current[name] = el }}
                  width={CANVAS_W} height={TRACK_H}
                  style={{ display: 'block', width: '100%', height: '100%', cursor: 'pointer' }}
                  onClick={handleCanvasClick}
                />
                {!wfReady[name] && (
                  <div style={{
                    position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                    pointerEvents: 'none',
                  }}>
                    <div style={{ display: 'flex', gap: 3 }}>
                      {[0,1,2,3,4].map(i => (
                        <div key={i} style={{
                          width: 3, background: cfg.color + '60', borderRadius: 2,
                          animation: `wfpulse 1s ${i * 0.15}s ease-in-out infinite alternate`,
                          height: 16 + Math.random() * 20,
                        }} />
                      ))}
                    </div>
                  </div>
                )}
                {isEffMuted(name) && (
                  <div style={{
                    position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    pointerEvents: 'none',
                  }}>
                    <span style={{ fontSize: 11, color: '#6b7280' }}>음소거</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Transport bar ────────────────────────────────────────────────────── */}
      <div style={{
        height: 64, background: '#111827', borderTop: '1px solid #1f2937',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px',
      }}>
        {/* Speed */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#6b7280' }}>재생속도</span>
          <input
            type="range" min={0} max={PLAYBACK_RATES.length - 1} step={1}
            value={rateIdx}
            onChange={e => changeRate(Number(e.target.value))}
            style={{ width: 72, accentColor: '#3b82f6', cursor: 'pointer' }}
          />
          <span style={{ fontSize: 12, color: '#60a5fa', width: 30 }}>{playbackRate}x</span>
        </div>

        {/* Transport buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <CircleBtn onClick={() => skipSec(-10)} title="-10초" size={36}>
            <span style={{ fontSize: 11 }}>⏪10</span>
          </CircleBtn>

          {/* Play / Pause (primary) */}
          <button
            onClick={isPlaying ? pauseAll : playAll}
            style={{
              width: 48, height: 48, borderRadius: '50%', border: 'none', cursor: 'pointer',
              background: '#3b82f6', color: '#fff', fontSize: 22,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 0 0 3px rgba(59,130,246,0.3)',
              transition: 'transform 0.1s',
            }}
            onMouseDown={e => (e.currentTarget.style.transform = 'scale(0.95)')}
            onMouseUp={e => (e.currentTarget.style.transform = 'scale(1)')}
          >
            {isPlaying ? '⏸' : '▶'}
          </button>

          <CircleBtn onClick={stopAll} title="처음으로" size={36}>⏹</CircleBtn>

          <CircleBtn onClick={() => skipSec(10)} title="+10초" size={36}>
            <span style={{ fontSize: 11 }}>10⏩</span>
          </CircleBtn>
        </div>

        {/* Auto scroll */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#6b7280' }}>오토 스크롤</span>
          <button
            onClick={() => setAutoScroll(v => !v)}
            style={{
              width: 40, height: 20, borderRadius: 10, border: 'none', cursor: 'pointer',
              background: autoScroll ? '#3b82f6' : '#374151', position: 'relative', transition: 'background 0.2s',
            }}
          >
            <div style={{
              width: 16, height: 16, borderRadius: '50%', background: '#fff',
              position: 'absolute', top: 2, left: autoScroll ? 22 : 2, transition: 'left 0.2s',
            }} />
          </button>
        </div>
      </div>

      <style>{`
        @keyframes wfpulse {
          from { opacity: 0.3; transform: scaleY(0.6); }
          to   { opacity: 0.8; transform: scaleY(1.2); }
        }
      `}</style>
    </div>
  )
}

// ── Timeline ruler ─────────────────────────────────────────────────────────────
function TimelineRuler({ duration, width, curTime }: { duration: number; width: number; curTime: number }) {
  const step  = duration < 30 ? 2 : duration < 120 ? 5 : duration < 300 ? 10 : 30
  const marks: number[] = []
  for (let t = 0; t <= duration; t += step) marks.push(t)

  return (
    <>
      {marks.map(t => {
        const left = duration > 0 ? `${(t / duration) * 100}%` : '0%'
        return (
          <div key={t} style={{ position: 'absolute', left, top: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div style={{ width: 1, height: 6, background: '#374151', marginTop: 0 }} />
            <span style={{ fontSize: 10, color: '#6b7280', whiteSpace: 'nowrap', marginTop: 2 }}>
              {`${Math.floor(t/60)}:${String(t%60).padStart(2,'0')}`}
            </span>
          </div>
        )
      })}
      {/* Current time tooltip */}
      {duration > 0 && (
        <div style={{
          position: 'absolute', bottom: 4,
          left: `${(curTime / duration) * 100}%`,
          transform: 'translateX(-50%)',
          fontSize: 11, color: '#93c5fd',
          pointerEvents: 'none', fontVariantNumeric: 'tabular-nums',
        }}>
          {fmt(curTime)}
        </div>
      )}
      {/* Playhead line */}
      {duration > 0 && (
        <div style={{
          position: 'absolute', top: 0, bottom: 0, width: 2, background: '#93c5fd',
          left: `${(curTime / duration) * 100}%`,
          pointerEvents: 'none',
        }} />
      )}
    </>
  )
}

// ── Small icon button ──────────────────────────────────────────────────────────
function Btn({ active, activeColor, activeText, onClick, disabled, title, children }: {
  active: boolean; activeColor: string; activeText: string;
  onClick: () => void; disabled?: boolean; title?: string; children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick} disabled={disabled} title={title}
      style={{
        width: 22, height: 22, borderRadius: 4, border: 'none', cursor: disabled ? 'not-allowed' : 'pointer',
        fontSize: 11, fontWeight: 700,
        background: active ? activeColor : '#374151',
        color: active ? activeText : '#9ca3af',
        opacity: disabled ? 0.4 : 1,
        transition: 'all 0.15s',
      }}
    >{children}</button>
  )
}

function CircleBtn({ onClick, title, size, children }: {
  onClick: () => void; title?: string; size: number; children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick} title={title}
      style={{
        width: size, height: size, borderRadius: '50%', border: '1px solid #374151',
        background: 'transparent', color: '#9ca3af', cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s',
      }}
      onMouseEnter={e => (e.currentTarget.style.background = '#1f2937')}
      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
    >{children}</button>
  )
}
