import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

const BUCKET_NAME = 'question-images'
const MAX_FILE_SIZE = 5 * 1024 * 1024 // 5 MB
const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

export async function POST(req: NextRequest) {
  try {
    // 1. Verify authenticated user
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json({ error: 'Tidak terautentikasi. Silakan login kembali.' }, { status: 401 })
    }

    // 2. Verify admin role
    const adminClient = createAdminClient()
    const { data: profile } = await adminClient
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (!profile || !['admin', 'super_admin'].includes((profile as any).role)) {
      return NextResponse.json({ error: 'Akses ditolak. Hanya admin yang dapat mengunggah gambar.' }, { status: 403 })
    }

    // 3. Parse & validate uploaded file
    const formData = await req.formData()
    const file = formData.get('file')

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'File gambar tidak ditemukan.' }, { status: 400 })
    }

    const ext = ALLOWED_TYPES[file.type]
    if (!ext) {
      return NextResponse.json(
        { error: 'Format file tidak didukung. Gunakan JPG, PNG, WEBP, atau GIF.' },
        { status: 400 }
      )
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: 'Ukuran file terlalu besar. Maksimal 5 MB.' },
        { status: 400 }
      )
    }

    // 4. Ensure bucket exists (idempotent)
    const { data: existingBuckets } = await adminClient.storage.listBuckets()
    const bucketExists = existingBuckets?.some((b) => b.name === BUCKET_NAME)

    if (!bucketExists) {
      const { error: createBucketError } = await adminClient.storage.createBucket(BUCKET_NAME, {
        public: true,
        fileSizeLimit: MAX_FILE_SIZE,
        allowedMimeTypes: Object.keys(ALLOWED_TYPES),
      })
      if (createBucketError && !createBucketError.message.toLowerCase().includes('already exists')) {
        return NextResponse.json(
          { error: `Gagal menyiapkan penyimpanan gambar: ${createBucketError.message}` },
          { status: 500 }
        )
      }
    }

    // 5. Upload file to Supabase Storage
    const arrayBuffer = await file.arrayBuffer()
    const filePath = `questions/${Date.now()}-${crypto.randomUUID()}.${ext}`

    const { error: uploadError } = await adminClient.storage
      .from(BUCKET_NAME)
      .upload(filePath, Buffer.from(arrayBuffer), {
        contentType: file.type,
        upsert: false,
      })

    if (uploadError) {
      return NextResponse.json(
        { error: `Gagal mengunggah gambar: ${uploadError.message}` },
        { status: 500 }
      )
    }

    const { data: urlData } = adminClient.storage.from(BUCKET_NAME).getPublicUrl(filePath)

    return NextResponse.json({
      url: urlData.publicUrl,
      path: filePath,
    })
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message ?? 'Terjadi kesalahan saat mengunggah gambar.' },
      { status: 500 }
    )
  }
}
