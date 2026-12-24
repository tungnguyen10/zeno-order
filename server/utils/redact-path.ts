const INVITATION_PATHS = /^(\/(?:api\/invitations|invite|api\/webhooks\/sepay|api\/public\/orders|api\/public\/displays|tv)\/)[^/?#]+/

export function redactPath(path: string): string {
  return path.replace(INVITATION_PATHS, '$1[REDACTED]')
}
