import type { CardKind, LinkKind } from '../../core/domain'
import type { ImportConflict, ImportReport } from '../../core/import'
import type { ClientDoc, ClientReview, Diagnostic, Envelope, IdeasState, MutationResult, ProjectPayload, ReviewJobsState } from '../../core/protocol'

export type Meta = { projectId: string; sessionId: string; rev: number }

export type SwitchTarget = { projectId: string; sessionId: string; name: string }

export type SubscribeHandlers = {
  hello: (e: Envelope<object>) => void
  switched: (e: Envelope<{ to: SwitchTarget }>) => void
  changed: (e: Envelope<{ changed: string[] }>) => void
  status: (s: 'open' | 'closed') => void
  compromised: (message: string) => void
  /** the assistant's AI job, on every (re)connect and change; never called online */
  ideas: (e: Envelope<{ ideas: IdeasState }>) => void
  /** evaluations started from the Inspector, on every (re)connect and change; never called online */
  reviewJobs: (e: Envelope<{ reviewJobs: ReviewJobsState }>) => void
}

export type LinkChange = { rel: LinkKind; to: string }

export type NewCardInput = {
  type: CardKind
  title: string
  fields?: Record<string, string>
  links?: LinkChange[]
}

export type Failure = { ok: false; reason: 'conflict' | 'invalid' | 'auth' | 'compromised' | 'error'; message: string; diagnostics?: Diagnostic[] }

export type CreateResult = { ok: true; envelope: Envelope<{ doc: ClientDoc }> } | Failure
export type DeleteResult = { ok: true; envelope: Envelope<object> } | Failure
/** 200 and 409 both carry the linked review; a 409 without `current` means refetch the snapshot. */
export type ReviewResult =
  | { ok: true; envelope: Envelope<{ review: ClientReview | null }> }
  | { ok: false; reason: 'conflict'; envelope: Envelope<{ current?: ClientReview | null }> }
  | Failure
export type LayoutResult =
  | { ok: true; revision: string; meta: Meta }
  | { ok: false; reason: 'conflict'; layout: ProjectPayload['layout']; meta: Meta }
  | Failure

/** Transport-agnostic access to one project. HTTP today; IPC if Nodit is ever wrapped in Electron. */
export interface ProjectClient {
  /** every write fails with `auth`; the UI hides write affordances */
  readonly readOnly: boolean
  /** increments every time the event stream (re)connects */
  readonly connGen: number
  /** session of the snapshot this tab shows; every write carries it and the server refuses a mismatch */
  sessionId: string | null
  getProject(): Promise<Envelope<ProjectPayload>>
  /** keys prefixed with `section:` are sent as managed section edits */
  patchDoc(docKey: string, baseRevision: string, patch: Record<string, string | null>): Promise<MutationResult>
  getRaw(docKey: string): Promise<{ revision: string; text: string }>
  putRaw(docKey: string, baseRevision: string, text: string): Promise<MutationResult>
  patchLinks(docKey: string, baseRevision: string, change: { add?: LinkChange[]; remove?: LinkChange[] }): Promise<MutationResult>
  deleteDoc(docKey: string, baseRevision: string): Promise<DeleteResult>
  createCard(input: NewCardInput): Promise<CreateResult>
  patchReview(docKey: string, baseRevision: string, status: string): Promise<ReviewResult>
  putLayout(baseRevision: string, data: Record<string, { x: number; y: number }>): Promise<LayoutResult>
  getArchitecture(): Promise<{ path: string; revision: string; markdown: string | null }>
  getInitPlan(ai: boolean, workflow: boolean): Promise<InitPlanView>
  applyInit(planId: string, itemIds: string[]): Promise<{ ok: true; results: InitResultView[] } | Failure>
  importLegacy(text: string): Promise<ImportResult>
  /** the outcome arrives through `subscribe`; these only report a refusal */
  startIdeas(): Promise<Failure | null>
  cancelIdeas(): Promise<Failure | null>
  startReview(target: string): Promise<Failure | null>
  cancelReview(jobId: string): Promise<Failure | null>
  subscribe(handlers: SubscribeHandlers): () => void
  listDir(path: string | null): Promise<DirListing>
  recentProjects(): Promise<RecentProjects>
  /** on success the client already carries the new project's token and session */
  switchProject(path: string): Promise<{ ok: true; snapshot: Envelope<ProjectPayload> } | Failure>
}

export type DirEntry = { name: string; path: string; project: boolean }
export type DirListing = { root: string; path: string; parent: string | null; entries: DirEntry[] }
export type RecentProjects = { current: string; browseRoot: string; items: { path: string; name: string; openedAt: string }[] }

export type ImportResult = { ok: true; report: ImportReport } | (Failure & { conflicts?: ImportConflict[] })

export type InitItemView = {
  itemId: string
  path: string
  label: string
  group: 'core' | 'ai' | 'workflow'
  action: 'create' | 'append' | 'upgrade' | 'skip' | 'conflict'
  reason?: string
  diff: string
}

export type InitPlanView = { planId: string; ai: boolean; workflow: boolean; items: InitItemView[] }

export type InitResultView = { itemId: string; path: string; ok: boolean; error?: string }
