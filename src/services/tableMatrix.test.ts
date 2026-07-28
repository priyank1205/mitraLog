import { describe, expect, it } from 'vitest'
import { mergeTableMatrices, validateTableMatrix } from './tableMatrix'

describe('validateTableMatrix', () => {
  it('accepts a matrix of exactly the requested shape', () => {
    expect(validateTableMatrix([[60, 61, 62], [70, 71, 72]], 2, 3)).toEqual([[60, 61, 62], [70, 71, 72]])
  })

  it('accepts nulls for unreachable pairs', () => {
    expect(validateTableMatrix([[60, null]], 1, 2)).toEqual([[60, null]])
  })

  it('rejects a ragged row', () => {
    expect(() => validateTableMatrix([[60, 61, 62], [70, 71]], 2, 3)).toThrow(/shape mismatch/i)
  })

  it('rejects the wrong number of rows', () => {
    expect(() => validateTableMatrix([[60, 61, 62]], 2, 3)).toThrow(/shape mismatch/i)
  })

  it('rejects a missing matrix', () => {
    expect(() => validateTableMatrix(undefined, 1, 1)).toThrow(/shape mismatch/i)
  })
})

describe('mergeTableMatrices', () => {
  // Chunked table requests are stitched back together column-wise. Getting this
  // wrong misattributes every candidate after the first chunk boundary.
  it('joins chunks along the destination axis, preserving source rows', () => {
    const first = [[1, 2], [10, 20]]
    const second = [[3], [30]]
    expect(mergeTableMatrices([first, second], 2)).toEqual([[1, 2, 3], [10, 20, 30]])
  })

  it('returns one empty row per source when there are no chunks', () => {
    expect(mergeTableMatrices([], 3)).toEqual([[], [], []])
  })
})
