const POST_AUTH_PATH_KEY = 'plugxjio_post_auth_path';

export function sanitizePostAuthPath(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.startsWith('/auth')
  ) {
    return '/';
  }
  return value;
}

export function savePostAuthPath(path: string): void {
  try {
    sessionStorage.setItem(POST_AUTH_PATH_KEY, sanitizePostAuthPath(path));
  } catch {
    // Sign-in still works when browser storage is unavailable.
  }
}

export function consumePostAuthPath(): string {
  try {
    const path = sanitizePostAuthPath(sessionStorage.getItem(POST_AUTH_PATH_KEY));
    sessionStorage.removeItem(POST_AUTH_PATH_KEY);
    return path;
  } catch {
    return '/';
  }
}
