// POST /api/groups — { slug, name, remove? } make an empty group in a project's sidebar (New group), or take one
// away. Saved in the registry under emptyGroups[slug]; a page moved or written into the group makes it an ordinary
// group, and its name leaves that list. Admin only; demo projects cannot be edited.
import { buildIndex, readRegistry, writeRegistry } from '../../../lib/content.mjs'
import { j, guardOwner } from '../../../lib/api.mjs'

const LIMIT = 200

export async function POST(req) {
  const denied = guardOwner(req)
  if (denied) return denied
  const { slug, name: raw, remove } = await req.json().catch(() => ({}))
  if (typeof slug !== 'string' || !slug || typeof raw !== 'string') return j({ error: 'A slug and a name are required.' }, 400)
  const name = raw.replace(/\s+/g, ' ').trim()
  if (!name) return j({ error: 'A group name is required.' }, 400)
  if (name.length > LIMIT) return j({ error: `The name can have at most ${LIMIT} characters.` }, 400)
  if (name.includes('\\')) return j({ error: "The name can't contain a backslash (\\)." }, 400)

  const project = buildIndex().projects.find((p) => p.slug === slug)
  if (!project) return j({ error: 'Project not found: ' + slug }, 404)
  if (project.demo) return j({ error: 'Demo projects cannot be edited.' }, 400)
  const used = new Set(project.docs.map((d) => d.group).filter(Boolean))
  if (!remove) {
    if (used.has(name) || project.emptyGroups?.includes(name)) return j({ error: `There is already a group named “${name}”.` }, 409)
    if (project.archived?.groups?.includes(name)) return j({ error: `“${name}” is an archived group. Unarchive it instead.` }, 409)
  }

  const reg = readRegistry()
  const all = { ...(reg.emptyGroups || {}) }
  // Names a page has by now are dropped along the way.
  const names = (Array.isArray(all[slug]) ? all[slug] : []).filter((item) => typeof item === 'string' && item !== name && !used.has(item))
  if (!remove) names.push(name)
  if (names.length) all[slug] = names
  else delete all[slug]
  if (Object.keys(all).length) reg.emptyGroups = all
  else delete reg.emptyGroups
  writeRegistry(reg)
  return j({ ok: true, name })
}
