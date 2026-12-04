export type Medium = 'music' | 'movies'
export type Position = [number, number, number]
export type Category = 'atmosphere' | 'discovery'
export interface Judgment {
  author?: 'user'
  category: Category
  rank: number
  explanation: string
  model?: string
  batch?: string
}
export interface Edge {
  to: string
  weight: number
  votes?: number
  kind?: 'observed' | 'inferred' | 'curated' | 'community'
  shared?: number
  cosine?: number
  judgments?: Judgment[]
  source?: string
  distance?: number
  comparisons?: number
}
export interface FilmDetails {
  format: 'Film' | 'Television series' | 'Event series'
  credits: string[]
  languages: string[]
  countries: string[]
  description?: string
  ratingRegion?: 'US' | 'UK' | 'DE'
  imdb?: string
  thumbnail?: string
  posterCredit?: string
  commonsFile?: string
  poster?: boolean
  originalTitle?: string
  runtime?: number
  rating?: string
}
export interface AtlasNode {
  diameter?: number
  isrc?: string
  film?: FilmDetails
  id: string
  title: string
  creator: string
  placement?: 'albumCredit' | 'artistCredit' | 'openSpace' | 'alphabeticalIndex'
  curated?: boolean
  abstentions?: Partial<Record<Category, string>>
  album?: string
  year: number | null
  group: number
  tags?: string[]
  comparisonActivity?: number
  popularity: number | null
  position: Position
  search: string
  edges: Edge[]
}
export interface Graph {
  version: 1
  medium: Medium
  source: 'synthetic' | 'magnatagatune' | 'apple-private' | 'curated-cinema' | 'local-cinema' | 'curated-music' | 'expanded-cinema'
  provenance?: {
    mode?: 'observed' | 'hybrid' | 'curated'
    completed?: number
    dataset: string
    version: string
    license: string
    layout: string
  }
  groups: { name: string; color: string }[]
  nodes: AtlasNode[]
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function string(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}
function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function filmDetails(f: unknown, local: boolean): FilmDetails {
  const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(string)
  if (!record(f) || (f.format !== 'Film' && f.format !== 'Television series' && f.format !== 'Event series') ||
      !texts(f.credits) || !f.credits.length || !texts(f.languages) || !f.languages.length ||
      !texts(f.countries) || (!(local && f.description === undefined) && !string(f.description)) ||
      (f.ratingRegion !== undefined && (!local || !['US','UK','DE'].includes(String(f.ratingRegion)))) ||
      (f.imdb !== undefined && (!local || !string(f.imdb) || !/^tt\d{7,10}$/.test(f.imdb))) ||
      (f.thumbnail !== undefined && (!local || !string(f.thumbnail) || f.thumbnail.length > 400000 ||
        !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(f.thumbnail) || !string(f.commonsFile) || !string(f.posterCredit))) ||
      (f.poster !== undefined && typeof f.poster !== 'boolean') ||
      (f.originalTitle !== undefined && !string(f.originalTitle)) ||
      (f.rating !== undefined && !string(f.rating)) ||
      (f.runtime !== undefined && (!integer(f.runtime) || f.runtime <= 0))) throw new Error('Invalid film metadata')
  return { format: f.format, credits: f.credits, languages: f.languages, countries: f.countries,
    thumbnail: f.thumbnail as string | undefined, commonsFile: f.commonsFile as string | undefined,
    posterCredit: f.posterCredit as string | undefined, description: f.description as string | undefined, imdb: f.imdb as string | undefined,
    ratingRegion: f.ratingRegion as FilmDetails['ratingRegion'], poster: f.poster, originalTitle: f.originalTitle, rating: f.rating, runtime: f.runtime }
}

function musicalText(value: unknown): value is string {
  return string(value) && value.length <= 500 &&
    !/\d\s*(?:%|percent\b)|\b(?:listeners|fans|users) (?:also |often )?(?:voted|rated|streamed|listen to both)|\b(?:I|we) (?:listened to|measured|analy[sz]ed the audio)/i.test(value)
}

function editorialJudgments(value: unknown, ranks: Record<Category, number[]>, published = false): Judgment[] {
  if (!Array.isArray(value) || !value.length || value.length > 2) throw new Error('Invalid curated edge')
  const categories = new Set<Category>()
  return value.map((j: unknown): Judgment => {
    if (
      !record(j) || (j.category !== 'atmosphere' && j.category !== 'discovery') ||
      Object.keys(j).some(k => !['category', 'rank', 'explanation', 'model', 'batch', 'author'].includes(k)) ||
      categories.has(j.category) || !integer(j.rank) || j.rank < 1 ||
      (j.author !== undefined && (j.author !== 'user' || j.model !== 'You')) ||
      !string(j.explanation) || j.explanation.length > 500 ||
      (j.author !== 'user' && !musicalText(j.explanation)) ||
      (published ? ('model' in j || 'batch' in j || 'author' in j) :
        (!string(j.model) || j.model.length > 120 || !string(j.batch) || !/^[a-f0-9]{64}$/.test(j.batch)))
    ) throw new Error('Invalid curated judgment')
    categories.add(j.category)
    ranks[j.category].push(j.rank)
    return {
      ...(j.author === 'user' ? { author: 'user' as const } : {}),
      category: j.category,
      rank: j.rank,
      ...(published ? {} : {model: j.model as string, batch: j.batch as string}),
      explanation: j.explanation,
    }
  })
}

function curatedEdge(edge: Record<string, unknown>, ranks: Record<Category, number[]>, published = false): Edge {
  if (edge.kind !== 'curated' || Object.keys(edge).some(k => !['to', 'kind', 'weight', 'judgments'].includes(k)))
    throw new Error('Invalid curated edge')
  const judgments = editorialJudgments(edge.judgments, ranks, published)
  const weight = 1 / (1 + Math.min(...judgments.map(j => j.rank)))
  if (edge.weight !== weight || !string(edge.to)) throw new Error('Invalid ordinal edge weight')
  return { to: edge.to, kind: 'curated', weight, judgments }
}

export function validateGraph(value: unknown, medium: Medium, allowLocalCinema = false): Graph {
  if (
    !record(value) ||
    value.version !== 1 ||
    !(
      value.source === 'synthetic' || (medium === 'movies' && (value.source === 'curated-cinema' || value.source === 'expanded-cinema' || allowLocalCinema && value.source === 'local-cinema')) ||
      (medium === 'music' &&
        (value.source === 'magnatagatune' || value.source === 'curated-music' || value.source === 'apple-private'))
    ) ||
    value.medium !== medium ||
    !Array.isArray(value.nodes) ||
    !Array.isArray(value.groups) ||
    !value.groups.length
  ) {
    throw new Error('Unsupported atlas format')
  }
  const publicMusic = value.source === 'curated-music'
  const published = publicMusic || value.source === 'expanded-cinema'
  const expanded = value.source === 'local-cinema' || value.source === 'expanded-cinema'
  const cinema = expanded || value.source === 'curated-cinema'
  const local = value.source === 'apple-private'
  const real = value.source !== 'synthetic'
  const details = value.provenance
  let provenance: Graph['provenance']
  if (real) {
    if (
      !record(details) ||
      !string(details.dataset) ||
      !string(details.license) ||
      details.dataset !== (publicMusic ? 'Media Galaxy Music' : value.source === 'expanded-cinema' ? 'Media Galaxy Cinema' : expanded ? 'Local movie catalog' : cinema ? 'Media Galaxy Cinema' : local ? 'Local Apple library' : 'MagnaTagATune') ||
      details.license !== (publicMusic ? 'MusicBrainz CC0; tags CC BY-NC-SA 3.0; original curation' : expanded ? 'Wikidata CC0; MovieTweetings MIT; original curation' : cinema ? 'Wikidata CC0; original curation' : local ? 'Private preview' : 'CC BY-NC-SA 3.0') ||
      ((publicMusic || cinema) && details.mode !== 'curated') ||
      (local && details.mode !== 'observed' && details.mode !== 'hybrid' && details.mode !== 'curated') ||
      !string(details.version) ||
      !string(details.layout)
    )
      throw new Error('Invalid catalog provenance')
    provenance = {
      ...(publicMusic || local || cinema ? { mode: details.mode as 'observed' | 'hybrid' | 'curated' } : {}),
      dataset: details.dataset,
      license: details.license,
      version: details.version,
      layout: details.layout,
    }
  }
  const curated = (publicMusic || local || cinema) && provenance?.mode === 'curated'
  const groups = value.groups.map((g: unknown) => {
    if (
      !record(g) ||
      !string(g.name) ||
      !string(g.color) ||
      !/^#[0-9a-f]{6}$/i.test(g.color)
    ) {
      throw new Error('Invalid group')
    }
    return { name: g.name, color: g.color }
  })
  const ids = new Set<string>()
  const nodes = value.nodes.map((n: unknown): AtlasNode => {
    if (
      !record(n) ||
      !string(n.id) ||
      ids.has(n.id) ||
      !string(n.title) ||
      !string(n.creator) ||
      !(integer(n.year) || (real && n.year === null)) ||
      !integer(n.group) ||
      !groups[n.group] ||
      !string(n.search) ||
      (real && n.popularity === undefined) ||
      (n.popularity !== undefined &&
        !(real && n.popularity === null) &&
        (typeof n.popularity !== 'number' ||
          !Number.isFinite(n.popularity) ||
          n.popularity < 0 ||
          n.popularity > 1)) ||
      !Array.isArray(n.position) ||
      n.position.length !== 3 ||
      !n.position.every(Number.isFinite) ||
      !Array.isArray(n.edges)
    )
      throw new Error('Invalid or duplicate node')
    if (publicMusic && (typeof n.diameter !== 'number' || !Number.isFinite(n.diameter) || n.diameter < 1.48 || n.diameter > 9.181))
      throw new Error('Invalid published stellar diameter')
    if (n.isrc !== undefined && (!local || typeof n.isrc !== 'string' || !/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(n.isrc)))
      throw new Error('Invalid recording code')
    if ((publicMusic || local) && (typeof n.album !== 'string' || n.popularity !== null))
      throw new Error('Invalid private metadata')
    const abstentions: Partial<Record<Category, string>> = {}
    if (curated) {
      if (typeof n.curated !== 'boolean' || !record(n.abstentions) || !(cinema ? /^film-Q[1-9]\d*$/ : publicMusic ? /^recording-[0-9]{4}$/ : /^lib-[a-f0-9]{32}$/).test(n.id))
        throw new Error('Invalid curation status or recording ID')
      for (const [category, reason] of Object.entries(n.abstentions)) {
        if ((category !== 'atmosphere' && category !== 'discovery') || !musicalText(reason))
          throw new Error('Invalid abstention')
        abstentions[category] = reason
      }
    }
    const film = cinema ? filmDetails(n.film, expanded) : undefined
    if (cinema && (!integer(n.year) || n.year < 1880 || n.popularity !== null)) throw new Error('Invalid film identity')
    const placement = n.placement
    if (placement !== undefined && (!curated || (
      placement !== 'albumCredit' && placement !== 'artistCredit' &&
      placement !== 'openSpace' && placement !== 'alphabeticalIndex'
    ))) throw new Error('Invalid placement hint')
    const ranks: Record<Category, number[]> = { atmosphere: [], discovery: [] }
    const tags = n.tags
    if (real && (!Array.isArray(tags) || !tags.every(string)))
      throw new Error('Invalid recording tags')
    ids.add(n.id)
    const targets = new Set<string>()
    let previous = 1
    const edges = n.edges.map((e: unknown): Edge => {
      if (
        !record(e) ||
        !string(e.to) ||
        e.to === n.id ||
        targets.has(e.to) ||
        typeof e.weight !== 'number' ||
        !Number.isFinite(e.weight) ||
        e.weight <= 0 ||
        e.weight > previous
      )
        throw new Error('Invalid edge')
      previous = e.weight
      targets.add(e.to)
      if (expanded && e.kind === 'community') {
        if (e.source !== 'MovieTweetings' || !integer(e.shared) || e.shared < 20 ||
            typeof e.cosine !== 'number' || !Number.isFinite(e.cosine) || e.cosine <= 0 || e.cosine > 1 ||
            e.weight < .22 || Math.abs(e.weight - e.cosine * e.shared / (e.shared + 40)) > 1e-7) throw new Error('Invalid community evidence')
        const judgments = e.judgments === undefined ? undefined : editorialJudgments(e.judgments, ranks, published)
        return { to: e.to, kind: 'community', source: e.source, weight: e.weight, shared: e.shared, cosine: e.cosine, ...(judgments ? { judgments } : {}) }
      }
      if (curated) {
        return curatedEdge(e, ranks, published)
      }
      if (local && e.kind === 'inferred') {
        if (
          provenance?.mode !== 'hybrid' ||
          e.source !== 'AcousticBrainz low-level descriptors v1' ||
          typeof e.distance !== 'number' ||
          !Number.isFinite(e.distance) ||
          e.distance < 0 ||
          e.distance > 0.55 ||
          Math.abs(e.weight - Math.exp(-e.distance)) > 1e-12 ||
          e.votes !== undefined ||
          e.comparisons !== undefined
        )
          throw new Error('Invalid acoustic evidence')
        return {
          to: e.to,
          weight: e.weight,
          kind: e.kind,
          source: e.source,
          distance: e.distance,
        }
      }
      if (
        local &&
        (e.kind !== 'observed' || e.source !== 'MagnaTagATune comparison votes')
      )
        throw new Error('Unknown edge provenance')
      if (real) {
        if (
          !integer(e.votes) ||
          !integer(e.comparisons) ||
          e.votes < 1 ||
          e.votes > e.comparisons ||
          Math.abs(e.weight - e.votes / e.comparisons) > 1e-12
        )
          throw new Error('Invalid comparison evidence')
        return {
          to: e.to,
          weight: e.weight,
          ...(local
            ? {
                kind: 'observed' as const,
                source: 'MagnaTagATune comparison votes',
              }
            : {}),
          votes: e.votes,
          comparisons: e.comparisons,
        }
      }
      return { to: e.to, weight: e.weight }
    })
    if (curated) {
      for (const category of ['atmosphere', 'discovery'] as const) {
        const list = ranks[category].sort((a, b) => a - b)
        const reason = !!abstentions[category]
        if (list.some((r, i) => r !== i + 1) || (reason && !!list.length) ||
            (n.curated ? !reason && !list.length : reason || edges.some(e =>
              e.judgments?.some(j => j.category === category && j.author !== 'user'))))
          throw new Error('Inconsistent category rank or coverage')
      }
    }
    return {
      ...(film ? { film } : {}),
      ...(placement === undefined ? {} : { placement: placement as AtlasNode['placement'] }),
      ...(curated ? { curated: n.curated as boolean, abstentions } : {}),
      ...(typeof n.isrc === 'string' ? { isrc: n.isrc } : {}),
      ...(publicMusic ? { diameter: n.diameter as number } : {}),
      ...(publicMusic || local ? { album: n.album as string } : {}),
      id: n.id,
      title: n.title,
      creator: n.creator,
      group: n.group,
      year: n.year,
      ...(real ? { tags: tags as string[] } : {}),
      popularity:
        n.popularity === null
          ? null
          : typeof n.popularity === 'number'
            ? n.popularity
            : 0.1,
      position: [n.position[0], n.position[1], n.position[2]],
      search: n.search,
      edges,
    }
  })
  if (nodes.some((n) => n.edges.some((e) => !ids.has(e.to))))
    throw new Error('Unknown edge target')
  if (curated && provenance) {
    const completed = nodes.filter(n => n.curated).length
    if (!record(details) || details.completed !== completed) throw new Error('Invalid curation coverage')
    provenance.completed = completed
  }
  if (real && !curated) {
    const index = new Map(nodes.map((n) => [n.id, n]))
    let maxVotes = 1
    for (const n of nodes) {
      let support = 0
      for (const e of n.edges) {
        if (e.kind === 'inferred') continue
        const reverse = index.get(e.to)!.edges.find((r) => r.to === n.id)
        if (
          reverse?.votes !== e.votes ||
          reverse?.comparisons !== e.comparisons
        )
          throw new Error('Asymmetric comparison evidence')
        support += e.votes!
      }
      if (!local) n.comparisonActivity = support
      maxVotes = Math.max(maxVotes, support)
    }
    if (!local)
      for (const n of nodes)
        n.comparisonActivity = n.comparisonActivity! / maxVotes
  }
  return {
    version: 1,
    source: value.source,
    provenance,
    medium,
    groups,
    nodes,
  }
}

export function displayImportance(node: AtlasNode) {
  if (node.popularity !== null) return node.popularity
  // Private catalogs have no popularity signal. Keep unlinked index entries small.
  if (node.album !== undefined) return node.edges.length ? 0.03 : 0.006
  // A sparse set of high-support recordings should dominate the existing glow curve.
  return node.comparisonActivity === undefined
    ? 0.1
    : node.comparisonActivity ** 3
}
