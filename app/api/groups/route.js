// POST /api/groups — { slug, name, remove? } make an empty group in a project's sidebar (New group), or take one
// away. Saved in the registry under emptyGroups[slug]; a page moved or written into the group makes it an ordinary
// group, and its name leaves that list. { slug, name, to } renames the group `name`: the group literal of each of its
// pages is rewritten (lib/content.mjs setDocMeta), and so is the name wherever the registry keeps it (group order,
// page order, archived groups, empty groups). Admin only; demo projects cannot be edited.
import fs from 'node:fs'
import { buildIndex, docPath, setDocMeta, readRegistry, writeRegistry } from '../../../lib/content.mjs'
import { j, guardOwner } from '../../../lib/api.mjs'

const LIMIT = 200

// One line of text, as a group's name — or { error }.
const clean = (raw) => {
  const name = raw.replace(/\s+/g, ' ').trim()
  if (!name) return { error: 'A group name is required.' }
  if (name.length > LIMIT) return { error: `The name can have at most ${LIMIT} characters.` }
  if (name.includes('\\')) return { error: "The name can't contain a backslash (\\)." }
  return { name }
}

export async function POST(req) {
  const denied = guardOwner(req)
  if (denied) return denied
  const { slug, name: raw, remove, to: rawTo } = await req.json().catch(() => ({}))
  if (typeof slug !== 'string' || !slug || typeof raw !== 'string') return j({ error: 'A slug and a name are required.' }, 400)
  if (rawTo !== undefined && typeof rawTo !== 'string') return j({ error: 'The new name must be text.' }, 400)
  const { name, error } = clean(raw)
  if (error) return j({ error }, 400)

  const project = buildIndex().projects.find((p) => p.slug === slug)
  if (!project) return j({ error: 'Project not found: ' + slug }, 404)
  if (project.demo) return j({ error: 'Demo projects cannot be edited.' }, 400)
  const used = new Set(project.docs.map((d) => d.group).filter(Boolean))
  const taken = (other) => used.has(other) || project.emptyGroups?.includes(other) || project.archived?.groups?.includes(other)

  if (rawTo !== undefined) return rename(project, name, rawTo, taken)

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

const rename = (project, name, rawTo, taken) => {
  const { slug } = project
  const { name: to, error } = clean(rawTo)
  if (error) return j({ error }, 400)
  if (to === name) return j({ ok: true, name })
  if (!taken(name)) return j({ error: `There is no group named “${name}”.` }, 404)
  if (taken(to)) return j({ error: `There is already a group named “${to}”.` }, 409)

  // Every page is checked before any is written, so a page that sets its group in code leaves the group whole.
  const writes = []
  for (const d of project.docs.filter((d) => d.group === name)) {
    const file = docPath(slug, d.slug)
    let src
    try { src = fs.readFileSync(file, 'utf8') } catch { return j({ error: 'Document not found: ' + d.slug }, 404) }
    const next = setDocMeta(src, { group: to })
    if (next.error) return j({ error: `${d.title}: ${next.error}` }, 422)
    writes.push([file, next.src])
  }
  try { for (const [file, src] of writes) fs.writeFileSync(file, src) }
  catch (e) { return j({ error: 'Could not save the group: ' + (e.code || e.message) }, 500) }

  const reg = readRegistry()
  const swap = (item) => item === name ? to : item
  if (Array.isArray(reg.groupOrder?.[slug])) reg.groupOrder[slug] = reg.groupOrder[slug].map(swap)
  const pages = reg.pageOrder?.[slug]
  if (pages && typeof pages === 'object' && name in pages) {
    pages[to] = pages[name]
    delete pages[name]
  }
  if (Array.isArray(reg.archived?.[slug]?.groups)) reg.archived[slug].groups = reg.archived[slug].groups.map(swap)
  if (Array.isArray(reg.emptyGroups?.[slug])) reg.emptyGroups[slug] = reg.emptyGroups[slug].map(swap)
  writeRegistry(reg)
  return j({ ok: true, name: to })
}
