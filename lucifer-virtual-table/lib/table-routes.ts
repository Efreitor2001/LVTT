export function worldPath(id: string) {
  return '/table?world=' + encodeURIComponent(id);
}

export function invitationPath(token: string) {
  return '/join?invite=' + encodeURIComponent(token);
}

export function loginPath(returnTo: string) {
  return '/login?returnTo=' + encodeURIComponent(returnTo);
}
