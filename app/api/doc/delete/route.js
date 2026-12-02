// POST /api/doc/delete — { slug, doc } delete a page (the menu of its row in the reader's sidebar).
// The .mdx is moved, not erased, to <content root>/.trash/<slug>/<doc>-<time>.mdx, so a mistake can be undone by
// moving it back. Media in public/ is left alone. Admin only; demo projects cannot be edited.
import fs from 'node:fs'
import path from 'node:path'
import { buildIndex, docPath } from '../../../../lib/content.mjs'
import { ROOT } from '../../../../lib/paths.mjs'
import { j, guardOwner } from '../../../../lib/api.mjs'

export async function POST(req) {
  const denied = guardOwner(req)
  if (denied) return denied
  const { slug, doc } = await req.json().catch(() => ({}))
  if (typeof slug !== 'string' || !slug || typeof doc !== 'string' || !doc) return j({ error: 'A slug and a doc are required.' }, 400)

  const project = buildIndex().projects.find((p) => p.slug === slug)
  if (!project) return j({ error: 'Project not found: ' + slug }, 404)
  if (project.demo) return j({ error: 'Demo projects cannot be edited.' }, 400)
  const file = project.docs.some((d) => d.slug === doc) && docPath(slug, doc)
  if (!file) return j({ error: 'Document not found: ' + doc }, 404)

  const dir = path.join(ROOT, '.trash', slug)
  const to = path.join(dir, `${doc}-${new Date().toISOString().replace(/[:.]/g, '-')}.mdx`)
  try {
    fs.mkdirSync(dir, { recursive: true })
    try { fs.renameSync(file, to) } catch (e) {
      if (e.code !== 'EXDEV') throw e
      // A registered folder on another disk: copy, then remove.
      fs.copyFileSync(file, to)
      fs.unlinkSync(file)
    }
  } catch (e) { return j({ error: 'Could not delete the page: ' + (e.code || e.message) }, 500) }
  return j({ ok: true, trashed: path.relative(ROOT, to) })
}
