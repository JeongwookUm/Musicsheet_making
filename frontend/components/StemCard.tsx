'use client'

import { useState } from 'react'
import { Stem, assetUrl } from '@/lib/api'
import dynamic from 'next/dynamic'

const SheetMusicViewer = dynamic(() => import('./SheetMusicViewer'), { ssr: false })

const STEM_LABELS: Record<string, string> = {
  vocals: '보컬',
  drums: '드럼',
  bass: '베이스',
  guitar: '기타',
  piano: '피아노',
  other: '기타 악기',
}

export default function StemCard({ name, stem }: { name: string; stem: Stem }) {
  const [showSheet, setShowSheet] = useState(false)
  const label = STEM_LABELS[name] ?? name
  const sheetLabel = name === 'guitar' || name === 'bass' ? '타브악보'
    : name === 'drums' ? '드럼악보'
    : '악보'

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold">{label}</h3>
        <div className="flex gap-2">
          {stem.midi && (
            <a
              href={assetUrl(stem.midi)}
              download
              className="text-xs bg-gray-800 hover:bg-gray-700 px-3 py-1.5 rounded-lg transition-colors"
            >
              MIDI
            </a>
          )}
          {stem.musicxml && (
            <a
              href={assetUrl(stem.musicxml)}
              download
              className="text-xs bg-gray-800 hover:bg-gray-700 px-3 py-1.5 rounded-lg transition-colors"
            >
              MusicXML
            </a>
          )}
        </div>
      </div>

      {/* Sheet music toggle */}
      {stem.musicxml ? (
        <>
          <button
            onClick={() => setShowSheet((v) => !v)}
            className="text-sm text-blue-400 hover:text-blue-300 transition-colors"
          >
            {showSheet ? `${sheetLabel} 숨기기` : `${sheetLabel} 보기`}
          </button>
          {showSheet && (
            <div className="mt-4">
              <SheetMusicViewer url={assetUrl(stem.musicxml)} />
            </div>
          )}
        </>
      ) : (
        <p className="text-gray-600 text-sm">악보 생성 실패</p>
      )}
    </div>
  )
}
