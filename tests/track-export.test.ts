import { expect, test } from 'vitest'
import { trackList } from '../src/ui/TrackExport'

test('writes all visits in order and quotes spreadsheet-sensitive fields', () => {
  const a = { title: 'A, "B"', creator: '=SUM(1)', album: 'Suite', isrc: 'XXABC2600001' }
  const b = { title: 'Two\nlines', creator: 'Zoë' }
  expect(trackList([a,b,a], 'txt')).toBe('=SUM(1) — A, "B"\nZoë — Two lines\n=SUM(1) — A, "B"')
  const row = `"A, ""B""","'=SUM(1)","Suite","XXABC2600001"`
  expect(trackList([a,b,a], 'csv')).toBe(['Track,Artist,Album,ISRC', row, '"Two\nlines","Zoë","",""', row, ''].join('\r\n'))
})
