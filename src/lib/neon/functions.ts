/**
 * Builds the branch-scoped HTTPS invocation URL for a deployed Neon Function.
 */
export function getNeonFunctionUrl(slug: string): string {
  const branchId = process.env.NEON_BRANCH_ID;
  const hostSuffix = process.env.NEON_FUNCTION_HOST_SUFFIX;
  if (!branchId || !hostSuffix) {
    throw new Error('NEON_BRANCH_ID or NEON_FUNCTION_HOST_SUFFIX is not configured.');
  }

  const normalizedSuffix = hostSuffix.replace(/^\./, '');
  return `https://${branchId}-${slug}.${normalizedSuffix}/`;
}

/**
 * Invokes a deployed Neon Function and returns its HTTP status and text body.
 */
export async function invokeNeonFunction(
  slug = 'hello',
  init?: RequestInit
): Promise<{ url: string; status: number; body: string }> {
  const url = getNeonFunctionUrl(slug);
  const res = await fetch(url, {
    ...init,
    cache: 'no-store',
  });
  const body = await res.text();
  return { url, status: res.status, body };
}
