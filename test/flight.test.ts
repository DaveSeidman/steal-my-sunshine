import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demoTargets } from '../src/demo.ts'
import { BAR, Flight, SEAM } from '../src/flight.ts'
import { project } from '../src/geometry.ts'

const STEP = 1 / 120

function simulate(count: number, scenario = 'normal') {
  const flight = new Flight(demoTargets(count, 0, scenario))
  for (let t = 0; t < flight.duration; t += STEP) {
    flight.update(t, STEP, demoTargets(count, t, scenario))
  }
  flight.update(flight.duration, STEP, [])
  return flight
}

test('visits groups of one to six and finishes on the whole-bar deadline', () => {
  for (let count = 1; count <= 6; count++) {
    const flight = simulate(count)
    assert.equal(flight.visited.size, count, 'group of ' + count)
    assert.equal(flight.duration, (count + 2) * BAR)
    assert.equal(flight.phase, 'DONE')
  }
})

test('recovers from a missing wrist and still visits the rest', () => {
  const flight = simulate(5, 'miss')
  assert.deepEqual([...flight.visited].sort(), [1, 2, 4, 5])
  assert.equal(flight.phase, 'DONE')
})

test('overlapping targets keep their distinct roster IDs', () => {
  const flight = simulate(5, 'overlap')
  assert.deepEqual(flight.roster, [1, 2, 3, 4, 5])
  assert.equal(flight.visited.size, 5)
})

test('entry and exit share their edge-crossing height and velocity', () => {
  const flight = simulate(5)
  const epsilon = .00001
  const x = (t: number) => {
    flight.update(t, epsilon, [])
    assert.equal(flight.position.y, SEAM.y)
    return flight.position.x
  }
  const entry = .5
  const exit = flight.duration - .5
  assert.ok(Math.abs(x(entry)) < 1e-10)
  assert.ok(Math.abs(x(exit) - 1) < 1e-10)
  for (const edge of [entry, exit]) {
    assert.ok(Math.abs((x(edge + epsilon) - x(edge - epsilon)) / (2 * epsilon) - SEAM.velocity) < 1e-5)
  }
})

test('camera projection respects cover crop and mirror on a fixed stage', () => {
  assert.deepEqual(project({ x: .25, y: .5 }, 32 / 9, false), { x: 0, y: .5 })
  assert.deepEqual(project({ x: .25, y: .5 }, 32 / 9, true), { x: 1, y: .5 })
  assert.ok(project({ x: .25, y: .25 }, 4 / 3, false).y < .25)
})
