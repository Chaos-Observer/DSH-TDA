export type FileReview = {
  path: string
  state: 'new' | 'saved' | 'conflict' | 'withdrawn'
  content: string
  token: string
  truncated?: boolean
  diff?: {kind:'add'|'remove'|'same'; text:string}[]
  archived?: string
}
export type FileReceipt = { name: string; stamp: string; archived?: string; at?: number }
export type DeliveryStatus = 'saved' | 'withdrawn' | 'changed' | 'missing' | 'unavailable' | 'new'
export type FileStatus = {
  id: string; taskId: string; goalId: string; state: DeliveryStatus
  path?: string; archived?: string; at?: number
}
