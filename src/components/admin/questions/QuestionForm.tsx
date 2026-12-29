'use client'

import React, { useRef, useState } from 'react'
import { Input, Textarea, Select } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { toast } from '@/components/ui/Toast'
import {
  OPTION_KEYS,
  normalizeAnswer,
  parseAnswerKeys,
  toggleAnswerOption,
  type AnswerOptionKey,
  type QuestionType,
} from '@/lib/answers'
import type { Category, Question } from '@/types/database'
import Image from 'next/image'

interface QuestionFormProps {
  categories: Category[]
  initial?: Partial<Question>
  onSave: (data: QuestionPayload) => Promise<void>
  onCancel: () => void
  saving: boolean
}

export interface QuestionPayload {
  category_id: string
  grade: number
  difficulty: 'easy' | 'medium' | 'hard'
  question_type: QuestionType
  question: string
  image_url: string | null
  option_a: string
  option_b: string
  option_c: string
  option_d: string
  correct_answer: string
  explanation: string
}

const DIFFICULTY_OPTIONS = [
  { value: 'easy', label: 'Mudah' },
  { value: 'medium', label: 'Sedang' },
  { value: 'hard', label: 'Sulit' },
]

const QUESTION_TYPE_OPTIONS = [
  { value: 'single', label: 'Pilihan Ganda Tunggal (1 jawaban benar)' },
  { value: 'multiple', label: 'Pilihan Ganda Kompleks (lebih dari 1 jawaban benar)' },
]

const ANSWER_OPTIONS = [
  { value: 'A', label: 'A' },
  { value: 'B', label: 'B' },
  { value: 'C', label: 'C' },
  { value: 'D', label: 'D' },
]

