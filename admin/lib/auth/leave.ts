/*
 * Leaving an administrator's session always loads a new page. Next.js keeps
 * recently visited screens hidden in the document (Cache Components, React's
 * <Activity>), so moving to sign-in within the app would leave applicants'
 * details behind for whoever uses the browser next.
 */
export const openSignIn = () => window.location.replace("/sign-in");
export const reloadPage = () => window.location.reload();
