export const ANYUSE_CHANGED = 'ANYUSE_CHANGED';
export const ANYUSE_GET_STATUS = 'ANYUSE_GET_STATUS';
export const ANYUSE_CONNECT = 'ANYUSE_CONNECT';
export const ANYUSE_DISCONNECT = 'ANYUSE_DISCONNECT';

export type AnyuseState = 'off' | 'pairing' | 'connecting' | 'connected';
export type AnyuseProblem = 'declined' | 'removed' | 'replaced' | 'outdated' | 'unreachable';

export interface AnyuseStatus {
  state: AnyuseState;
  name?: string;
  mcpUrl?: string;
  code?: string;
  approvalUrl?: string;
  problem?: AnyuseProblem;
}
