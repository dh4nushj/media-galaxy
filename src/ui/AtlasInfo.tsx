import { useLayoutEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useEnvironment } from './EnvironmentSettings'
import type { Quality } from '../render/Environment'
import { Instructions } from './ExplorationGuide'
import type { Graph } from '../graph/schema'

export function AtlasInfo({ graph, onClose }: { graph: Graph; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  const environment = useEnvironment()
  const music = graph.medium === 'music'
  const localMusic = graph.source === 'apple-private'
  const publicMusic = graph.source === 'curated-music'
  const community = graph.source === 'local-cinema' || graph.source === 'expanded-cinema'
  const archive = graph.source === 'magnatagatune'
  const curated = graph.provenance?.mode === 'curated'
  const count = graph.nodes.reduce((total, node) => total + node.edges.length, 0)
  return <dialog className="atlas-sheet info-sheet" ref={dialog}
    onCancel={event => { event.preventDefault(); onClose() }}
    onKeyDown={event => event.stopPropagation()} onCompositionEnd={event => event.stopPropagation()}
    onCompositionStart={event => event.stopPropagation()} aria-labelledby="atlas-info-title">
    <button className="sheet-close" aria-label="Close atlas information" onClick={onClose} autoFocus><X /></button>
    <h2 id="atlas-info-title">About the {music ? 'music' : 'movie'} atlas</h2>
    <dl className="atlas-stats">
      <div><dt>{music ? 'Recordings' : 'Titles'}</dt><dd>{graph.nodes.length.toLocaleString()}</dd></div>
      <div><dt>Directed links</dt><dd>{count.toLocaleString()}</dd></div>
    </dl>
    {environment.available && <details className="atlas-guide-details environment-settings">
      <summary>Sky and ambient mode</summary>
      <label>Environment quality <select value={environment.quality}
        onChange={e => environment.setQuality(e.target.value as Quality)}>
        <option value="minimal">Minimal</option><option value="balanced">Balanced</option><option value="cinematic">Cinematic</option>
      </select></label>
      <p>{environment.quality === 'minimal' ? 'A quiet field of distant stars.' : environment.quality === 'balanced'
        ? 'Fading constellations, twinkling stars and occasional meteors.' : 'Adds nebulae, spiral galaxies and drifting dust.'}</p>
      <button onClick={environment.startAmbient}>Enter ambient mode</button>
    </details>}
    <details className="atlas-guide-details">
      <summary>Exploration instructions</summary>
      <Instructions />
      <p>Choose Discover a random star in the map tools, or tap the center of the black hole to travel to a new star.</p>
    </details>
    <details className="atlas-guide-details">
      <summary>Color legend</summary>
      <p>Stars take their color from their catalog group.</p>
      <ul className="color-legend">{graph.groups.map((group, index) =>
        <li key={index}><i aria-hidden="true" style={{ backgroundColor: group.color }} />{group.name}</li>,
      )}</ul>
    </details>
    <h3>How connections work</h3>
    <p>{curated
      ? 'Each recommendation starts at one title. Similar atmosphere follows a shared mood. Discovery takes a different route, with an explanation for each choice.'
      : archive ? 'Connections come from listener comparisons. Each percentage is the share of favorable votes for the pair across its comparisons.'
      : localMusic ? 'Connections reflect the evidence in your local library. Inspect a connection to see its source.'
      : 'This sample atlas uses fictional titles and weighted links. Selecting a star reveals its outgoing connections.'}</p>
    {curated && graph.provenance?.completed !== undefined &&
      <p>{graph.provenance.completed.toLocaleString()} of {graph.nodes.length.toLocaleString()} titles AI-curated.</p>}
    {community && <p>Community links reflect how MovieTweetings users who saw both titles rated them relative to their own averages.</p>}
    <h3>Sources and credits</h3>
    <p>{archive ? 'MagnaTagATune by Edith Law, Olivier Gillet and collaborators, with music by Magnatune artists. Adapted under CC BY-NC-SA 3.0.'
      : publicMusic ? 'Recording credits from MusicBrainz, with original Media Galaxy editorial recommendations.'
      : localMusic ? 'Your private Apple library. Playback uses Apple Music when you open a preview.'
      : community ? 'Film metadata from Wikidata (CC0). MovieTweetings by Simon Dooms, Toon De Pessemier and Luc Martens (MIT).'
      : graph.source === 'curated-cinema' ? 'Film metadata from Wikidata (CC0), with original Media Galaxy editorial curation.'
      : 'Media Galaxy synthetic fixture.'}</p>
    {(archive || publicMusic || graph.medium === 'movies' && graph.source !== 'synthetic') &&
      <a href={import.meta.env.BASE_URL + 'licenses/' + (archive ? 'magnatagatune.txt' : publicMusic ? 'recordings.txt' : 'cinema.txt')}
        target="_blank" rel="noreferrer">{archive ? 'MagnaTagATune' : publicMusic ? 'Curated recordings' : 'Curated cinema'} credits and license</a>}
  </dialog>
}
