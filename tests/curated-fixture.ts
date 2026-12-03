const ids = [1, 2, 3].map(i => 'lib-' + i.toString(16).padStart(32, '0'))
export function inventedCuratedAtlas() {
  return {
    version: 1,
    source: 'apple-private',
    medium: 'music',
    provenance: {
      mode: 'curated', dataset: 'Local Apple library', license: 'Private preview',
      layout: 'Invented geometry', version: '1', completed: 2,
    },
    groups: [{ name: 'Fictional neighborhood', color: '#e6c77a' }],
    nodes: ['Amber Morning', 'Ivory Lane', 'Quiet Ridge'].map((title, i) => ({
      id: ids[i], title, creator: 'Invented Trio', album: 'Imaginary Album', year: null,
      search: title, group: 0, position: [i * 7, i * 2, -i * 3], tags: [], popularity: null,
      curated: i < 2,
      abstentions: i === 1 ? { atmosphere: 'Unfamiliar arrangement.', discovery: 'Unfamiliar version.' } : {},
      edges: i === 0 ? [{
        to: ids[1], weight: .5, kind: 'curated',
        judgments: [
          { category: 'atmosphere', rank: 1, explanation: 'The recurring guitar figure leaves space for the vocal.',
            model: 'Fictional curator', batch: 'c'.repeat(64) },
          { category: 'discovery', rank: 1, explanation: 'The horns take over the shape of the guitar phrase.',
            model: 'Fictional curator', batch: 'c'.repeat(64) },
        ],
      }] : [],
    })),
  }
}
