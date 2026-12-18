/**
 * Error text that is safe to log. AWS SDK errors can echo the request back
 * (a failed batch write includes the whole item), and the secret links are
 * credentials, so anything that looks like a token is hidden before logging.
 */
export function redact(text: string): string {
  return text
    .replace(/(elderToken|familyToken)(["'\s:=]+)[A-Za-z0-9_-]+/g, "$1$2[hidden]")
    .replace(/T#[A-Za-z0-9_-]+/g, "T#[hidden]")
    .replace(/\/(c|f|api\/elder|api\/family)\/[A-Za-z0-9_-]+/g, "/$1/[hidden]");
}

export function describeError(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return redact(text);
}