export function QuestionForm({ categories, initial, onSave, onCancel, saving }: QuestionFormProps) {
  const [form, setForm] = useState({
    category_id: initial?.category_id ?? '',
    grade: initial?.grade?.toString() ?? '',
    difficulty: initial?.difficulty ?? 'medium',
    question_type: (initial?.question_type ?? 'single') as QuestionType,
    question: initial?.question ?? '',
    image_url: initial?.image_url ?? '',
    option_a: initial?.option_a ?? '',
    option_b: initial?.option_b ?? '',
    option_c: initial?.option_c ?? '',
    option_d: initial?.option_d ?? '',
    correct_answer: normalizeAnswer(initial?.correct_answer) ?? 'A',
    explanation: initial?.explanation ?? '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [imageError, setImageError] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [dragOverImage, setDragOverImage] = useState(false)
  const imageInputRef = useRef<HTMLInputElement>(null)

  const set = (field: string, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    if (errors[field]) setErrors((prev) => { const e = { ...prev }; delete e[field]; return e })
  }

  function handleQuestionTypeChange(nextType: QuestionType) {
    const currentKeys = parseAnswerKeys(form.correct_answer)
    setForm((prev) => ({
      ...prev,
      question_type: nextType,
      correct_answer:
        nextType === 'single'
          ? currentKeys[0] ?? 'A'
          : normalizeAnswer(currentKeys) ?? '',
    }))
    if (errors.correct_answer) {
      setErrors((prev) => { const e = { ...prev }; delete e.correct_answer; return e })
    }
  }

  function handleToggleCorrectOption(key: AnswerOptionKey) {
    const next = toggleAnswerOption(form.correct_answer, key) ?? ''
    set('correct_answer', next)
  }

  async function handleImageFileUpload(file: File) {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    if (!allowed.includes(file.type)) {
      toast.error('Format gambar tidak didukung. Gunakan JPG, PNG, WEBP, atau GIF.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Ukuran file terlalu besar. Maksimal 5 MB.')
      return
    }

    setUploadingImage(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await fetch('/api/admin/upload-image', {
        method: 'POST',
        body: formData,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal mengunggah gambar')
        return
      }
      set('image_url', data.url)
      setImageError(false)
      toast.success('Gambar berhasil diunggah')
    } catch {
      toast.error('Koneksi bermasalah saat mengunggah gambar')
    } finally {
      setUploadingImage(false)
      if (imageInputRef.current) imageInputRef.current.value = ''
    }
  }

  function validate(): boolean {
    const e: Record<string, string> = {}
    if (!form.category_id) e.category_id = 'Pilih kategori'
    if (!form.grade) e.grade = 'Kelas wajib diisi'
    if (!form.question.trim()) e.question = 'Pertanyaan wajib diisi'
    if (!form.option_a.trim()) e.option_a = 'Opsi A wajib diisi'
    if (!form.option_b.trim()) e.option_b = 'Opsi B wajib diisi'
    if (!form.option_c.trim()) e.option_c = 'Opsi C wajib diisi'
    if (!form.option_d.trim()) e.option_d = 'Opsi D wajib diisi'

    const selectedKeys = parseAnswerKeys(form.correct_answer)
    if (form.question_type === 'single') {
      if (selectedKeys.length !== 1) e.correct_answer = 'Pilih tepat 1 jawaban benar'
    } else if (selectedKeys.length < 2) {
      e.correct_answer = 'Pilih minimal 2 jawaban benar untuk pilihan ganda kompleks'
    }

    if (!form.explanation.trim()) e.explanation = 'Penjelasan wajib diisi'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!validate()) return
    const selectedKeys = parseAnswerKeys(form.correct_answer)
    await onSave({
      category_id: form.category_id,
      grade: parseInt(form.grade),
      difficulty: form.difficulty as 'easy' | 'medium' | 'hard',
      question_type: form.question_type,
      question: form.question.trim(),
      image_url: form.image_url.trim() || null,
      option_a: form.option_a.trim(),
      option_b: form.option_b.trim(),
      option_c: form.option_c.trim(),
      option_d: form.option_d.trim(),
      correct_answer:
        form.question_type === 'single' ? selectedKeys[0] : selectedKeys.join(','),
      explanation: form.explanation.trim(),
    })
  }

  const gradeOptions = Array.from({ length: 13 }, (_, i) => ({
    value: String(i + 1),
    label: `Kelas ${i + 1}`,
  }))

  const selectedCorrectKeys = parseAnswerKeys(form.correct_answer)

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="sm:col-span-2">
          <Select
            label="Kategori"
            value={form.category_id}
            onChange={(e) => set('category_id', e.target.value)}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
            placeholder="Pilih kategori"
            error={errors.category_id}
            required
          />
        </div>
        <Select
          label="Kelas"
          value={form.grade}
          onChange={(e) => set('grade', e.target.value)}
          options={gradeOptions}
          placeholder="Pilih kelas"
          error={errors.grade}
          required
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Select
          label="Tipe Soal"
          value={form.question_type}
          onChange={(e) => handleQuestionTypeChange(e.target.value as QuestionType)}
          options={QUESTION_TYPE_OPTIONS}
          required
        />
        <Select
          label="Tingkat Kesulitan"
          value={form.difficulty}
          onChange={(e) => set('difficulty', e.target.value)}
          options={DIFFICULTY_OPTIONS}
          required
        />
      </div>

      <Textarea
        label="Pertanyaan"
        value={form.question}
        onChange={(e) => set('question', e.target.value)}
        placeholder="Tulis pertanyaan di sini..."
        error={errors.question}
        required
        rows={3}
      />

      <div className="space-y-3">
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
          Gambar Soal (opsional)
        </label>

        {/* Upload file zone */}
        <div
          onClick={() => !uploadingImage && imageInputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragOverImage(true) }}
          onDragLeave={() => setDragOverImage(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOverImage(false)
            const file = e.dataTransfer.files?.[0]
            if (file && !uploadingImage) handleImageFileUpload(file)
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && !uploadingImage && imageInputRef.current?.click()}
          className={`flex flex-col sm:flex-row items-center justify-center gap-3 p-4 rounded-lg border-2 border-dashed transition-colors ${
            uploadingImage
              ? 'border-primary-300 bg-primary-50/50 dark:bg-primary-950/30 cursor-wait'
              : dragOverImage
              ? 'border-primary-500 bg-primary-50 dark:bg-primary-950/40 cursor-pointer'
              : 'border-gray-300 dark:border-gray-700 hover:border-primary-400 hover:bg-gray-50 dark:hover:bg-gray-800/50 cursor-pointer'
          }`}
        >
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) handleImageFileUpload(file)
            }}
          />
          {uploadingImage ? (
            <span className="text-sm font-medium text-primary-700 dark:text-primary-300">
              Mengunggah gambar...
            </span>
          ) : (
            <>
              <svg className="w-6 h-6 text-gray-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                  d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
              <div className="text-center sm:text-left">
                <p className="text-sm font-medium text-gray-700 dark:text-gray-200">
                  Klik atau seret file gambar ke sini
                </p>
                <p className="text-xs text-gray-400 dark:text-gray-500">
                  JPG, PNG, WEBP, GIF (maks. 5 MB)
                </p>
              </div>
            </>
          )}
        </div>

        {/* Or paste URL */}
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Input
              label="Atau tempel URL Gambar"
              value={form.image_url}
              onChange={(e) => { set('image_url', e.target.value); setImageError(false) }}
              placeholder="https://example.com/gambar.jpg"
            />
          </div>
          {form.image_url && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => { set('image_url', ''); setImageError(false) }}
              className="mb-0.5 text-red-600 border-red-200 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/40"
            >
              Hapus
            </Button>
          )}
        </div>

        {form.image_url && !imageError && (
          <div className="relative h-36 w-full rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800">
            <Image
              src={form.image_url}
              alt="Pratinjau gambar"
              fill
              className="object-contain"
              onError={() => setImageError(true)}
              unoptimized
            />
          </div>
        )}
        {form.image_url && imageError && (
          <p className="text-xs text-red-500">Gagal memuat gambar. Periksa URL atau unggah ulang file.</p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input label="Opsi A" value={form.option_a} onChange={(e) => set('option_a', e.target.value)} error={errors.option_a} required />
        <Input label="Opsi B" value={form.option_b} onChange={(e) => set('option_b', e.target.value)} error={errors.option_b} required />
        <Input label="Opsi C" value={form.option_c} onChange={(e) => set('option_c', e.target.value)} error={errors.option_c} required />
        <Input label="Opsi D" value={form.option_d} onChange={(e) => set('option_d', e.target.value)} error={errors.option_d} required />
      </div>

      {form.question_type === 'single' ? (
        <Select
          label="Jawaban Benar"
          value={selectedCorrectKeys[0] ?? 'A'}
          onChange={(e) => set('correct_answer', e.target.value)}
          options={ANSWER_OPTIONS}
          error={errors.correct_answer}
          required
        />
      ) : (
        <div className="space-y-2">
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
            Jawaban Benar (pilih minimal 2) <span className="text-red-500">*</span>
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {OPTION_KEYS.map((key) => {
              const checked = selectedCorrectKeys.includes(key)
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleToggleCorrectOption(key)}
                  aria-pressed={checked}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border-2 text-sm font-semibold transition-colors ${
                    checked
                      ? 'border-green-500 bg-green-50 dark:bg-green-950/50 text-green-700 dark:text-green-300'
                      : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:border-green-300'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center text-xs ${
                      checked
                        ? 'border-green-600 bg-green-600 text-white'
                        : 'border-gray-300 dark:border-gray-600'
                    }`}
                  >
                    {checked ? '✓' : ''}
                  </span>
                  Opsi {key}
                </button>
              )
            })}
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Penilaian parsial aktif: poin = max(0, (benar dipilih − salah dipilih) / jumlah kunci benar).
            {selectedCorrectKeys.length > 0 && (
              <> Terpilih: <strong className="text-gray-700 dark:text-gray-200">{selectedCorrectKeys.join(', ')}</strong>.</>
            )}
          </p>
          {errors.correct_answer && (
            <p className="text-xs text-red-500">{errors.correct_answer}</p>
          )}
        </div>
      )}

      <Textarea
        label="Penjelasan"
        value={form.explanation}
        onChange={(e) => set('explanation', e.target.value)}
        placeholder="Jelaskan mengapa jawaban ini benar..."
        error={errors.explanation}
        required
        rows={3}
      />

      <div className="flex justify-end gap-3 pt-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving || uploadingImage}>
          Batal
        </Button>
        <Button type="submit" loading={saving} disabled={uploadingImage}>
          {initial?.id ? 'Simpan Perubahan' : 'Tambah Soal'}
        </Button>
      </div>
    </form>
  )
}
