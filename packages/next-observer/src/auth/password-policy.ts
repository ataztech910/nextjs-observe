export const OWNER_PASSWORD_MIN_LENGTH = 12
export const OWNER_PASSWORD_MAX_BYTES = 256

export function ownerPasswordRequirements(password: string) {
  return [
    { label: `At least ${OWNER_PASSWORD_MIN_LENGTH} characters`, met: [...password].length >= OWNER_PASSWORD_MIN_LENGTH },
    { label: 'An uppercase letter', met: /\p{Lu}/u.test(password) },
    { label: 'A number', met: /\p{Nd}/u.test(password) },
    { label: `No more than ${OWNER_PASSWORD_MAX_BYTES} bytes`, met: new TextEncoder().encode(password).length <= OWNER_PASSWORD_MAX_BYTES },
  ]
}
