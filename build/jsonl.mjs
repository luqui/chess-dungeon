import { readFileSync } from 'node:fs'

// The values in a file that has one as JSON on each line.
export const readJsonl = path => readFileSync(path, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
