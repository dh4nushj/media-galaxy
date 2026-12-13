import { StellarPalette } from './visualPreviewContext'
import { InspectorSheetControls, type SheetState } from './InspectorSheetControls'
import { mediaUrl, shareable } from './mediaLinks'
import { Link, ChevronRight, Crosshair, Route, X } from 'lucide-react'
import { useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import type { AtlasNode, Category, Graph } from '../graph/schema'
import type { Constellation, GroupKind } from '../graph/constellations'
import type { CSSProperties, ReactNode } from 'react'

function CopyLink({ url }: { url: URL }) {
  const [result, setResult] = useState<'idle' | 'copied' | 'manual'>('idle')
  return <>
    <button title="Copy link" aria-label="Copy link" onClick={async () => {
      try { await navigator.clipboard.writeText(url.href); setResult('copied') }
      catch { setResult('manual') }
    }}><Link /></button>
    {result === 'copied' && <span role="status">Link copied</span>}
    {result === 'manual' && <input aria-label="Link to copy" readOnly value={url.href}
      autoFocus onFocus={e => e.currentTarget.select()} />}
  </>
}

function Recommendations({
  node, index, groups, onPick,
}: {
  groups: Graph['groups']
  node: AtlasNode
  index: Map<string, AtlasNode>
  onPick: (id: string, promote?: boolean) => void
}) {
  const palette = useContext(StellarPalette)
  const hasAtmosphere = node.edges.some(edge =>
    edge.judgments?.some(j => j.category === 'atmosphere'),
  )
  const [category, select] = useState<Category>(hasAtmosphere ? 'atmosphere' : 'discovery')
  const rows = node.edges.flatMap(edge =>
    (edge.judgments ?? [])
      .filter(j => j.category === category)
      .map(j => ({ ...j, target: index.get(edge.to)! })),
  ).sort((a, b) => a.rank - b.rank)
  const hasPersonal = node.edges.some(edge => edge.judgments?.some(j => j.author === 'user'))
  const heading = hasPersonal ? 'Recommendations' : 'AI-curated recommendations'
  return (
    <section className="curation" aria-label={heading}>
      <p className="curation-credit">{heading}</p>
      {node.curated || hasPersonal ? (
        <>
          <div className="category-choice">
            {(['atmosphere', 'discovery'] as const).map(k => (
              <button key={k} aria-pressed={category === k} onClick={() => select(k)}>
                {k === 'atmosphere' ? 'Similar atmosphere' : node.film ? 'Cinematic discovery' : 'Musical discovery'}
              </button>
            ))}
          </div>
          {rows.length ? (
            <ol key={category}>
              {rows.map(({ target, author }) => (
                <li key={target.id}>
                  <button onClick={e => onPick(target.id, e.detail > 1)}>
                    <i className="stellar-key" aria-hidden="true"
                      style={{ '--tint': palette?.[target.group] ?? groups[target.group].color } as CSSProperties} />
                    <span>{target.title}<small>{target.creator}</small></span><ChevronRight aria-hidden="true" />
                  </button>
                  {hasPersonal && <small className="edition">{author === 'user' ? 'Added by you' : 'AI-curated'}</small>}
                </li>
              ))}
            </ol>
          ) : <p>{node.abstentions?.[category] ?? 'No recommendations in this category yet.'}</p>}
        </>
      ) : <p>This recording is awaiting curation.</p>}
    </section>
  )
}

export function Inspector({
  node: anchor,
  inspected,
  onExplore,
  graph,
  index,
  onPick,
  onClose,
  onFocus,
  onPath,
  routeActive,
  constellation,
  onGroup,
  recordingPlayer,
  editAction,
}: {
  node: AtlasNode
  graph: Graph
  index: Map<string, AtlasNode>
  onPick: (id: string, promote?: boolean) => void
  onClose: () => void
  onFocus: () => void
  onPath: () => void
  constellation: Constellation | null
  onGroup: (kind: GroupKind, name?: string) => void
  inspected?: AtlasNode
  onExplore: () => void
  recordingPlayer?: ReactNode
  editAction?: ReactNode
  routeActive: boolean
}) {
  const node = inspected ?? anchor
  const edge = inspected && anchor.edges.find(e => e.to === inspected.id)
  const palette = useContext(StellarPalette)
  const group = graph.groups[node.group]
  const [sheet, setSheet] = useState<SheetState>('collapsed')
  const bodyId = useId()
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { panel.current?.scrollTo(0, 0) }, [node.id, sheet])
  const objectActions = (
    <div className="actions">
      <button onClick={onFocus}>
        <Crosshair />
        {inspected ? 'Focus original' : 'Focus'}
      </button>
      <button onClick={onPath}>
        <Route />
        {inspected ? 'Path from original' : 'Find a Path'}
      </button>
      {!inspected && shareable(graph) && <CopyLink key={node.id} url={mediaUrl(graph.medium, node.id)} />}
      {editAction}
    </div>
  )
  return (
    <aside
      className="inspector" data-sheet={sheet}
      aria-label="Selected object"
      style={{ '--tint': palette?.[node.group] ?? group.color } as CSSProperties}
    >
      <div className="inspector-bar">
        <div className="eyeline"><i />{[group.name, node.year].filter(Boolean).join(' · ')}</div>
        <InspectorSheetControls state={sheet} onChange={setSheet} bodyId={bodyId}
          context={[group.name, node.year].filter(Boolean).join(' · ')} />
        <button className="sheet-close" aria-label="Close selection" onClick={onClose}><X /></button>
      </div>
      <div className="inspector-body" id={bodyId} ref={panel}>
        <header className="media-heading">
          <h2 aria-live="polite">{node.title}</h2>
          <p className="meta">
            {graph.medium === 'music' && !routeActive && !inspected ? (
              <button
                className="metadata-link"
                aria-label={'Artist constellation: ' + node.creator}
                aria-pressed={constellation?.kind === 'artist'}
                onClick={() => onGroup('artist')}
              >
                {node.creator}
              </button>
            ) : node.film && !routeActive && !inspected ? (
              node.film.credits.map((name, i) => <span key={name}>
                {i > 0 && ', '}
                <button className="metadata-link" onClick={() => onGroup('director', name)}
                  aria-label={'Director or creator constellation: ' + name}>{name}</button>
              </span>)
            ) : (
              node.creator
            )}
          </p>
          {(node.album || !node.film && node.year !== null) && <p className="album-credit">
            {node.album && (!routeActive && !inspected ? (
              <button className="metadata-link" aria-label={'Album constellation: ' + node.album}
                aria-pressed={constellation?.kind === 'album'} onClick={() => onGroup('album')}>
                {node.album}
              </button>
            ) : node.album)}
            {!node.film && node.year !== null && <span>{node.album && ' · '}{node.year}</span>}
          </p>}
        </header>
        {!inspected && objectActions}
        {inspected && <section className="recommendation-preview">
          <p className="preview-origin">Recommendation from <button onClick={() => onPick(anchor.id)}>{anchor.title}</button></p>
          <div className="actions preview-actions">
            <button className="promote" onClick={onExplore}>Explore this {graph.medium === 'music' ? 'song' : node.film ? 'film' : 'movie'}</button>
            {shareable(graph) && <CopyLink key={node.id} url={mediaUrl(graph.medium, node.id)} />}
          </div>
          {edge?.judgments?.map(j => <p key={j.category}><strong>{j.category === 'atmosphere' ? 'Similar atmosphere' : node.film ? 'Cinematic discovery' : 'Musical discovery'}</strong>{j.explanation}</p>)}
          {edge && !edge.judgments?.length && !edge.kind && <p>Similarity · {Math.round(edge.weight * 100)}%</p>}
          {edge?.kind === 'community' ? <p>Community rating similarity · {edge.shared} MovieTweetings users rated both films. Their ratings tended to move together relative to their own averages.</p> : edge?.source && <p>{edge.source}</p>}
          {edge?.votes !== undefined && <p>{edge.votes} of {edge.comparisons} listener comparisons favored this pair.</p>}
        </section>}
        {recordingPlayer}
        {node.film && <section className="film-info" aria-label="Film details">
          {node.film.thumbnail && <a href={'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(node.film.commonsFile!)}
            target="_blank" rel="noreferrer" title={node.film.posterCredit + ' · Public domain · Wikimedia Commons'}>
            <img className="film-poster" width="72" height="108" src={'data:image/jpeg;base64,' + node.film.thumbnail}
              alt={node.title + ' poster and artwork credits'} /></a>}
          {graph.source === 'expanded-cinema' && node.film.commonsFile &&
            <a href={'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(node.film.commonsFile)}
              target="_blank" rel="noreferrer">Poster and source credits on Wikimedia Commons ↗</a>}
          {node.film.poster && node.id === 'film-Q374172' &&
            <a href="https://commons.wikimedia.org/wiki/File:CC_The_Kid_1921.jpg"
              target="_blank" rel="noreferrer">1921 publicity poster on Wikimedia Commons ↗</a>}
          {node.film.originalTitle && node.film.originalTitle !== node.title && <p lang="und"><i>{node.film.originalTitle}</i></p>}
          <p className="film-facts">{[node.film.format, node.year, node.film.runtime && node.film.runtime + ' min', node.film.rating && (node.film.ratingRegion ?? 'US') + ' ' + node.film.rating].filter(Boolean).join(' · ')}</p>
          <p>{[node.film.countries.join(', '), node.film.languages.join(', ')].filter(Boolean).join(' · ')}</p>
          {node.tags?.some(tag => tag !== group.name) && <p>{node.tags.filter(tag => tag !== group.name).join(' · ')}</p>}
          {node.film.description && <p className="synopsis">{node.film.description}</p>}
          <span><a href={'https://www.wikidata.org/wiki/' + node.id.slice(5)} target="_blank" rel="noreferrer">Film information ↗</a>
          {node.film.imdb && <> · <a href={'https://www.imdb.com/title/' + node.film.imdb + '/'} target="_blank" rel="noreferrer">IMDb ↗</a></>}</span>
        </section>}
        {node.placement && <p className="meta">{{
          albumCredit: 'Placed near recordings with the same album and artist credit.',
          artistCredit: 'Placed near recordings with the same artist credit.',
          openSpace: 'Placed in open space without a matching artist region.',
          alphabeticalIndex: 'Position follows the alphabetical catalog index.',
        }[node.placement]}</p>}
        {constellation && (
          <p role="status" className="meta">
            {constellation.kind[0].toUpperCase() + constellation.kind.slice(1)} constellation ·{' '}
            {constellation.ids.length} {node.film ? 'titles' : 'recordings'}
          </p>
        )}
        {graph.provenance?.mode === 'curated' && !routeActive && !constellation && (
          <details className="related compact-connections">
            <summary>All connected stars · {anchor.edges.length}</summary>
            <ol>{anchor.edges.map(({to}) => <li key={to}>
              <button onClick={event => onPick(to,event.detail > 1)}>
                {index.get(to)?.title} <small>{index.get(to)?.creator}</small>
              </button>
            </li>)}</ol>
          </details>
        )}
        {inspected && <p className="anchor-heading">Selected object · {anchor.title}</p>}
        {inspected && objectActions}
        {graph.provenance?.mode === 'curated' ? (
          <>
            {((graph.source !== 'local-cinema' && graph.source !== 'expanded-cinema') || anchor.curated) &&
              <Recommendations key={anchor.id} node={anchor} index={index} groups={graph.groups} onPick={onPick} />}
            {(graph.source === 'local-cinema' || graph.source === 'expanded-cinema') && <section className="curation" aria-label="Community rating similarity">
              <p className="curation-credit">Community rating similarity</p>
              {anchor.edges.some(e => e.kind === 'community') ? <ol>{anchor.edges.filter(e => e.kind === 'community').map(e =>
                <li key={e.to}><button onClick={event => onPick(e.to, event.detail > 1)}>{index.get(e.to)?.title}
                  <small>{e.shared} shared raters</small></button></li>)}</ol> :
                <p>Insufficient shared ratings for an additional connection.</p>}
            </section>}
          </>
        ) : (
          <details className="related" open={!routeActive}>
            <summary>
              {graph.source === 'magnatagatune'
                ? 'Listener comparisons'
                  : 'Closest connections'}{' '}
              · {anchor.edges.length}
            </summary>
            <ul>
              {anchor.edges.map((e) => {
                const n = index.get(e.to)!
                return (
                  <li key={n.id}>
                    <button onClick={event => onPick(n.id, event.detail > 1)}>
                      <i style={{ background: palette?.[n.group] ?? graph.groups[n.group].color }} />
                      {n.title}
                      <small
                        title={
                          e.kind === 'inferred'
                            ? e.source
                            : e.votes
                              ? `${e.votes} of ${e.comparisons} votes favored this pair`
                              : undefined
                        }
                      >
                        {e.kind === 'inferred'
                          ? 'Acoustic · inferred'
                          : e.kind === 'observed'
                            ? 'Observed'
                            : Math.round(e.weight * 100) + '%'}
                      </small>
                    </button>
                  </li>
                )
              })}
            </ul>
          </details>
        )}
      </div>
    </aside>
  )
}
