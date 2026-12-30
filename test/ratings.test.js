import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { LEVELS, levelInfo } from '../levels.js'
import { GOAL } from '../quest.js'
import { lichessBlitz } from '../ratings.js'

const RATINGS = Array.from({ length: LEVELS }, (_, i) => levelInfo(i + 1).rating)

test('ratings on Lichess rise with those on Chess.com, and are higher by less and less', () => {
  assert.deepEqual([815, 1500, 2260].map(lichessBlitz), [1090, 1620, 2410])
  assert.deepEqual([0, 3000].map(lichessBlitz), [1090, 2410], 'there is nothing to go by beyond these')
  for (let rating = 815; rating < 2055; rating++) {
    const step = lichessBlitz(rating + 1) - lichessBlitz(rating)
    assert.ok(step > 0 && step < 1.1, `${step} at ${rating}`)
  }
})

test('the opponents of levels are as far apart as the elos that a level takes', () => {
  assert.ok(RATINGS.every((rating, i) => !i || rating - RATINGS[i - 1] === GOAL))
})

test('every rating that can be asked for is one that is known', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const ahead = [.../name="ahead">([^]*?)<\/select>/.exec(page)[1].matchAll(/value="(\d+)"/g)].map(m => Number(m[1]))
  assert.ok(ahead.length > 1)
  assert.ok(lichessBlitz(RATINGS[0]) > lichessBlitz(0))
  assert.ok(lichessBlitz(RATINGS.at(-1) + Math.max(...ahead)) < lichessBlitz(9999))
})
