import type { ProjectClient } from './client'
import { GitHubProjectClient, parseRepoParam, readToken } from './githubClient'
import { HttpProjectClient } from './httpClient'

/** `?repo=owner/name` opens a GitHub repo read-only; otherwise the local CLI server. */
export function createClient(search = typeof location === 'undefined' ? '' : location.search): ProjectClient {
  const target = parseRepoParam(search)
  return target ? new GitHubProjectClient(target, { token: readToken() }) : new HttpProjectClient()
}
