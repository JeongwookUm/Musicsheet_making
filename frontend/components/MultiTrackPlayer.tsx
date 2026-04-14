'use client'

import { useRef, useState, useCallback } from 'react'
import { Stem, assetUrl } from '@/lib/api'

const STEM_LABELS: Record<string, string> = {
  vocals: '보컬',
  drums: '드럼',
  bass: '베이스',
  guitar: '기타',
  piano: '피아노',
  other: '기타 악기',
}

interface Props {
  stems: Record<string, Stem>
  stemOrder: string[]
}

async function downloadWav(url: string, name: string) {
  const res = await fetch(url)
  const blob = await res.blob()
  const objUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = objUrl
  a.download = `${name}.wav`
  a.click()
  URL.revokeObjectURL(objUrl)
}

export default function MultiTrackPlayer({ stems, stemOrder }: Props) {
  const audioRefs = useRef<Record<string, HTMLAudioElement | null>>({})
  const [playing, setPlaying] = useState<Record<string, boolean>>({})
  const [volumes, setVolumes] = useState<Record<string, number>>(
    () => Object.fromEntries(stemOrder.map((k) => [k, 1]))
  )
  const [allPlaying, setAllPlaying] = useState(false)
  const [downloading, setDownloading] = useState<Record<string, boolean>>({})

  const validStems = stemOrder.filter((k) => k in stems && stems[k].audio)

  const playAll = useCallback(() => {
    validStems.forEach((k) => {
      const audio = audioRefs.current[k]
      if (audio) {
        audio.currentTime = 0
        audio.play()
      }
    })
    setPlaying(Object.fromEntries(validStems.map((k) => [k, true])))
    setAllPlaying(true)
  }, [validStems])

  const pauseAll = useCallback(() => {
    validStems.forEach((k) => audioRefs.current[k]?.pause())
    setPlaying(Object.fromEntries(validStems.map((k) => [k, false])))
    setAllPlaying(false)
  }, [validStems])

  const toggleStem = (name: string) => {
    const audio = audioRefs.current[name]
    if (!audio) return
    if (playing[name]) {
      audio.pause()
      setPlaying((p) => ({ ...p, [name]: false }))
    } else {
      audio.play()
      setPlaying((p) => ({ ...p, [name]: true }))
    }
  }

  const setVolume = (name: string, vol: number) => {
    const audio = audioRefs.current[name]
    if (audio) audio.volume = vol
    setVolumes((v) => ({ ...v, [name]: vol }))
  }

  const handleDownload = async (name: string, url: string) => {
    setDownloading((d) => ({ ...d, [name]: true }))
    try {
      await downloadWav(url, name)
    } finally {
      setDownloading((d) => ({ ...d, [name]: false }))
    }
  }

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
      {/* Hidden audio elements for all stems */}
      {validStems.map((name) => (
        <audio
          key={name}
          ref={(el) => { audioRefs.current[name] = el }}
          src={assetUrl(stems[name].audio!)}
          onEnded={() => {
            setPlaying((p) => ({ ...p, [name]: false }))
            setAllPlaying(false)
          }}
        />
      ))}

      {/* Play All */}
      <div className="flex items-center gap-4 mb-5">
        <button
          onClick={allPlaying ? pauseAll : playAll}
          className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 px-5 py-2.5 rounded-lg font-medium transition-colors"
        >
          {allPlaying ? '⏸ 전체 정지' : '▶ 전체 재생'}
        </button>
        <span className="text-gray-500 text-sm">모든 악기를 동시에 재생</span>
      </div>

      {/* Per-stem controls */}
      <div className="space-y-3">
        {validStems.map((name) => (
          <div key={name} className="flex items-center gap-3">
            {/* Play/Pause */}
            <button
              onClick={() => toggleStem(name)}
              className="w-8 h-8 flex items-center justify-center bg-gray-800 hover:bg-gray-700 rounded-lg transition-colors flex-shrink-0 text-sm"
              title={playing[name] ? '정지' : '재생'}
            >
              {playing[name] ? '⏸' : '▶'}
            </button>

            {/* Stem label */}
            <span className="w-20 text-sm text-gray-300 flex-shrink-0">
              {STEM_LABELS[name] ?? name}
            </span>

            {/* Volume slider */}
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volumes[name] ?? 1}
              onChange={(e) => setVolume(name, Number(e.target.value))}
              className="flex-1 h-1 accent-blue-500 cursor-pointer"
              title="음량"
            />

            {/* Volume % */}
            <span className="text-xs text-gray-500 w-8 text-right flex-shrink-0">
              {Math.round((volumes[name] ?? 1) * 100)}%
            </span>

            {/* WAV download */}
            <button
              onClick={() => handleDownload(name, assetUrl(stems[name].audio!))}
              disabled={downloading[name]}
              className="text-xs bg-gray-800 hover:bg-gray-700 disabled:opacity-50 px-3 py-1.5 rounded-lg transition-colors flex-shrink-0"
            >
              {downloading[name] ? '...' : 'WAV'}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
