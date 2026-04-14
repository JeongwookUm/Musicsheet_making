'use client'

import { useState, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createJob } from '@/lib/api'

const ACCEPTED = '.mp3,.wav,.flac,.m4a,.ogg,.aac'

export default function HomePage() {
  const router = useRouter()
  const [dragging, setDragging] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFile = (f: File) => setFile(f)

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const f = e.dataTransfer.files[0]
    if (f) handleFile(f)
  }, [])

  const submit = async () => {
    setError('')
    if (!file && !url.trim()) {
      setError('파일을 선택하거나 URL을 입력해주세요')
      return
    }
    setUploading(true)
    try {
      const fd = new FormData()
      if (file) fd.append('file', file)
      else fd.append('url', url.trim())
      const { job_id } = await createJob(fd)
      router.push(`/job/${job_id}`)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : '업로드 실패')
      setUploading(false)
    }
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-8">
      <div className="w-full max-w-xl">
        <div className="text-center mb-10">
          <h1 className="text-4xl font-bold mb-2">Music Transcriber</h1>
          <p className="text-gray-400">음악을 악기별로 분리하고 악보를 생성합니다</p>
        </div>

        {/* Drop zone */}
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={[
            'border-2 border-dashed rounded-xl p-12 text-center cursor-pointer transition-colors',
            dragging ? 'border-blue-400 bg-blue-950/30' : 'border-gray-700 hover:border-gray-500',
            file ? 'border-green-500 bg-green-950/20' : '',
          ].join(' ')}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED}
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f) }}
          />
          {file ? (
            <>
              <p className="text-green-400 font-medium">{file.name}</p>
              <p className="text-gray-500 text-sm mt-1">{(file.size / 1024 / 1024).toFixed(1)} MB</p>
              <button
                onClick={(e) => { e.stopPropagation(); setFile(null) }}
                className="mt-2 text-xs text-gray-600 hover:text-gray-400"
              >
                취소
              </button>
            </>
          ) : (
            <>
              <p className="text-gray-300">파일을 드래그하거나 클릭하여 선택</p>
              <p className="text-gray-600 text-sm mt-1">MP3, WAV, FLAC, M4A, OGG, AAC</p>
            </>
          )}
        </div>

        <div className="flex items-center gap-4 my-4">
          <hr className="flex-1 border-gray-800" />
          <span className="text-gray-600 text-sm">또는</span>
          <hr className="flex-1 border-gray-800" />
        </div>

        {/* URL input */}
        <input
          type="text"
          placeholder="YouTube URL 입력..."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={!!file}
          className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-3
            placeholder-gray-600 focus:outline-none focus:border-blue-500
            disabled:opacity-40 disabled:cursor-not-allowed"
        />

        {error && <p className="text-red-400 text-sm mt-3">{error}</p>}

        <button
          onClick={submit}
          disabled={uploading || (!file && !url.trim())}
          className="mt-4 w-full bg-blue-600 hover:bg-blue-500
            disabled:bg-gray-800 disabled:text-gray-600 disabled:cursor-not-allowed
            font-semibold py-3 rounded-lg transition-colors"
        >
          {uploading ? '업로드 중...' : '악보 생성 시작'}
        </button>

        <p className="text-center text-gray-700 text-xs mt-6">
          처리 시간은 파일 길이에 따라 수 분이 소요될 수 있습니다
        </p>
      </div>
    </main>
  )
}
