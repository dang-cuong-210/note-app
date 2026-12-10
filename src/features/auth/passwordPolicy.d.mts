export const MIN_NEW_PASSWORD_LENGTH: number;
export function validatePasswordChange(
  currentPassword: string,
  nextPassword: string,
  confirmation: string
): string | null;
