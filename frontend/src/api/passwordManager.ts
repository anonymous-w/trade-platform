type PasswordCredentialConstructor = new (data: { id: string; password: string }) => Credential;
function passwordCredential() {
  return (window as Window & { PasswordCredential?: PasswordCredentialConstructor }).PasswordCredential;
}

export function supportsPasswordSaving() {
  return (
    window.isSecureContext &&
    typeof passwordCredential() === 'function' &&
    typeof navigator.credentials?.store === 'function'
  );
}

/** Ask the browser's password manager only after verified sign-in and explicit opt-in.
 * The browser owns consent and storage. A declined/unsupported request never blocks login.
 */
export function offerPasswordSaving(username: string, password: string) {
  if (!supportsPasswordSaving()) return;
  try {
    const PasswordCredential = passwordCredential()!;
    const credential = new PasswordCredential({ id: username, password });
    void navigator.credentials.store(credential).catch(() => {});
  } catch {
    /* The browser/user can refuse password storage; authentication has already succeeded. */
  }
}
