export function readInvitationEmail(search: string): string | undefined {
  const email = new URLSearchParams(search).get('email')?.trim()
  if (email && email.length <= 254 && /^[\x21-\x7e]+$/.test(email) && /^[^@]+@[^@]+$/.test(email)) {
    return email
  }
}
