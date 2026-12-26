import assert from 'node:assert/strict'
import test from 'node:test'
import { readSubmissionCaption } from '../server/submissions.mjs'

test('submission captions require a name and accept an optional Unicode city', () => {
  assert.equal(readSubmissionCaption({}), null)
  assert.equal(readSubmissionCaption({ 'x-submission-name': '%20%20' }), null)
  assert.equal(readSubmissionCaption({ 'x-submission-name': '%ZZ' }), null)
  assert.equal(readSubmissionCaption({ 'x-submission-name': 'Family%00Name' }), null)
  assert.deepEqual(readSubmissionCaption({
    'x-submission-name': encodeURIComponent('  Zoë and friends  '),
    'x-submission-city': encodeURIComponent('  Montréal '),
  }), { displayName: 'Zoë and friends', city: 'Montréal' })
  assert.deepEqual(readSubmissionCaption({
    'x-submission-name': 'Camille',
  }), { displayName: 'Camille', city: null })
})
