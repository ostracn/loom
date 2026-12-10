import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../src/index.js'

test('unknown plugin throws', () => { assert.throws(() => run('nope', 'x')) })
