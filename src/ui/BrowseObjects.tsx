import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { Graph } from '../graph/schema'
import type {
  Constellation,
  Constellations,
  GroupKind,
} from '../graph/constellations'

interface Entry {
  id: string
  name: string
  detail: string
  group?: Constellation
}
const initialLetter = (name: string) =>
  name
    .normalize('NFKD')
    .match(/[\p{L}\p{N}]/u)?.[0]
    .toUpperCase() ?? '#'
export function BrowseObjects({
  graph,
  groups,
  destination,
  originTitle,
  selected,
  onPick,
  onGroup,
}: {
  graph: Graph
  groups: Constellations
  destination: boolean
  originTitle?: string
  selected: string | null
  onPick: (id: string) => void
  onGroup: (g: Constellation) => void
}) {
  const [kind, setKind] = useState<'title' | GroupKind>('title')
  const [letter, setLetter] = useState('')
  const [page, setPage] = useState(0)
  const [group, setGroup] = useState<Constellation | null>(null)
  const [memberPage, setMemberPage] = useState(0)
  const entriesRef = useRef<HTMLDivElement>(null)
  const titles = useMemo(
    () =>
      new Map(
        graph.nodes.map((n) => [
          n.id,
          { id: n.id, name: n.title, detail: n.creator },
        ]),
      ),
    [graph],
  )
  const entries: Entry[] = useMemo(() => {
    const values = group
      ? group.ids.map((id) => titles.get(id)!)
      : kind === 'title'
        ? [...titles.values()]
        : [...groups[kind].values()].map((g) => ({
            id: g.ids[0],
            name: g.name,
            group: g,
            detail:
              (g.kind === 'album' ? g.credit + ' · ' : '') +
              g.ids.length +
              (graph.medium === 'movies' ? ' titles' : ' recordings'),
          }))
    return values.sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        a.detail.localeCompare(b.detail) ||
        a.id.localeCompare(b.id),
    )
  }, [kind, group, groups, titles, graph.medium])
  const letters = useMemo(
    () => [...new Set(entries.map((e) => initialLetter(e.name)))],
    [entries],
  )
  const filtered =
    letter && !group
      ? entries.filter((e) => initialLetter(e.name) === letter)
      : entries
  const current = group ? memberPage : page,
    pages = Math.ceil(filtered.length / 10)
  const jump = group ? setMemberPage : setPage
  useEffect(() => {
    entriesRef.current?.scrollTo(0, 0)
  }, [current, letter, group, kind])
  return (
    <>
      <h2>
        {group?.name ??
          (destination ? 'Choose a destination' : 'Browse objects')}
      </h2>
      {destination && originTitle && <p className="browse-origin">From {originTitle}</p>}
      {group ? (
        <div className="browse-options">
          <button onClick={() => setGroup(null)}>
            Back to {kind}s
          </button>
          {!destination && (
            <button onClick={() => onGroup(group)}>Show constellation</button>
          )}
        </div>
      ) : (
        <div className="browse-options">
          {(graph.medium === 'music' || (graph.source === 'curated-cinema' || graph.source === 'local-cinema' || graph.source === 'expanded-cinema')) && (
            <label className="letter-jump">
              Browse by{' '}
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as typeof kind)
                  setLetter('')
                  setPage(0)
                }}
              >
                <option value="title">Title</option>
                {graph.medium === 'music' ? <option value="artist">Artist</option> : <>
                  <option value="director">Director or creator</option>
                  <option value="genre">Genre</option>
                  <option value="decade">Release decade</option>
                </>}
                {groups.album.size > 0 && <option value="album">Album</option>}
              </select>
            </label>
          )}
          <label className="letter-jump">
            Jump to letter{' '}
            <select
              value={letter}
              onChange={(e) => {
                setLetter(e.target.value)
                setPage(0)
              }}
            >
              <option value="">A–Z</option>
              {letters.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="entries" ref={entriesRef}>
        {filtered.slice(current * 10, current * 10 + 10).map((e) => (
          <button
            key={e.id}
            aria-current={!e.group && e.id === selected ? 'true' : undefined}
            onClick={() => {
              if (e.group) {
                setGroup(e.group)
                setMemberPage(0)
              } else onPick(e.id)
            }}
          >
            <span className="entry-title">{e.name} <small>{e.detail}</small></span><ChevronRight aria-hidden="true" />
          </button>
        ))}
        {!filtered.length && <p>No entries in this group.</p>}
      </div>
      <div className="pager">
        <button disabled={!current} onClick={() => jump(current - 1)}>
          Previous
        </button>
        <span aria-live="polite">
          {pages ? current + 1 : 0} / {pages}
        </span>
        <button
          disabled={current + 1 >= pages}
          onClick={() => jump(current + 1)}
        >
          Next
        </button>
      </div>
    </>
  )
}
