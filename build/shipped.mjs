import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const FOR_DEVELOPERS = /^(apps|build|server|store|test)\/|^\.|^(Makefile|package\.json|soundboard\.(html|js))$/

// The files of the game that a player gets.
export const shipped = () =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate'], { cwd: root, encoding: 'utf8' })
    .trim().split('\n').filter(file => !FOR_DEVELOPERS.test(file) && existsSync(new URL(file, root)))
