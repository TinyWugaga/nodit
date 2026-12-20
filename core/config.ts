import { createHash } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { loadConfigFrom, type LoadedConfig } from './projectConfig'
import { fsSource } from './scan'

export {
  CONFIG_FILE,
  CONFIG_INVALID,
  DEFAULT_PATHS,
  parseConfig,
  type LoadedConfig,
  type NoditConfig,
  type NoditPaths,
} from './projectConfig'

export async function loadConfig(root: string): Promise<LoadedConfig> {
  const fallbackId = createHash('sha1').update(await realpath(root)).digest('hex').slice(0, 16)
  return loadConfigFrom(fsSource(root), fallbackId)
}
