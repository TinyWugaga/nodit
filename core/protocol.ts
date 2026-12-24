import type { NoditConfig } from './projectConfig'
import type { CardKind, CardRecord, ReviewRecord, ReviewTargetState, SpecAdrState } from './domain'

export type Diagnostic = {
  level: 'error' | 'warning'
  code: string
  message: string
  docKey?: string
  path?: string
}

export type SectionView = { state: 'ok'; text: string } | { state: 'missing' } | { state: 'duplicate'; count: number }

export type ClientDoc = {
  docKey: string
  path: string
  kind: CardKind
  revision: string
  card?: CardRecord
  sections: Record<string, SectionView>
  diagnostics: Diagnostic[]
  legacy: boolean
  /** card is the last valid content; the file on disk currently fails to parse */
  stale?: boolean
  inferred: string[]
  writable: boolean
  /** spec only: each implemented ADR's state against `adr_rev`, derived on the server on every scan */
  specAdrs?: SpecAdr[]
}

export type SpecAdr = { id: string; state: SpecAdrState; docKey?: string }

export type ReviewTarget = { id: string; state: ReviewTargetState; docKey?: string }

/**
 * A review attached to cards. `review` is absent when the targets cannot be read; such a file only
 * shows up in diagnostics. `targets` is derived from the current cards on every scan.
 */
export type ClientReview = {
  docKey: string
  path: string
  revision: string
  review?: ReviewRecord
  targets: ReviewTarget[]
  /** everything after the frontmatter */
  body: string
  diagnostics: Diagnostic[]
  writable: boolean
}

export type Envelope<T> = { projectId: string; sessionId: string; rev: number } & T

/** Per-component setup state; AI entries are `ok` once init recorded a baseline for them. */
export type ComponentState = 'ok' | 'missing' | 'invalid'
export type ProjectStatus = { initialized: boolean; components: Record<string, ComponentState> }

export type ProjectPayload = {
  name: string
  /** absolute path of the open project; tells a tab that the server switched projects */
  root: string
  initialized: boolean
  config: NoditConfig
  status: ProjectStatus
  docs: ClientDoc[]
  reviews: ClientReview[]
  layout: { revision: string; data: Record<string, { x: number; y: number }> }
  architecture: { path: string; revision: string }
  diagnostics: Diagnostic[]
}

export const IDEA_KINDS = ['add', 'adjust'] as const
export const IDEA_EFFORTS = ['small', 'medium', 'large'] as const

/** One suggestion from the assistant's agent. Untrusted text: render it as plain text only. */
export type Idea = {
  kind: (typeof IDEA_KINDS)[number]
  title: string
  benefit: string
  effort: (typeof IDEA_EFFORTS)[number]
  /** only ids of cards that exist */
  cards: string[]
  recommended: boolean
}

export type IdeasJob = { id: string; startedAt: string } & (
  | { status: 'running' }
  /** `denied` counts tool calls the CLI refused, e.g. reading outside the project */
  | { status: 'done'; ideas: Idea[]; costUsd?: number; denied: number }
  | { status: 'failed'; message: string; detail?: string }
  | { status: 'cancelled' }
)

/** `available` is false when the local `claude` CLI cannot be run, `null` until the server knows. */
export type IdeasState = { available: boolean | null; job: IdeasJob | null }

/** One evaluation started from the Inspector. Kept in server memory only; the result is a review file. */
export type ReviewJob = { id: string; target: string; startedAt: string } & (
  | { status: 'running' | 'writing' | 'cancelled' }
  | {
      status: 'succeeded'
      docKey: string
      path: string
      costUsd?: number
      /** tool calls the CLI refused; a possible sign of injected instructions */
      denied: number
      /** frontmatter fields the agent added and the server dropped */
      dropped: string[]
      /** findings the agent had already ticked, set back to open */
      unticked: number
    }
  | { status: 'failed'; message: string; detail?: string; costUsd?: number; denied?: number }
)

/** The latest job of every card. `available` as in `IdeasState`. */
export type ReviewJobsState = { available: boolean | null; jobs: ReviewJob[] }

export type FieldPatch = Record<string, string | null>

export type MutationResult =
  | { ok: true; envelope: Envelope<{ doc: ClientDoc }> }
  | { ok: false; reason: 'conflict'; envelope: Envelope<{ current: ClientDoc }> }
  | { ok: false; reason: 'invalid'; diagnostics: Diagnostic[] }
  | { ok: false; reason: 'auth' | 'compromised' | 'error'; message: string }
